/**
 * Claude and Gemini, called straight from the browser with the user's own API
 * key. Only the photo (downscaled) and its enlarged bottom strip are sent.
 */
import Anthropic from '@anthropic-ai/sdk'
import { GoogleGenAI } from '@google/genai'
import { INSIGHT_JSON_SCHEMA, InsightSchema, SYSTEM_PROMPT, USER_PROMPT, USER_PROMPT_PHOTO_ONLY, systemPrompt, type Insight } from './insight'

import { AiError, OLLAMA_DEFAULT_URL, type ModelOption, type PhotoInput, type Provider } from './meta'

export { AiError, LOCAL_MODELS, OLLAMA_DEFAULT_URL, PROVIDERS, type ModelOption, type PhotoInput, type Provider } from './meta'

// ─── Claude ────────────────────────────────────────────────────────────
const claudeClient = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

/** Models that take server-side refusal fallbacks and the effort setting. */
const CLAUDE_FALLBACKS = /^claude-(opus-5(-5)?|sonnet-5-5|fable-5-[12])$/
const CLAUDE_EFFORT = /^claude-(opus-(4-[5-9]|5)|sonnet-(4-6|5)|haiku-5|fable|mythos)/

async function describeClaude(apiKey: string, model: string, input: PhotoInput): Promise<Insight> {
  const client = claudeClient(apiKey)
  try {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      ...(CLAUDE_FALLBACKS.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      system: SYSTEM_PROMPT,
      output_config: {
        format: { type: 'json_schema', schema: INSIGHT_JSON_SCHEMA as unknown as Record<string, unknown> },
        ...(CLAUDE_EFFORT.test(model) ? { effort: 'medium' as const } : {}),
      },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.photo } },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.strip } },
            { type: 'text', text: USER_PROMPT },
          ],
        },
      ],
    })
    if (res.stop_reason === 'refusal') throw new AiError('Claude declined to describe this photo.', 'refusal')
    if (res.stop_reason === 'max_tokens') throw new AiError('The answer was cut off.', 'format')
    const text = res.content.find((b) => b.type === 'text')
    return parse(text?.type === 'text' ? text.text : '', res.model)
  } catch (e) {
    if (e instanceof AiError) throw e
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError('The Claude API key was rejected.', 'auth')
    if (e instanceof Anthropic.RateLimitError) throw new AiError('Claude rate limit reached. Try again in a minute.', 'rate')
    if (e instanceof Anthropic.NotFoundError) throw new AiError(`Model ${model} isn’t available for this key.`, 'other')
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude API error ${e.status ?? ''}: ${e.message}`, 'other')
    throw new AiError((e as Error).message || 'Could not reach Claude.', 'other')
  }
}

async function listClaude(apiKey: string): Promise<ModelOption[]> {
  const out: ModelOption[] = []
  for await (const m of claudeClient(apiKey).models.list()) {
    if (m.id.startsWith('claude-') && m.lifecycle !== 'retired') out.push({ id: m.id, label: m.display_name || m.id })
  }
  return out
}

// ─── Gemini ────────────────────────────────────────────────────────────
/** Set once the stable API has asked for v1beta (a feature it doesn't have yet). */
let geminiVersion: string | undefined

async function describeGemini(apiKey: string, model: string, input: PhotoInput): Promise<Insight> {
  try {
    return await describeGeminiOnce(apiKey, model, input, geminiVersion)
  } catch (e) {
    if (geminiVersion || !(e instanceof AiError) || !/v1beta/.test(e.message)) throw e
    geminiVersion = 'v1beta'
    return describeGeminiOnce(apiKey, model, input, geminiVersion)
  }
}

async function describeGeminiOnce(apiKey: string, model: string, input: PhotoInput, apiVersion?: string): Promise<Insight> {
  const ai = new GoogleGenAI({ apiKey, ...(apiVersion ? { apiVersion } : {}) })
  try {
    const res = await ai.interactions.create({
      model,
      store: false,
      system_instruction: SYSTEM_PROMPT,
      // The stable (v1) API takes the turn as a user_input step holding the content.
      input: [
        {
          type: 'user_input',
          content: [
            { type: 'image', data: input.photo, mime_type: 'image/jpeg' },
            { type: 'image', data: input.strip, mime_type: 'image/jpeg' },
            { type: 'text', text: USER_PROMPT },
          ],
        },
      ],
      response_format: { type: 'text', mime_type: 'application/json', schema: INSIGHT_JSON_SCHEMA as unknown as Record<string, unknown> },
    })
    return parse(res.output_text ?? '', model)
  } catch (e) {
    if (e instanceof AiError) throw e
    const msg = (e as Error).message || String(e)
    const status = (e as { status?: number }).status
    if (status === 401 || status === 403 || /API key/i.test(msg)) throw new AiError('The Gemini API key was rejected.', 'auth')
    if (status === 429) throw new AiError('Gemini rate limit reached. Try again in a minute.', 'rate')
    throw new AiError(`Gemini: ${msg}`, 'other')
  }
}

async function listGemini(apiKey: string): Promise<ModelOption[]> {
  const ai = new GoogleGenAI({ apiKey })
  const out: ModelOption[] = []
  const pager = await ai.models.list()
  for await (const m of pager) {
    const id = (m.name ?? '').replace(/^models\//, '')
    if (/^gemini/.test(id) && !/embed|tts|image|live|audio|native|aqa|veo|imagen|robotics|computer/i.test(id)) out.push({ id, label: m.displayName || id })
  }
  return out
}

// ─── Ollama (free, on this PC) ─────────────────────────────────────────
const base = (url: string) => (url || OLLAMA_DEFAULT_URL).replace(/\/+$/, '')

/** fetch() against Ollama, turning "can't connect" into a clear error. */
async function ollama(url: string, path: string, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${base(url)}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    // Network error or CORS: Ollama isn't running, or doesn't allow this site.
    throw new AiError(`Can’t reach Ollama at ${base(url)}.`, 'offline')
  }
  if (res.status === 403) throw new AiError('Ollama refused this site. Add it to OLLAMA_ORIGINS (see the steps below) and restart Ollama.', 'offline')
  return res
}

async function describeOllama(url: string, model: string, input: PhotoInput): Promise<Insight> {
  try {
    return await describeOllamaOnce(url, model, input, 0)
  } catch (e) {
    // A thinking model sometimes reasons past the room left, or the JSON comes
    // out broken: one retry with a little randomness usually gets an answer.
    if (!(e instanceof AiError) || !e.retryable) throw e
    return describeOllamaOnce(url, model, input, 0.4)
  }
}

async function describeOllamaOnce(url: string, model: string, input: PhotoInput, temperature: number): Promise<Insight> {
  // The photo alone (each image costs ~1,100 tokens and Ollama's default 4K
  // context must also hold the reasoning), thinking off where the model allows
  // it, and kept loaded between photos.
  const res = await ollama(url, '/api/chat', {
    model,
    stream: false,
    think: false,
    keep_alive: '15m',
    format: INSIGHT_JSON_SCHEMA,
    options: { temperature },
    messages: [
      { role: 'system', content: systemPrompt(false) },
      { role: 'user', content: USER_PROMPT_PHOTO_ONLY, images: [input.photo] },
    ],
  })
  if (!res.ok) {
    const msg = await res.json().then((j: { error?: string }) => j.error ?? '', () => '')
    if (res.status === 404 || /not found/i.test(msg)) throw new AiError(`Model ${model} isn’t installed. In a terminal: ollama pull ${model}`, 'auth')
    if (/CUDA|terminated|out of memory|buffer/i.test(msg))
      throw new AiError(`Ollama crashed running ${model}, most likely out of graphics memory. Close other apps that use the GPU, or try a smaller model (ollama pull qwen3-vl:4b-instruct).`, 'model')
    throw new AiError(`Ollama: ${msg || `error ${res.status}`}`, 'other')
  }
  const j = (await res.json()) as { message?: { content?: string; thinking?: string }; done_reason?: string }
  if (!j.message?.content?.trim() && j.done_reason === 'length')
    throw new AiError(`${model} ran out of room while thinking, before it answered. Use the faster non-thinking build: ollama pull ${instructFor(model)}`, 'model', true)
  try {
    return parse(j.message?.content ?? '', model)
  } catch (e) {
    if (e instanceof AiError) e.retryable = true
    throw e
  }
}

/** The non-thinking (instruct) build to suggest instead of `model`. */
export function instructFor(model: string): string {
  const size = /^qwen3-vl:(\d+b)/.exec(model)?.[1]
  return `qwen3-vl:${size ?? '8b'}-instruct`
}

/** Installed models that can see images. */
async function listOllama(url: string): Promise<ModelOption[]> {
  const res = await ollama(url, '/api/tags')
  if (!res.ok) throw new AiError(`Ollama: error ${res.status}`, 'other')
  const { models = [] } = (await res.json()) as { models?: Array<{ name: string; size?: number }> }
  const out: ModelOption[] = []
  for (const m of models) {
    const show = await ollama(url, '/api/show', { model: m.name })
    const caps = show.ok ? (((await show.json()) as { capabilities?: string[] }).capabilities ?? []) : []
    if (caps.includes('vision')) out.push({ id: m.name, label: m.size ? `${m.name} · ${(m.size / 1e9).toFixed(1)} GB` : m.name, thinking: caps.includes('thinking') })
  }
  return out
}

// ─── Shared ────────────────────────────────────────────────────────────
function parse(text: string, model: string): Insight {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new AiError('The model didn’t return valid JSON.', 'format')
  }
  const r = InsightSchema.safeParse(json)
  if (!r.success) throw new AiError('The model’s answer was missing fields.', 'format')
  return { ...r.data, title: shortTitle(r.data.title), tags: r.data.tags.map((t) => t.toLowerCase()).slice(0, 10), model, at: Date.now() }
}

/**
 * Titles become file names: small models sometimes write a whole sentence.
 * Keep the first clause, at most 8 words, without a trailing full stop.
 */
export function shortTitle(title: string): string {
  const clause = title.trim().split(/[,;:.!?]\s|\s[-–—]\s/)[0]
  const words = clause.split(/\s+/).filter(Boolean)
  return (words.length > 8 ? words.slice(0, 8).join(' ') : clause).replace(/[.\s]+$/, '')
}

/** `key` is the API key, or for the local provider the Ollama address. */
export function describePhoto(provider: Provider, key: string, model: string, input: PhotoInput): Promise<Insight> {
  if (provider === 'local') return describeOllama(key, model, input)
  return provider === 'claude' ? describeClaude(key, model, input) : describeGemini(key, model, input)
}

export function listModels(provider: Provider, key: string): Promise<ModelOption[]> {
  if (provider === 'local') return listOllama(key)
  return provider === 'claude' ? listClaude(key) : listGemini(key)
}

/** The photo (long side ≤ 1568 px) and its bottom strip enlarged, as JPEG base64. */
export async function preparePhoto(blob: Blob): Promise<PhotoInput> {
  const bmp = await createImageBitmap(blob)
  const toB64 = async (c: OffscreenCanvas) => {
    const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
    const bytes = new Uint8Array(await b.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }
  const s = Math.min(1, 1568 / Math.max(bmp.width, bmp.height))
  const main = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s))
  const mctx = main.getContext('2d')!
  mctx.imageSmoothingQuality = 'high'
  mctx.drawImage(bmp, 0, 0, main.width, main.height)
  // Bottom 22% of the photo, scaled to 1400 px wide (stamps are small).
  const sh = Math.max(1, Math.round(bmp.height * 0.22))
  const k = 1400 / bmp.width
  const strip = new OffscreenCanvas(1400, Math.max(1, Math.round(sh * k)))
  const sctx = strip.getContext('2d')!
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(bmp, 0, bmp.height - sh, bmp.width, sh, 0, 0, strip.width, strip.height)
  bmp.close()
  return { photo: await toB64(main), strip: await toB64(strip) }
}
