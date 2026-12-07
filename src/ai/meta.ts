/** Provider facts and shared types, without the SDKs (those load on first use). */

export type Provider = 'local' | 'claude' | 'gemini'

export const PROVIDERS: Record<Provider, { name: string; company: string; keyUrl: string; keyHint: string; defaultModel: string }> = {
  local: {
    name: 'On this PC',
    company: 'Ollama',
    keyUrl: 'https://ollama.com/download',
    keyHint: 'http://localhost:11434',
    // Qwen3-VL 8B: strong at describing photos and at reading text (date
    // stamps); ~6 GB, fits an 8 GB GPU. The instruct build answers directly
    // (the plain tag is a "thinking" build: ~50 s a photo on an RTX 4060).
    defaultModel: 'qwen3-vl:8b-instruct',
  },
  claude: {
    name: 'Claude',
    company: 'Anthropic',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'sk-ant-…',
    defaultModel: 'claude-opus-5-5',
  },
  gemini: {
    name: 'Gemini',
    company: 'Google',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyHint: 'AIza…',
    defaultModel: 'gemini-4-hydrogen',
  },
}

export interface ModelOption {
  id: string
  label: string
  /** A reasoning ("thinking") model: slower, and needs room in the context. */
  thinking?: boolean
}

export interface PhotoInput {
  /** JPEG, base64 (no data: prefix). */
  photo: string
  /** Bottom strip of the photo, enlarged, JPEG base64. */
  strip: string
}


/** Where Ollama listens unless the user changes it. */
export const OLLAMA_DEFAULT_URL = 'http://localhost:11434'

/** Free models that suit this job, best first (all run on an 8 GB GPU). */
export const LOCAL_MODELS = [
  { id: 'qwen3-vl:8b-instruct', size: '6.1 GB', note: 'Recommended: accurate, reads date stamps, answers directly' },
  { id: 'qwen3-vl:4b-instruct', size: '3.3 GB', note: 'Lighter and faster, still reads stamps well' },
  { id: 'gemma3:4b', size: '3.3 GB', note: 'Google’s small model, good captions' },
]

export class AiError extends Error {
  constructor(
    message: string,
    /** auth, offline and model stop a whole run (every photo would fail the same way). */
    public kind: 'auth' | 'rate' | 'refusal' | 'format' | 'offline' | 'model' | 'other',
    /** Worth one more try (a thinking model ran long, broken JSON). */
    public retryable = false,
  ) {
    super(message)
  }
}
