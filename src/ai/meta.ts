/** Provider facts and shared types, without the SDKs (those load on first use). */

export type Provider = 'claude' | 'gemini'

export const PROVIDERS: Record<Provider, { name: string; company: string; keyUrl: string; keyHint: string; defaultModel: string }> = {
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
}

export interface PhotoInput {
  /** JPEG, base64 (no data: prefix). */
  photo: string
  /** Bottom strip of the photo, enlarged, JPEG base64. */
  strip: string
}

export class AiError extends Error {
  constructor(
    message: string,
    public kind: 'auth' | 'rate' | 'refusal' | 'format' | 'other',
  ) {
    super(message)
  }
}
