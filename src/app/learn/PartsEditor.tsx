import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, RotateCcw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { measureLabel } from '@/game/chart'
import { cutsOf, planFromCuts, proposeParts, validatePlan } from '@/learning/parts'
import { settingLabel } from '@/songs/zones'
import { device, loadLearning, savePlan, useLearning } from '@/store/learning'
import { navigate } from '../runtime'

const PART_TINTS = ['color-mix(in srgb, var(--hand-right) 18%, transparent)', 'color-mix(in srgb, var(--hand-left) 18%, transparent)']

/**
 * Parts Editor: the score with part boundaries drawn on it. Click a bar line in the strip to
 * split or merge there; drag a boundary to move it. Parts that no longer fit 49 keys per hand
 * are split again automatically (inside the measure, at the widest gap). Saved to parts.json.
 */
export function PartsEditor({ songId }: { songId: string }) {
  const { song, plan, source } = useLearning()
  const [cuts, setCuts] = useState<number[] | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const draggingRef = useRef<number | null>(null)
  draggingRef.current = dragging
  useEffect(() => {
    loadLearning(songId)
  }, [songId])
  useEffect(() => {
    if (song && plan && cuts === null) setCuts(cutsOf(song, plan))
  }, [song, plan, cuts])
  useEffect(() => {
    const up = () => setDragging(null)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])

  const draft = useMemo(() => (song && plan && cuts ? planFromCuts(song, cuts, device(), plan.chaining, plan) : null), [song, plan, cuts])
  if (!song || !plan || !draft || !cuts || !source) return <div className="m-auto text-muted-foreground">Loading…</div>
  const problems = validatePlan(song, draft, device())
  const partOfMeasure = (m: number) => draft.parts.findIndex((p) => m >= p.startMeasure && m <= p.endMeasure)
  const changed = JSON.stringify(cuts) !== JSON.stringify(cutsOf(song, plan))

  const toggle = (bar: number) => setCuts((c) => (c!.includes(bar) ? c!.filter((x) => x !== bar) : [...c!, bar].sort((a, b) => a - b)))
  const moveTo = (bar: number) => {
    const from = draggingRef.current
    if (from === null || from === bar || cuts.includes(bar)) return
    const others = cuts.filter((x) => x !== from)
    // Don't jump over a neighbouring boundary.
    const lo = Math.max(1, ...others.filter((x) => x < from))
    const hi = Math.min(song.measures.length + 1, ...others.filter((x) => x > from))
    if (bar <= lo || bar >= hi) return
    setCuts([...others, bar].sort((a, b) => a - b))
    setDragging(bar)
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Parts</h1>
          <p className="text-[14px] text-muted-foreground">
            Click a bar line to split or merge there; drag a boundary to move it. Each hand must fit the GX49 at one octave setting, so parts that don't are split
            again inside the measure automatically.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => navigate('learn')}>
            <ArrowLeft /> Back
          </Button>
          <Button variant="secondary" onClick={() => setCuts(cutsOf(song, proposeParts(song, device(), plan.chaining)))}>
            <RotateCcw /> Proposed parts
          </Button>
          <Button
            disabled={problems.length > 0}
            onClick={async () => {
              await savePlan(draft)
              toast.success(`Saved ${draft.parts.length} parts`, { description: import.meta.env.DEV ? `assets/songs/${songId}/parts.json` : undefined })
              navigate('learn')
            }}
          >
            <Save /> Save{changed ? '' : ' (unchanged)'}
          </Button>
        </div>
      </div>

      {/* Measure strip with boundaries */}
      <div className="overflow-x-auto rounded-xl border bg-card p-4">
        <div className="flex select-none items-stretch" onPointerLeave={() => setDragging(null)}>
          {song.measures.map((m, i) => {
            const pi = partOfMeasure(m.index)
            const bar = m.index // boundary before measure m.index
            const isCut = cuts.includes(bar)
            const partStart = draft.parts[pi]?.startMeasure === m.index
            return (
              <div key={m.index} className="flex items-stretch">
                {i > 0 && (
                  <button
                    aria-label={`${isCut ? 'Merge at' : 'Split before'} measure ${measureLabel(song, m.index)}`}
                    onClick={() => dragging === null && toggle(bar)}
                    onPointerDown={(e) => {
                      if (isCut) {
                        e.preventDefault()
                        setDragging(bar)
                      }
                    }}
                    onPointerEnter={() => moveTo(bar)}
                    className={`group relative w-2.5 shrink-0 ${isCut ? 'cursor-ew-resize' : 'cursor-pointer'}`}
                  >
                    <span className={`absolute inset-y-0 left-1/2 -translate-x-1/2 rounded ${isCut ? 'w-1 bg-primary' : 'w-px bg-ink/10 group-hover:w-0.5 group-hover:bg-primary/60'}`} />
                  </button>
                )}
                <div className="flex w-10 shrink-0 flex-col items-center justify-end rounded-sm py-1" style={{ background: PART_TINTS[pi % 2] }}>
                  {partStart && <span className="mb-1 text-[10px] font-semibold text-foreground/80">P{pi + 1}</span>}
                  <span className="text-[11px] tabular-nums text-muted-foreground">{measureLabel(song, m.index)}</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        {/* Score pages with part overlays */}
        <div className="flex flex-col gap-4">
          {source.layout?.pages.map((p, pageIdx) => (
            <div key={p.file} className="relative overflow-hidden rounded-md bg-white">
              <img src={`${source.base}/${p.file}`} alt={`Score page ${pageIdx + 1}`} className="block w-full" draggable={false} />
              {source.layout!.measures
                .filter((m) => m.page === pageIdx + 1)
                .map((m) => {
                  const pi = partOfMeasure(m.index)
                  const first = draft.parts[pi]?.startMeasure === m.index
                  return (
                    <div
                      key={m.index}
                      className="absolute"
                      style={{
                        left: `${(m.x0 / p.width) * 100}%`,
                        width: `${((m.x1 - m.x0) / p.width) * 100}%`,
                        top: `${(m.y0 / p.height) * 100}%`,
                        height: `${((m.y1 - m.y0) / p.height) * 100}%`,
                        background: PART_TINTS[pi % 2],
                        borderLeft: first ? '3px solid var(--primary)' : undefined,
                      }}
                    >
                      {first && <span className="absolute -top-0.5 left-1 rounded bg-primary px-1 text-[11px] font-semibold text-primary-foreground">Part {pi + 1}</span>}
                    </div>
                  )
                })}
            </div>
          ))}
        </div>

        {/* Part list */}
        <div className="flex flex-col gap-2">
          {problems.map((pr, i) => (
            <p key={i} className="rounded-md bg-destructive/15 px-3 py-2 text-[13px] text-destructive">
              {pr.text}
            </p>
          ))}
          <ol className="flex flex-col gap-1.5">
            {draft.parts.map((p) => {
              const sub = Math.abs(song.measures[p.startMeasure - 1].startBeat - p.fromBeat) > 1e-6
              const os = p.octaveSetting
              return (
                <li key={p.id} className="rounded-lg border border-ink/8 bg-card px-3 py-2 text-[13px]">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-muted-foreground">
                    {os.L === os.R && os.R === os.both ? settingLabel(os.both) : `R ${settingLabel(os.R).toLowerCase()} · L ${settingLabel(os.L).toLowerCase()} · together ${settingLabel(os.both).toLowerCase()}`}
                    {p.bothOutside ? ` · ${p.bothOutside} off the keys together` : ''}
                  </div>
                  {sub && <div className="text-muted-foreground">Starts inside m. {measureLabel(song, p.startMeasure)} (split to fit the keyboard)</div>}
                  {p.repeatOf && <div className="text-muted-foreground">Repeats {draft.parts.find((x) => x.id === p.repeatOf)?.name.split(' · ')[0]}</div>}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </div>
  )
}
