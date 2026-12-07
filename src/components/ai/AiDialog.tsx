import { motion } from 'framer-motion'
import { ExternalLink, KeyRound, Loader2, ShieldCheck, Sparkles, Square } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AiError, PROVIDERS, listModels, type ModelOption, type Provider } from '../../ai/providers'
import { useSlides } from '../../hooks/useSlides'
import { useAi } from '../../store/ai'
import { useApp } from '../../store/app'
import { toast, useUi } from '../../store/ui'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Segmented } from '../ui/Segmented'
import { Switch } from '../ui/Switch'

type Scope = 'new' | 'all' | 'selected'

export function AiDialog() {
  const open = useUi((s) => s.aiOpen)
  const setOpen = useUi((s) => s.setAiOpen)
  const selection = useApp((s) => s.selection)
  const { visible } = useSlides()
  const ai = useAi()
  const provider = ai.provider
  const info = PROVIDERS[provider]
  const key = ai.keys[provider] ?? ''
  const busy = ai.progress !== null

  const [models, setModels] = useState<Record<Provider, ModelOption[] | null>>({ claude: null, gemini: null })
  const [loading, setLoading] = useState(false)
  const [keyError, setKeyError] = useState<string | null>(null)
  const [scope, setScope] = useState<Scope>('new')

  // Load the models this key can use (also checks the key).
  useEffect(() => {
    if (!open || !key || key.length < 20) return
    let live = true
    const t = setTimeout(async () => {
      setLoading(true)
      setKeyError(null)
      try {
        const list = await listModels(provider, key)
        if (!live) return
        setModels((m) => ({ ...m, [provider]: list }))
        if (list.length && !list.some((x) => x.id === ai.models[provider])) ai.setModel(provider, list.find((x) => x.id === info.defaultModel)?.id ?? list[0].id)
      } catch (e) {
        if (live) setKeyError(e instanceof AiError ? e.message : `Couldn’t check the key: ${(e as Error).message}`)
      } finally {
        if (live) setLoading(false)
      }
    }, 400)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, provider])

  useEffect(() => {
    if (open) setScope(selection.length ? 'selected' : 'new')
  }, [open, selection.length])

  const photos = visible.filter((s) => s.image)
  const targets = useMemo(() => {
    if (scope === 'selected') return photos.filter((s) => selection.includes(s.id))
    if (scope === 'new') return photos.filter((s) => !ai.insights[s.id])
    return photos
  }, [scope, photos, selection, ai.insights])

  const run = async () => {
    try {
      await ai.describe(targets)
      const n = targets.filter((s) => useAi.getState().insights[s.id]).length
      if (n) toast({ kind: 'success', title: `Described ${n} photo${n === 1 ? '' : 's'}`, body: 'Titles and dates are on the cards; search and sort by date above the grid.' })
    } catch (e) {
      toast({ kind: 'error', title: 'AI description stopped', body: (e as Error).message })
    }
  }

  const list = models[provider]
  const pct = ai.progress ? Math.round((ai.progress.done / Math.max(1, ai.progress.total)) * 100) : 0

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Describe photos with AI"
      description="Titles, captions, dates (including camera date stamps) and tags, from Claude or Gemini with your own API key."
      className="sm:max-w-xl"
      footer={
        busy ? (
          <>
            <span className="mr-auto text-sm tabular text-muted" role="status">
              {ai.progress!.done} of {ai.progress!.total}
            </span>
            <Button variant="ghost" icon={<Square />} onClick={ai.cancel}>
              Stop
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button variant="primary" icon={<Sparkles />} onClick={run} disabled={!key || !targets.length || !!keyError}>
              Describe {targets.length} photo{targets.length === 1 ? '' : 's'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Provider">
          <Segmented<Provider>
            label="AI provider"
            value={provider}
            onChange={(p) => !busy && ai.setProvider(p)}
            options={(Object.keys(PROVIDERS) as Provider[]).map((p) => ({ value: p, label: `${PROVIDERS[p].name} · ${PROVIDERS[p].company}` }))}
          />
        </Field>

        <Field
          label={`${info.name} API key`}
          aside={
            <a href={info.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-ink hover:underline">
              Get a key <ExternalLink className="size-3" />
            </a>
          }
        >
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <input
              type="password"
              value={key}
              onChange={(e) => ai.setKey(provider, e.target.value)}
              placeholder={info.keyHint}
              autoComplete="off"
              spellCheck={false}
              aria-label={`${info.name} API key`}
              aria-invalid={!!keyError}
              disabled={busy}
              className="h-10 w-full rounded-xl border border-line bg-bg-elev pl-9 pr-3 font-mono text-[13px] outline-none focus-visible:border-accent aria-[invalid=true]:border-danger"
            />
          </div>
          {keyError && <p className="mt-1.5 text-xs text-danger">{keyError}</p>}
          <Switch className="mt-3" checked={ai.remember} onChange={ai.setRemember} label="Remember on this device" description="Otherwise the key is forgotten when you close this tab." />
        </Field>

        <Field label="Model" aside={loading ? 'Checking key…' : list ? `${list.length} available` : undefined}>
          <select
            value={ai.models[provider]}
            onChange={(e) => ai.setModel(provider, e.target.value)}
            disabled={busy}
            aria-label="Model"
            className="h-10 w-full rounded-xl border border-line bg-bg-elev px-3 text-sm outline-none focus-visible:border-accent"
          >
            {(list && list.length ? list : [{ id: ai.models[provider], label: ai.models[provider] }]).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label === m.id ? m.id : `${m.label} (${m.id})`}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Photos">
          <Segmented<Scope>
            label="Which photos"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'new', label: `Not yet described (${photos.filter((s) => !ai.insights[s.id]).length})` },
              { value: 'all', label: `All shown (${photos.length})` },
              ...(selection.length ? [{ value: 'selected' as const, label: `Selected (${selection.length})` }] : []),
            ]}
          />
        </Field>

        <p className="flex gap-2 rounded-xl border border-line bg-bg-elev p-3 text-xs leading-relaxed text-muted">
          <ShieldCheck className="mt-px size-4 shrink-0 text-accent-ink" aria-hidden />
          <span>
            Only the photos you describe are sent to {info.company}, resized to at most 1568 px, plus an enlarged strip of their bottom edge to read date stamps. Your video is never uploaded. The key stays in this browser
            {ai.remember ? ' (saved on this device)' : ' (for this tab only)'}. API usage is billed to your {info.company} account.
          </span>
        </p>

        {busy && (
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <motion.div className="h-full bg-accent" animate={{ width: `${pct}%` }} transition={{ ease: 'easeOut' }} />
          </div>
        )}
        {busy && (
          <p className="-mt-3 inline-flex items-center gap-2 text-xs text-subtle">
            <Loader2 className="size-3.5 animate-spin" /> Describing with {ai.models[provider]}… you can close this window, it keeps going.
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Field({ label, aside, children }: { label: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        {typeof aside === 'string' ? <span className="font-mono text-xs text-subtle">{aside}</span> : aside}
      </div>
      {children}
    </div>
  )
}
