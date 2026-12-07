import { motion } from 'framer-motion'
import { Check, Cloud, Copy, Cpu, ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, Sparkles, Square } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AiError, LOCAL_MODELS, OLLAMA_DEFAULT_URL, PROVIDERS, instructFor, listModels, type ModelOption, type Provider } from '../../ai/providers'
import { useSlides } from '../../hooks/useSlides'
import { cn } from '../../lib/cn'
import { useAi } from '../../store/ai'
import { useApp } from '../../store/app'
import { toast, useUi } from '../../store/ui'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Segmented } from '../ui/Segmented'
import { Switch } from '../ui/Switch'

type Scope = 'new' | 'all' | 'selected'

const CHOICES: Array<{ value: Provider; title: string; hint: string; icon: typeof Cpu }> = [
  { value: 'local', title: 'On this PC', hint: 'Free and private, via Ollama', icon: Cpu },
  { value: 'claude', title: 'Claude', hint: 'Anthropic · your API key', icon: Cloud },
  { value: 'gemini', title: 'Gemini', hint: 'Google · your API key', icon: Cloud },
]

export function AiDialog() {
  const open = useUi((s) => s.aiOpen)
  const setOpen = useUi((s) => s.setAiOpen)
  const selection = useApp((s) => s.selection)
  const { visible } = useSlides()
  const ai = useAi()
  const provider = ai.provider
  const local = provider === 'local'
  const info = PROVIDERS[provider]
  const key = local ? ai.keys.local || OLLAMA_DEFAULT_URL : (ai.keys[provider] ?? '')
  const busy = ai.progress !== null

  const [models, setModels] = useState<Record<Provider, ModelOption[] | null>>({ local: null, claude: null, gemini: null })
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<{ message: string; offline: boolean } | null>(null)
  const [check, setCheck] = useState(0)
  // Chrome holds requests from a website to apps on this PC until the user
  // answers its "local network access" prompt; say so if it takes a moment.
  const [waiting, setWaiting] = useState(false)
  const [lnaDenied, setLnaDenied] = useState(false)
  useEffect(() => {
    if (!(local && loading)) return setWaiting(false)
    const t = setTimeout(() => setWaiting(true), 2500)
    return () => clearTimeout(t)
  }, [local, loading])
  useEffect(() => {
    if (!open || !local) return
    let live = true
    navigator.permissions
      ?.query({ name: 'local-network-access' as PermissionName })
      .then((p) => {
        if (!live) return
        setLnaDenied(p.state === 'denied')
        p.onchange = () => {
          setLnaDenied(p.state === 'denied')
          if (p.state === 'granted') setCheck((c) => c + 1)
        }
      })
      .catch(() => {}) // not a permission this browser knows
    return () => {
      live = false
    }
  }, [open, local])
  const [scope, setScope] = useState<Scope>('new')

  // Load the models this key / this Ollama can use (also checks the connection).
  useEffect(() => {
    if (!open || (!local && key.length < 20)) return
    let live = true
    const t = setTimeout(
      async () => {
        setLoading(true)
        setProblem(null)
        try {
          const list = await listModels(provider, key)
          if (!live) return
          setModels((m) => ({ ...m, [provider]: list }))
          if (list.length && !list.some((x) => x.id === ai.models[provider])) {
            const preferred = local ? LOCAL_MODELS.find((r) => list.some((x) => x.id === r.id))?.id : list.find((x) => x.id === info.defaultModel)?.id
            ai.setModel(provider, preferred ?? list[0].id)
          }
        } catch (e) {
          if (live) setProblem({ message: e instanceof AiError ? e.message : `Couldn’t check: ${(e as Error).message}`, offline: e instanceof AiError && e.kind === 'offline' })
        } finally {
          if (live) setLoading(false)
        }
      },
      local ? 0 : 400,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, provider, check])

  useEffect(() => {
    if (open) setScope(selection.length ? 'selected' : 'new')
  }, [open, selection.length])

  const photos = visible.filter((s) => s.image)
  const targets = useMemo(() => {
    if (scope === 'selected') return photos.filter((s) => selection.includes(s.id))
    if (scope === 'new') return photos.filter((s) => !ai.insights[s.id])
    return photos
  }, [scope, photos, selection, ai.insights])

  const list = models[provider]
  const needsSetup = local && (problem?.offline || (list !== null && list.length === 0))
  const ready = local ? !!list?.length && !problem : !!key && !problem

  const run = async () => {
    try {
      await ai.describe(targets)
      const n = targets.filter((s) => useAi.getState().insights[s.id]).length
      if (n) toast({ kind: 'success', title: `Described ${n} photo${n === 1 ? '' : 's'}`, body: 'Titles and dates are on the cards. Search and sort by date above the grid; exports are named by date.' })
    } catch (e) {
      if (e instanceof AiError && e.kind === 'offline') setProblem({ message: e.message, offline: true })
      toast({ kind: 'error', title: 'AI description stopped', body: (e as Error).message })
    }
  }

  const pct = ai.progress ? Math.round((ai.progress.done / Math.max(1, ai.progress.total)) * 100) : 0

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Describe photos with AI"
      description="A title, caption, tags and the date taken for each photo. Dates printed on the photo by the camera are read exactly."
      className="sm:max-w-xl"
      footer={
        busy ? (
          <>
            <span className="mr-auto text-sm tabular text-muted" role="status">
              {ai.progress!.done} of {ai.progress!.total} photos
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
            <Button variant="primary" icon={<Sparkles />} onClick={run} disabled={!ready || !targets.length}>
              Describe {targets.length} photo{targets.length === 1 ? '' : 's'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <div role="radiogroup" aria-label="Where the AI runs" className="grid grid-cols-3 gap-2">
          {CHOICES.map((c) => {
            const active = provider === c.value
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                onClick={() => ai.setProvider(c.value)}
                className={cn(
                  'flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition-colors disabled:opacity-60',
                  active ? 'border-accent bg-accent/10' : 'border-line hover:border-line-strong',
                )}
              >
                <c.icon className={cn('size-4', active ? 'text-accent-ink' : 'text-subtle')} aria-hidden />
                <span className="text-sm font-medium">{c.title}</span>
                <span className="text-[11px] leading-tight text-subtle">{c.hint}</span>
              </button>
            )
          })}
        </div>

        {local ? (
          <Field
            label="Model"
            aside={loading ? 'Connecting to Ollama…' : list?.length ? `${list.length} installed` : undefined}
          >
            {list?.length ? (
              <select
                value={ai.models.local}
                onChange={(e) => ai.setModel('local', e.target.value)}
                disabled={busy}
                aria-label="Model"
                className="h-10 w-full rounded-xl border border-line bg-bg-elev px-3 text-sm outline-none focus-visible:border-accent"
              >
                {list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                    {LOCAL_MODELS[0].id === m.id ? ' · recommended' : ''}
                  </option>
                ))}
              </select>
            ) : (
              !needsSetup && <div className="skeleton h-10 rounded-xl" />
            )}
            {list?.find((m) => m.id === ai.models.local)?.thinking &&
              (() => {
                const better = LOCAL_MODELS.find((r) => list.some((m) => m.id === r.id && !m.thinking))
                return (
                  <div className="mt-2 rounded-xl border border-line bg-bg-elev p-3 text-xs leading-relaxed text-muted">
                    <p>
                      <span className="font-medium text-fg">{ai.models.local}</span> is a “thinking” model: accurate, but it reasons at length before each answer (15 to 45 s a photo on an RTX 4060).
                      {better ? ` ${better.id} is installed and much faster (${better.note.split(': ').pop()}).` : ' The instruct build answers directly:'}
                    </p>
                    {better ? (
                      <Button size="sm" variant="primary" className="mt-2" icon={<Sparkles />} onClick={() => ai.setModel('local', better.id)}>
                        Use {better.id}
                      </Button>
                    ) : (
                      <Command cmd={`ollama pull ${instructFor(ai.models.local)}`} />
                    )}
                  </div>
                )
              })()}
            {waiting && !lnaDenied && (
              <p className="mt-2 flex gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-xs leading-relaxed text-fg">
                <ShieldCheck className="mt-px size-4 shrink-0 text-accent-ink" aria-hidden />
                <span>
                  Waiting for your browser’s permission. Look for a prompt next to the address bar asking to let this site <strong className="font-medium">access other apps and services on this device</strong>, and choose <strong className="font-medium">Allow</strong>. It only lets this page talk to Ollama on your PC.
                </span>
              </p>
            )}
            {lnaDenied && (
              <p className="mt-2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs leading-relaxed text-fg">
                Your browser is blocking this site from talking to Ollama on your PC. Click the icon at the left of the address bar, open <strong className="font-medium">Site settings</strong>, set <strong className="font-medium">Local network access</strong> to Allow, then reload this page.
              </p>
            )}
            {needsSetup && !lnaDenied && <LocalSetup problem={problem?.message ?? 'Ollama is running, but no model that can see images is installed yet.'} onRetry={() => setCheck((c) => c + 1)} loading={loading} />}
            <details className="mt-2 text-xs text-subtle">
              <summary className="cursor-pointer select-none hover:text-muted">Ollama address</summary>
              <input
                value={ai.keys.local ?? ''}
                onChange={(e) => ai.setKey('local', e.target.value)}
                placeholder={OLLAMA_DEFAULT_URL}
                spellCheck={false}
                aria-label="Ollama address"
                className="mt-1.5 h-9 w-full rounded-lg border border-line bg-bg-elev px-3 font-mono text-[12px] outline-none focus-visible:border-accent"
              />
            </details>
          </Field>
        ) : (
          <>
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
                  value={ai.keys[provider] ?? ''}
                  onChange={(e) => ai.setKey(provider, e.target.value)}
                  placeholder={info.keyHint}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`${info.name} API key`}
                  aria-invalid={!!problem}
                  disabled={busy}
                  className="h-10 w-full rounded-xl border border-line bg-bg-elev pl-9 pr-3 font-mono text-[13px] outline-none focus-visible:border-accent aria-[invalid=true]:border-danger"
                />
              </div>
              {problem && <p className="mt-1.5 text-xs text-danger">{problem.message}</p>}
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
          </>
        )}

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
          {local ? (
            <span>Photos never leave this computer: they go only to Ollama, running on your PC. Free, and works offline. Speed depends on your graphics card.</span>
          ) : (
            <span>
              Only the photos you describe are sent to {info.company}, resized to at most 1568 px, plus an enlarged strip of their bottom edge to read date stamps. Your video is never uploaded. The key stays in this browser
              {ai.remember ? ' (saved on this device)' : ' (for this tab only)'}. Usage is billed to your {info.company} account.
            </span>
          )}
        </p>

        {busy && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <motion.div className="h-full bg-accent" animate={{ width: `${pct}%` }} transition={{ ease: 'easeOut' }} />
            </div>
            <p className="mt-2 inline-flex items-center gap-2 text-xs text-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Describing with {ai.models[provider]}. You can close this window; it keeps going.
            </p>
          </div>
        )}
      </div>
    </Dialog>
  )
}

/** One-time setup for the free local model. */
function LocalSetup({ problem, onRetry, loading }: { problem: string; onRetry: () => void; loading: boolean }) {
  const origin = location.origin
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  return (
    <div className="mt-1 rounded-xl border border-line bg-bg-elev p-3 text-xs leading-relaxed text-muted">
      <p className="font-medium text-fg">{problem}</p>
      <p className="mt-1">One-time setup for free photo descriptions on your PC:</p>
      <ol className="mt-2 flex list-decimal flex-col gap-2 pl-4">
        <li>
          Install{' '}
          <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">
            Ollama
          </a>{' '}
          (free).
        </li>
        <li>
          Download a model in a terminal (one of):
          {LOCAL_MODELS.map((m) => (
            <Command key={m.id} cmd={`ollama pull ${m.id}`} note={`${m.size} · ${m.note}`} />
          ))}
        </li>
        {!isLocalhost && (
          <li>
            Let this site talk to Ollama, then quit Ollama from the taskbar tray and start it again:
            <Command cmd={`setx OLLAMA_ORIGINS "${origin}"`} />
          </li>
        )}
        <li>
          If the browser asks to let this site access apps on your device, choose Allow. (Blocked it by mistake? Address bar icon → Site settings → Local network access → Allow.)
        </li>
      </ol>
      <Button size="sm" variant="ghost" className="mt-2" icon={loading ? <Loader2 className="animate-spin" /> : <RefreshCw />} onClick={onRetry}>
        Check again
      </Button>
    </div>
  )
}

function Command({ cmd, note }: { cmd: string; note?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="mt-1 flex items-center gap-2">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-line bg-bg px-2 py-1 font-mono text-[11px] text-fg">{cmd}</code>
      {note && <span className="hidden shrink-0 text-[11px] text-subtle sm:inline">{note}</span>}
      <button
        type="button"
        aria-label={`Copy: ${cmd}`}
        onClick={() =>
          void navigator.clipboard.writeText(cmd).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }
        className="shrink-0 rounded-md p-1 text-subtle hover:bg-line hover:text-fg"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </span>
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
