/**
 * AI descriptions of photos (Claude or Gemini, with the user's own key).
 *
 * Keys stay in this browser: in memory for the tab, or in localStorage when
 * the user ticks "Remember". Only photos the user asks to describe are sent.
 */
import { create } from 'zustand'
import { AiError, OLLAMA_DEFAULT_URL, PROVIDERS, type Provider } from '../ai/meta'
import type { Insight } from '../ai/insight'
import { harmonizeDates } from '../ai/dates'

/** Insights with ambiguous date stamps read in the collection's own order. */
const harmonized = (insights: Record<string, Insight>) => ({ ...insights, ...harmonizeDates(insights) })
import type { Slide } from './app'
import { useApp } from './app'
import { toast } from './ui'

const SETTINGS_KEY = 'slidesnap:ai'
const KEYS_KEY = 'slidesnap:aiKeys'

interface Settings {
  provider: Provider
  models: Record<Provider, string>
  remember: boolean
}

function loadSettings(): Settings {
  // Free and private by default: a model running on this PC.
  const base: Settings = {
    provider: 'local',
    models: { local: PROVIDERS.local.defaultModel, claude: PROVIDERS.claude.defaultModel, gemini: PROVIDERS.gemini.defaultModel },
    remember: false,
  }
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    return { ...base, ...s, models: { ...base.models, ...(s.models ?? {}) } }
  } catch {
    return base
  }
}

function loadKeys(): Partial<Record<Provider, string>> {
  try {
    return JSON.parse(localStorage.getItem(KEYS_KEY) || sessionStorage.getItem(KEYS_KEY) || '{}')
  } catch {
    return {}
  }
}

type Status = 'queued' | 'running' | 'error'

interface AiState extends Settings {
  keys: Partial<Record<Provider, string>>
  insights: Record<string, Insight>
  status: Record<string, Status>
  errors: Record<string, string>
  progress: { done: number; total: number } | null
  /** Search text over titles, captions, tags and dates. */
  query: string
  setProvider: (p: Provider) => void
  setKey: (p: Provider, key: string) => void
  setModel: (p: Provider, model: string) => void
  setRemember: (v: boolean) => void
  setQuery: (q: string) => void
  describe: (slides: Slide[]) => Promise<void>
  cancel: () => void
  edit: (id: string, patch: Partial<Insight>) => void
  load: (insights: Record<string, Insight>) => void
  reset: () => void
}

let cancelled = false

export const useAi = create<AiState>((set, get) => {
  const persist = () => {
    const { provider, models, remember, keys } = get()
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ provider, models, remember }))
    if (remember) {
      localStorage.setItem(KEYS_KEY, JSON.stringify(keys))
      sessionStorage.removeItem(KEYS_KEY)
    } else {
      sessionStorage.setItem(KEYS_KEY, JSON.stringify(keys))
      localStorage.removeItem(KEYS_KEY)
    }
  }
  return {
    ...loadSettings(),
    keys: loadKeys(),
    insights: {},
    status: {},
    errors: {},
    progress: null,
    query: '',
    setProvider: (provider) => {
      set({ provider })
      persist()
    },
    setKey: (p, key) => {
      set((s) => ({ keys: { ...s.keys, [p]: key.trim() } }))
      persist()
    },
    setModel: (p, model) => {
      set((s) => ({ models: { ...s.models, [p]: model } }))
      persist()
    },
    setRemember: (remember) => {
      set({ remember })
      persist()
    },
    setQuery: (query) => set({ query }),

    describe: async (slides) => {
      const { provider, keys, models } = get()
      // For the local provider the "key" is Ollama's address.
      const key = provider === 'local' ? keys.local || OLLAMA_DEFAULT_URL : keys[provider]
      if (!key) throw new AiError(`Add your ${PROVIDERS[provider].name} API key first.`, 'auth')
      const todo = slides.filter((s) => s.image)
      if (!todo.length) return
      cancelled = false
      set((s) => ({
        progress: { done: 0, total: todo.length },
        status: { ...s.status, ...Object.fromEntries(todo.map((x) => [x.id, 'queued' as const])) },
        errors: Object.fromEntries(Object.entries(s.errors).filter(([id]) => !todo.some((x) => x.id === id))),
      }))
      // The SDKs load on first use, not with the app.
      const { describePhoto, preparePhoto } = await import('../ai/providers')
      let next = 0
      let fatal: AiError | null = null
      const one = async (slide: Slide) => {
        set((s) => ({ status: { ...s.status, [slide.id]: 'running' } }))
        try {
          const input = await preparePhoto(slide.image!.blob)
          let insight: Insight
          try {
            insight = await describePhoto(provider, key, models[provider], input)
          } catch (e) {
            if (!(e instanceof AiError) || e.kind !== 'rate' || cancelled) throw e
            await new Promise((r) => setTimeout(r, 20_000))
            insight = await describePhoto(provider, key, models[provider], input)
          }
          set((s) => {
            const status = { ...s.status }
            delete status[slide.id]
            return { insights: harmonized({ ...s.insights, [slide.id]: insight }), status }
          })
        } catch (e) {
          const err = e instanceof AiError ? e : new AiError((e as Error).message, 'other')
          if (err.kind === 'auth' || err.kind === 'offline' || err.kind === 'model') fatal = err
          set((s) => ({ status: { ...s.status, [slide.id]: 'error' }, errors: { ...s.errors, [slide.id]: err.message } }))
        } finally {
          set((s) => ({ progress: s.progress && { ...s.progress, done: s.progress.done + 1 } }))
        }
      }
      // Cloud: a few requests at a time (fast, kind to rate limits). Local:
      // one at a time, since a single GPU works through them in turn anyway.
      const lane = async () => {
        while (!cancelled && !fatal && next < todo.length) await one(todo[next++])
      }
      await Promise.all(provider === 'local' ? [lane()] : [lane(), lane(), lane()])
      // Whatever never started is no longer queued.
      set((s) => ({
        progress: null,
        status: Object.fromEntries(Object.entries(s.status).filter(([, v]) => v === 'error')),
      }))
      if (fatal) throw fatal
      const failed = todo.filter((x) => get().errors[x.id]).length
      if (failed) toast({ kind: 'error', title: `${failed} photo${failed === 1 ? '' : 's'} couldn’t be described`, body: get().errors[todo.find((x) => get().errors[x.id])!.id] })
    },
    cancel: () => {
      cancelled = true
    },
    edit: (id, patch) => set((s) => (s.insights[id] ? { insights: { ...s.insights, [id]: { ...s.insights[id], ...patch, edited: true } } } : {})),
    load: (insights) => set({ insights: harmonized(insights), status: {}, errors: {}, progress: null, query: '' }),
    reset: () => {
      cancelled = true
      set({ insights: {}, status: {}, errors: {}, progress: null, query: '' })
    },
  }
})

// A new video starts with no descriptions.
useApp.subscribe((s, prev) => {
  if (s.stage === 'loading' && prev.stage !== 'loading') useAi.getState().reset()
})

// Keep descriptions with the saved session (also for sessions reopened from history).
let timer: ReturnType<typeof setTimeout> | undefined
useAi.subscribe((s, prev) => {
  if (s.insights === prev.insights) return
  const id = useApp.getState().sessionId
  if (!id) return
  clearTimeout(timer)
  timer = setTimeout(() => void import('./history').then((h) => h.saveInsights(id, useAi.getState().insights)), 800)
})

/** Text a slide's description can be searched by. */
export function searchText(i: Insight | undefined): string {
  if (!i) return ''
  return [i.title, i.caption, i.setting, i.occasion, i.date_text, String(i.year || ''), ...i.tags].join(' ').toLowerCase()
}
