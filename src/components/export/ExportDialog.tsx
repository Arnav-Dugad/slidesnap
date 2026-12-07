import { motion } from 'framer-motion'
import { Archive, CalendarCheck, Check, Cpu, FileText, Files, Film, Loader2, RotateCcw, Sparkles } from 'lucide-react'
import { insightDate } from '../../ai/insight'
import { useAi } from '../../store/ai'
import { Switch } from '../ui/Switch'
import { useEffect, useMemo, useState } from 'react'
import { useSlides } from '../../hooks/useSlides'
import { useApp } from '../../store/app'
import { toast, useUi } from '../../store/ui'
import { useExportSettings } from '../../store/exportSettings'
import { canEncodeWebp, EXT, type ImageFormat } from '../../export/encode'
import { DEFAULT_TEMPLATE, PHOTO_TEMPLATE, TOKENS, expandTemplate, templateFor } from '../../export/filename'
import { asClip, downloadFiles, downloadPdf, downloadZip } from '../../export/actions'
import { cn } from '../../lib/cn'
import { isWindows, onIntegratedIntel } from '../../lib/gpu'
import { Dialog } from '../ui/Dialog'
import { Segmented } from '../ui/Segmented'
import { Slider } from '../ui/Slider'
import { Button } from '../ui/Button'

type Scope = 'all' | 'selected'
type Output = 'zip' | 'files' | 'pdf'

const WIDTHS = [
  { value: 0, label: 'Original' },
  { value: 3840, label: '3840' },
  { value: 1920, label: '1920' },
  { value: 1280, label: '1280' },
  { value: 960, label: '960' },
]

const OUTPUTS: Array<{ value: Output; label: string; hint: string; icon: typeof Archive }> = [
  { value: 'zip', label: 'ZIP', hint: 'One archive with every image', icon: Archive },
  { value: 'pdf', label: 'PDF', hint: 'One page per picture', icon: FileText },
  { value: 'files', label: 'Files', hint: 'Separate downloads', icon: Files },
]

export function ExportDialog() {
  const open = useUi((s) => s.exportOpen)
  const setOpen = useUi((s) => s.setExportOpen)
  const selection = useApp((s) => s.selection)
  const meta = useApp((s) => s.meta)
  const file = useApp((s) => s.file)
  const settings = useExportSettings()
  const insights = useAi((s) => s.insights)
  const { visible } = useSlides()

  const [scope, setScope] = useState<Scope>('all')
  const [output, setOutput] = useState<Output>('zip')
  const [progress, setProgress] = useState<number | null>(null)
  const [webp, setWebp] = useState(true)

  useEffect(() => {
    void canEncodeWebp().then(setWebp)
  }, [])
  // Default to the selection when there is one.
  useEffect(() => {
    if (open) setScope(selection.length ? 'selected' : 'all')
  }, [open, selection.length])

  const slides = useMemo(() => {
    const list = scope === 'selected' ? visible.filter((s) => selection.includes(s.id)) : visible
    return list.filter((s) => s.image)
  }, [scope, visible, selection])

  const videoName = meta?.name ?? 'slides'
  const preview = useMemo(() => {
    const s = slides[0]
    if (!s) return ''
    const base = expandTemplate(templateFor(settings.template, !!insights[s.id]), {
      name: videoName,
      index: s.number ?? 1,
      total: slides.length,
      start: s.start,
      end: s.end,
      t: s.t,
      width: s.image?.width ?? 0,
      height: s.image?.height ?? 0,
      title: insights[s.id]?.title,
      taken: insightDate(insights[s.id]),
    })
    return `${base}.${output === 'pdf' ? 'jpg' : EXT[settings.format]}`
  }, [slides, settings.template, settings.format, videoName, output, insights])
  const described = slides.filter((s) => insights[s.id]).length

  const busy = progress !== null
  const lossy = output === 'pdf' || settings.format !== 'png'
  const clipCount = slides.filter((s) => s.video).length
  const clipsOut = output !== 'pdf' ? slides.filter((s) => asClip(s, settings, file)).length : 0

  const run = async () => {
    if (!slides.length || busy) return
    setProgress(0)
    try {
      if (output === 'zip') await downloadZip(slides, videoName, settings, file, setProgress)
      else if (output === 'files') await downloadFiles(slides, videoName, settings, file, setProgress)
      else await downloadPdf(slides, videoName, settings, setProgress)
      toast({
        kind: 'success',
        title:
          output === 'pdf'
            ? 'PDF ready'
            : clipsOut
              ? `${slides.length - clipsOut} image${slides.length - clipsOut === 1 ? '' : 's'} and ${clipsOut} clip${clipsOut === 1 ? '' : 's'} exported`
              : `${slides.length} image${slides.length === 1 ? '' : 's'} exported`,
        body: output === 'zip' ? 'Check your downloads folder.' : undefined,
      })
      setOpen(false)
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', body: (e as Error).message || 'Something went wrong while encoding.' })
    } finally {
      setProgress(null)
    }
  }

  const insertToken = (t: string) => settings.update({ template: settings.template + (settings.template.endsWith('_') || !settings.template ? '' : '_') + t })

  return (
    <Dialog
      open={open}
      onClose={() => !busy && setOpen(false)}
      title="Export"
      description={`${slides.length} picture${slides.length === 1 ? '' : 's'} · processed on your device`}
      className="sm:max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={run}
            disabled={!slides.length || busy}
            icon={busy ? <Loader2 className="animate-spin" /> : <Check />}
            className="min-w-36"
          >
            {busy ? `Exporting ${Math.round((progress ?? 0) * 100)}%` : `Export ${output.toUpperCase()}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {selection.length > 0 && (
          <Field label="Pictures">
            <Segmented<Scope>
              label="Which pictures"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', label: `All shown (${visible.length})` },
                { value: 'selected', label: `Selected (${selection.length})` },
              ]}
            />
          </Field>
        )}

        <Field label="Output">
          <div role="radiogroup" aria-label="Output" className="grid grid-cols-3 gap-2">
            {OUTPUTS.map((o) => {
              const active = output === o.value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setOutput(o.value)}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition-colors',
                    active ? 'border-accent bg-accent/10' : 'border-line hover:border-line-strong',
                  )}
                >
                  <o.icon className={cn('size-4', active ? 'text-accent-ink' : 'text-subtle')} aria-hidden />
                  <span className="text-sm font-medium">{o.label}</span>
                  <span className="text-[11px] leading-tight text-subtle">{o.hint}</span>
                </button>
              )
            })}
          </div>
        </Field>

        {clipCount > 0 && output !== 'pdf' && (
          <Field label={`Video clips (${clipCount})`}>
            <Segmented<'video' | 'still'>
              label="Video clips"
              value={settings.clips}
              onChange={(clips) => settings.update({ clips })}
              options={[
                { value: 'video', label: 'Video files', hint: 'Cut, cropped, with sound' },
                { value: 'still', label: 'Still frame', hint: 'One image, like a photo' },
              ]}
            />
            {settings.clips === 'video' && !file && (
              <p className="mt-2 flex gap-1.5 text-xs text-subtle">
                <Film className="mt-px size-3.5 shrink-0" aria-hidden /> This session was reopened without its video, so clips export as still frames. Open the video again to export them.
              </p>
            )}
            {clipsOut > 0 && isWindows() && onIntegratedIntel() && (
              <p className="mt-2 flex gap-1.5 text-xs text-subtle">
                <Cpu className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>
                  Your browser is using integrated Intel graphics, which encodes video slowly. If your PC has an NVIDIA or AMD graphics card, set your browser to <strong className="font-medium text-muted">High performance</strong> in Windows Settings → System → Display → Graphics, then restart it: clips export about 20× faster.
                </span>
              </p>
            )}
          </Field>
        )}

        {output !== 'pdf' && (
          <Field label="Format">
            <Segmented<ImageFormat>
              label="Image format"
              value={settings.format}
              onChange={(format) => settings.update({ format })}
              options={[
                { value: 'png', label: 'PNG', hint: 'Lossless, largest' },
                { value: 'jpeg', label: 'JPEG', hint: 'Small, universal' },
                ...(webp ? [{ value: 'webp' as const, label: 'WebP', hint: 'Smallest' }] : []),
              ]}
            />
          </Field>
        )}

        {described > 0 && output !== 'pdf' && (
          <div className="-mt-2 flex flex-col gap-2 rounded-xl border border-line bg-bg-elev p-3 text-xs text-muted">
            {settings.format === 'jpeg' ? (
              <p className="flex gap-1.5">
                <CalendarCheck className="mt-px size-3.5 shrink-0 text-accent-ink" aria-hidden />
                <span>
                  AI titles, captions and tags are saved inside each JPEG, plus the date taken from camera date stamps and dates you set, so photo apps sort them by when they were taken. The ZIP also gets photos.csv and photos.json.
                </span>
              </p>
            ) : (
              <p className="flex gap-1.5">
                <Sparkles className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>Choose JPEG to save the AI dates, titles and tags inside the files.</span>
              </p>
            )}
            {settings.format === 'jpeg' && (
              <Switch
                checked={settings.estimatedDates}
                onChange={(estimatedDates) => settings.update({ estimatedDates })}
                label="Include estimated years"
                description="Also date photos whose year the AI guessed (written as 1 January of that year)."
              />
            )}
          </div>
        )}

        {lossy && (
          <Field label="Quality" aside={`${Math.round(settings.quality * 100)}%`}>
            <Slider
              label="Quality"
              min={0.5}
              max={1}
              step={0.01}
              value={settings.quality}
              valueText={`${Math.round(settings.quality * 100)} percent`}
              onChange={(quality) => settings.update({ quality })}
            />
          </Field>
        )}

        <Field label="Max width" aside={settings.maxWidth ? `${settings.maxWidth}px` : 'Original size'}>
          <Segmented<string>
            label="Maximum width"
            value={String(settings.maxWidth)}
            onChange={(v) => settings.update({ maxWidth: Number(v) })}
            options={WIDTHS.map((w) => ({ value: String(w.value), label: w.label }))}
            className="w-full"
          />
        </Field>

        {output !== 'pdf' && (
          <Field label="File names">
            <div className="flex gap-2">
              <input
                value={settings.template}
                onChange={(e) => settings.update({ template: e.target.value })}
                spellCheck={false}
                aria-label="File name template"
                className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-bg-elev px-3 font-mono text-[13px] outline-none focus-visible:border-accent"
              />
              <Button variant="ghost" aria-label="Reset file name template" onClick={() => settings.update({ template: DEFAULT_TEMPLATE })} icon={<RotateCcw />} />
            </div>
            {described > 0 && settings.template === DEFAULT_TEMPLATE && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-subtle">
                <Sparkles className="size-3.5 shrink-0" aria-hidden /> Described photos are named by date and title: {PHOTO_TEMPLATE}
              </p>
            )}
            {described > 0 && settings.template !== DEFAULT_TEMPLATE && settings.template !== PHOTO_TEMPLATE && (
              <Button size="sm" variant="ghost" icon={<Sparkles />} className="mt-2" onClick={() => settings.update({ template: PHOTO_TEMPLATE })}>
                Name by date &amp; title
              </Button>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TOKENS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => insertToken(t)}
                  className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted hover:border-line-strong hover:text-fg"
                >
                  {t}
                </button>
              ))}
            </div>
            {preview && (
              <p className="mt-2 truncate font-mono text-xs text-subtle" aria-live="polite">
                → {preview}
              </p>
            )}
          </Field>
        )}

        {busy && (
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)}>
            <motion.div className="h-full bg-accent" animate={{ width: `${(progress ?? 0) * 100}%` }} transition={{ ease: 'easeOut' }} />
          </div>
        )}
      </div>
    </Dialog>
  )
}

function Field({ label, aside, children }: { label: string; aside?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        {aside && <span className="font-mono text-xs text-subtle">{aside}</span>}
      </div>
      {children}
    </div>
  )
}
