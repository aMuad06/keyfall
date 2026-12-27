import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Clock, Crosshair, Lock, Pencil, Play, Repeat, Timer, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { measureLabel } from '@/game/chart'
import { beatToSeconds, bpmAt } from '@/songs/load'
import { settingLabel } from '@/songs/zones'
import { useSettings } from '@/store/settings'
import { TEST_HOOKS } from '@/lib/test-hooks'
import { onControl } from '@/midi/controls'
import type { LearningPlan, Part } from '@/learning/parts'
import { LEARNING } from '@/learning/learning.config'
import { coachingCard } from '@/learning/coaching'
import { ladderSteps } from '@/learning/ladder'
import { isDue } from '@/learning/review'
import {
  connected,
  cumulativeStep,
  currentPart,
  fullSteps,
  fullUnlocked,
  groupStatus,
  pairLinkStep,
  partProgress,
  stageStep,
  STAGES,
  type SongProgress,
  type Step,
} from '@/learning/engine'
import {
  beginDrill,
  beginSession,
  continueStep,
  device,
  endSession,
  loadLearning,
  peekStep,
  setActiveStep,
  setChaining,
  stopDrill,
  useLearning,
} from '@/store/learning'
import { useDevice } from '@/store/device'
import { navigate } from '../runtime'
import { openScoreCheck } from '@/songs/library'
import { ScoreCrop } from './ScoreCrop'

const GROUPS = ['Listen', 'RH', 'LH', 'Together', 'Memory'] as const
const DOT: Record<string, string> = {
  passed: 'bg-success',
  partial: 'bg-success/45',
  skipped: 'bg-success/25',
  current: 'bg-primary ring-2 ring-primary/30',
  todo: 'bg-ink/12',
}

export function runStep(step: Step | null) {
  if (!step) return
  setActiveStep(step)
  navigate('play')
}

const shortName = (p: Part) => p.name.split(' · ')[0]
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

/** The new home for a song: parts on a timeline, what's next, sessions, and Free Practice. */
export function LearningPathScreen({ songId }: { songId: string }) {
  const { song, plan, progress, session, summary, selectedPart, source } = useLearning()
  const [, tick] = useState(0)
  useEffect(() => {
    loadLearning(songId)
    const id = setInterval(() => tick((x) => x + 1), 15000)
    return () => clearInterval(id)
  }, [songId])

  // Enter (or a MIDI-learned play button) continues to the next step, hands on the keyboard.
  useEffect(() => {
    const go = () => {
      const s = useLearning.getState()
      if (s.plan && s.progress && peekStep()) runStep(continueStep() ?? peekStep())
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey) return
      if (e.target instanceof Element && e.target.closest('button, input, textarea, [role="combobox"], [role="dialog"]')) return
      e.preventDefault()
      go()
    }
    window.addEventListener('keydown', onKey)
    const off = onControl((a) => a === 'playPause' && go())
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [])

  // Dev handle for acceptance checks over the DevTools protocol.
  useEffect(() => {
    if (!TEST_HOOKS) return
    const w = window as unknown as { __keyfall?: Record<string, unknown> }
    w.__keyfall = {
      ...w.__keyfall,
      learn: {
        state: () => {
          const s = useLearning.getState()
          return { parts: s.plan?.parts.map((p) => ({ id: p.id, name: p.name, oct: p.octaveSetting, repeatOf: p.repeatOf })), progress: s.progress, session: s.session, next: peekStep() }
        },
        continue: () => runStep(continueStep()),
        open: (partIndex: number, stage: number) => {
          const s = useLearning.getState()
          const part = s.plan!.parts[partIndex]
          runStep(stageStep(s.plan!, s.progress!, part, stage as 1))
        },
        select: (partIndex: number) => useLearning.setState({ selectedPart: useLearning.getState().plan!.parts[partIndex].id }),
      },
    }
  }, [])

  if (!song || !plan || !progress) return <div className="m-auto text-muted-foreground">Loading the Learning Path…</div>

  const now = new Date()
  const next = peekStep(now)
  const cur = currentPart(song, plan, progress)
  const conn = connected(song, plan, progress)
  const selected = plan.parts.find((p) => p.id === selectedPart) ?? null
  const totalBeats = plan.parts.at(-1)!.toBeat - plan.parts[0].fromBeat
  const secs = beatToSeconds(song, totalBeats)

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-10">
      {/* Song intro */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight">{song.title}</h1>
            {source && !source.review.approvedAt && (
              <button
                type="button"
                data-testid="chart-unapproved"
                onClick={() => (openScoreCheck(source.id), navigate('score-check'))}
                title="Everything works now. Approving the chart in Score Check confirms the notes against the printed score."
                className="rounded-full border border-secondary bg-secondary/40 px-2.5 py-0.5 text-[12px] font-medium text-secondary-foreground hover:bg-secondary/70"
              >
                Chart not yet approved
              </button>
            )}
          </div>
          <p className="text-[15px] text-muted-foreground">
            {[
              song.composer,
              song.arranger && `arr. ${song.arranger}`,
              `${bpmAt(song, 0)} BPM`,
              song.timeSignature.join('/'),
              song.keySignature,
              secs < 45 ? 'under a minute' : `about ${Math.round(secs / 60)} min`,
              `${plan.parts.length} part${plan.parts.length === 1 ? '' : 's'}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => (setActiveStep(null), navigate('play'))}>
            <Play /> Free Practice
          </Button>
          <Button variant="ghost" onClick={() => navigate('parts')}>
            <Pencil /> Edit parts
          </Button>
        </div>
      </section>

      {summary && <SessionSummaryCard lines={summary} />}

      {/* Continue + session */}
      <section className="grid gap-4 md:grid-cols-[1fr_340px]">
        <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5">
          <div>
            <div className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{session ? 'Next in your session' : 'Recommended next'}</div>
            <div className="mt-1 font-display text-xl font-semibold">{next ? next.title : 'Everything is learned'}</div>
            <p className="mt-1 text-[15px] text-muted-foreground">{next ? next.instruction : 'Mastered from memory on two different days. Keep it alive with reviews.'}</p>
          </div>
          <div className="flex items-center gap-3">
            <Button size="lg" disabled={!next} onClick={() => runStep(continueStep() ?? peekStep())}>
              Continue <ArrowRight /> <kbd className="ml-1 text-[12px] opacity-70">Enter</kbd>
            </Button>
            <span className="text-[13px] text-muted-foreground">Nothing is locked: open any part below to jump to any stage.</span>
          </div>
        </div>
        <SessionCard />
      </section>

      {/* Timeline */}
      <section className="rounded-xl border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Parts</h2>
          <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
            <span>
              Connected:{' '}
              <span className="text-foreground">
                {conn.parts ? `mm. ${measureLabel(song, conn.fromMeasure)}–${measureLabel(song, conn.toMeasure)} (${Math.round(conn.fraction * 100)}%)` : 'nothing yet'}
              </span>
            </span>
            <ChainToggle />
          </div>
        </div>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-ink/8" aria-label="How much of the song is connected">
          <div
            className="h-full rounded-full bg-success/70"
            style={{
              width: `${conn.fraction * 100}%`,
              marginLeft: plan.chaining === 'backward' ? `${(1 - conn.fraction) * 100}%` : 0,
            }}
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-2">
          {plan.parts.map((p) => (
            <PartTile
              key={p.id}
              part={p}
              progress={progress}
              plan={plan}
              grow={(p.toBeat - p.fromBeat) / totalBeats}
              current={cur?.id === p.id}
              selected={selected?.id === p.id}
              onClick={() => useLearning.setState({ selectedPart: selected?.id === p.id ? null : p.id })}
              label={p.startMeasure === p.endMeasure ? measureLabel(song, p.startMeasure) : `${measureLabel(song, p.startMeasure)}–${measureLabel(song, p.endMeasure)}`}
            />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-muted-foreground">
          <span>Dots, top to bottom: Listen · Right hand · Left hand · Together · Memory</span>
          <Legend cls={DOT.passed} label="passed" />
          <Legend cls={DOT.skipped} label="not needed (repeat of a learned part)" />
          <Legend cls={DOT.current} label="current" />
          <Legend cls={DOT.todo} label="to do" />
        </div>
      </section>

      {selected && source && <PartDetail part={selected} />}

      <FullPerformanceCard />
    </div>
  )
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-2 rounded-full ${cls}`} /> {label}
    </span>
  )
}

function PartTile(props: { part: Part; progress: SongProgress; plan: LearningPlan; grow: number; current: boolean; selected: boolean; label: string; onClick: () => void }) {
  const { part, progress } = props
  const pp = progress.parts[part.id]
  const os = part.octaveSetting
  const oct = os.L === os.R && os.R === os.both ? settingLabel(os.both).replace('Octave ', 'Oct ') : `Oct ${os.both > 0 ? '+' : ''}${os.both}*`
  // Only the part being taught shows a "current" stage; others show what's passed.
  const status = (g: (typeof GROUPS)[number]) => {
    const st = groupStatus(progress, part, g, props.plan)
    return st === 'current' && !props.current ? 'todo' : st
  }
  const due = pp?.passed[7] && pp.review.dueAt ? (isDue(pp.review, new Date()) ? 'Review due' : `Review ${fmtDay(pp.review.dueAt)}`) : null
  return (
    <button
      onClick={props.onClick}
      className={`group flex min-w-[86px] shrink-0 flex-col gap-2 rounded-lg border p-2.5 text-left transition-colors ${
        props.selected ? 'border-primary bg-primary/10' : props.current ? 'border-primary/50 bg-ink/[0.04]' : 'border-ink/8 bg-ink/[0.02] hover:bg-ink/[0.05]'
      }`}
      style={{ flexGrow: props.grow * 100, flexBasis: 0 }}
      aria-pressed={props.selected}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="whitespace-nowrap text-[13px] font-semibold">{shortName(part)}</span>
        {part.repeatOf && <Repeat className="size-3 text-muted-foreground" aria-label="Repeat of an earlier part" />}
      </div>
      <span className="truncate text-[12px] text-muted-foreground">{part.cadenza ? `Cadenza · ${props.label}` : `m. ${props.label}`}</span>
      <div className="flex flex-col gap-1">
        {GROUPS.map((g) => (
          <span key={g} className={`h-1.5 rounded-full ${DOT[status(g)]}`} title={g} />
        ))}
      </div>
      <span className="text-[11px] text-muted-foreground" title={os.L !== os.R ? `Right hand ${settingLabel(os.R)}, left hand ${settingLabel(os.L)}` : undefined}>
        {oct}
      </span>
      {(pp?.drill || (pp?.troubleSpots.length ?? 0) > 0) && (
        <span className="flex items-center gap-1 text-[11px] text-primary">
          <Crosshair className="size-3" /> {pp?.drill ? 'drilling' : `${pp!.troubleSpots.length} spot${pp!.troubleSpots.length > 1 ? 's' : ''}`}
        </span>
      )}
      {due && <span className={`text-[11px] ${due === 'Review due' ? 'text-primary' : 'text-muted-foreground'}`}>{due}</span>}
    </button>
  )
}

function ChainToggle() {
  const plan = useLearning((s) => s.plan)!
  return (
    <span className="flex items-center gap-1" title="Forward: Part 1 first. Backward: the last part first, each new part added in front (often suggested for the cadenza).">
      Order
      {(['forward', 'backward'] as const).map((c) => (
        <button
          key={c}
          onClick={() => setChaining(c)}
          className={`rounded-md px-2 py-0.5 ${plan.chaining === c ? 'bg-secondary text-foreground' : 'hover:bg-ink/5'}`}
        >
          {c === 'forward' ? 'Forward' : 'Backward'}
        </button>
      ))}
    </span>
  )
}

function SessionCard() {
  const session = useLearning((s) => s.session)
  const plan = useLearning((s) => s.plan)!
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(id)
  }, [])
  if (!session)
    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 font-display font-semibold">
          <Timer className="size-4 text-muted-foreground" /> Today's session
        </div>
        <p className="text-[13px] text-muted-foreground">Keyfall builds the plan: a warm-up review, new work, a run from the start, and a quick memory check.</p>
        <div className="flex gap-2">
          {LEARNING.session.lengthsMin.map((m) => (
            <Button key={m} variant="secondary" onClick={() => beginSession(m)}>
              {m} min
            </Button>
          ))}
        </div>
      </div>
    )
  const elapsed = (Date.now() - new Date(session.startedAt).getTime()) / 1000
  const clock = `${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-card p-5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-display font-semibold">
          <Clock className="size-4 text-primary" /> Session · <span className="tabular-nums">{clock}</span> / {session.minutes}:00
        </span>
        <Button size="sm" variant="ghost" onClick={() => endSession()}>
          End
        </Button>
      </div>
      <ol className="flex flex-col gap-1 text-[13px]">
        {session.blocks.map((b, i) => (
          <li key={i} className={`flex items-center justify-between gap-2 ${i === session.index ? 'text-foreground' : i < session.index ? 'text-muted-foreground line-through' : 'text-muted-foreground'}`}>
            <span className="flex items-center gap-1.5">
              {i < session.index ? <Check className="size-3.5 text-success" /> : <span className={`size-1.5 rounded-full ${i === session.index ? 'bg-primary' : 'bg-ink/20'}`} />}
              {b.kind === 'new' && b.partId ? `New work: ${shortName(plan.parts.find((p) => p.id === b.partId) ?? plan.parts[0])}` : b.label}
            </span>
            <span className="tabular-nums">~{b.minutes} min</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function SessionSummaryCard({ lines }: { lines: string[] }) {
  return (
    <section className="rounded-xl border border-success/30 bg-card p-5">
      <div className="flex items-start justify-between">
        <h2 className="font-display text-lg font-semibold">Session done</h2>
        <Button size="icon" variant="ghost" aria-label="Dismiss" onClick={() => useLearning.setState({ summary: null })}>
          <X />
        </Button>
      </div>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px]">
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </section>
  )
}

function PartDetail({ part }: { part: Part }) {
  const { song, plan, progress, source } = useLearning()
  const d = device()
  const card = useMemo(() => coachingCard(song!, plan!, part, d), [song, plan, part]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!song || !plan || !progress || !source) return null
  const pp = progress.parts[part.id] ?? partProgress(JSON.parse(JSON.stringify(progress)), part.id)
  const pair = pairLinkStep(song, plan, progress, part)
  const cum = cumulativeStep(song, plan, progress, part)
  const isFirst = (plan.chaining === 'forward' ? plan.parts[0] : plan.parts.at(-1)!).id === part.id
  const steps = ladderSteps()
  return (
    <section className="grid gap-5 rounded-xl border bg-card p-5 lg:grid-cols-[1.1fr_1fr]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">{part.name}</h2>
            {part.repeatOf && (
              <p className="text-[13px] text-muted-foreground">
                Repeats {shortName(plan.parts.find((p) => p.id === part.repeatOf)!)}: once that part is learned, this one starts at Together in time as review.
              </p>
            )}
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={() => useLearning.setState({ selectedPart: null })}>
            <X />
          </Button>
        </div>
        <div className="overflow-x-auto">
          <ScoreCrop base={source.base} layout={source.layout} startMeasure={part.startMeasure} endMeasure={part.endMeasure} height={110} />
        </div>

        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Stages</h3>
          <ul className="flex flex-col divide-y divide-ink/5 rounded-lg border border-ink/8">
            {STAGES.map((s) => {
              const passed = pp.passed[s.n]
              const best = pp.bestCloseness[String(s.n)]
              const isCur = pp.stage === s.n && !passed
              return (
                <li key={s.n} className="flex items-center gap-3 px-3 py-2 text-[14px]">
                  <span className={`grid size-5 place-items-center rounded-full text-[11px] ${passed ? 'bg-success/20 text-success' : isCur ? 'bg-primary/20 text-primary' : 'bg-ink/5 text-muted-foreground'}`}>
                    {passed ? <Check className="size-3" /> : s.n}
                  </span>
                  <span className="flex-1">{s.label}</span>
                  {best !== undefined && <span className="tabular-nums text-[13px] text-muted-foreground">best {best.toFixed(1)}</span>}
                  <Button size="sm" variant={isCur ? 'default' : 'ghost'} onClick={() => runStep(stageStep(plan, progress, part, s.n))}>
                    {isCur ? 'Start' : 'Open'}
                  </Button>
                </li>
              )
            })}
            {!isFirst && (
              <LinkRow label="Link with the neighbouring part" step={pair} done={!!pp.link.pairPassed} best={pp.bestCloseness.pair} />
            )}
            <LinkRow label="Cumulative run from the start" step={cum} done={!!pp.link.cumPassed} best={pp.bestCloseness.cumulative} />
          </ul>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Tempo ladder</h3>
          <div className="flex flex-col gap-1.5 text-[12px]">
            {(['R', 'L', 'both'] as const).map((h) => (
              <div key={h} className="flex items-center gap-2">
                <span className="w-20 text-muted-foreground">{h === 'R' ? 'Right hand' : h === 'L' ? 'Left hand' : 'Together'}</span>
                <div className="flex flex-1 gap-1">
                  {steps.map((t) => (
                    <span
                      key={t}
                      className={`flex-1 rounded py-0.5 text-center tabular-nums ${
                        t === pp.ladderTempoPct[h]
                          ? 'bg-primary text-primary-foreground'
                          : t < pp.ladderTempoPct[h] && t >= LEARNING.ladder.start
                            ? 'bg-primary/20 text-primary'
                            : 'bg-ink/5 text-muted-foreground'
                      }`}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Trouble spots</h3>
          {pp.drill ? (
            <div className="flex items-center justify-between rounded-lg border border-primary/30 px-3 py-2 text-[14px]">
              <span>
                Drilling m. {measureLabel(song, pp.drill.measure)} ({pp.drill.phase === 'wait' ? 'notes' : pp.drill.phase === 'flow' ? `${pp.drill.cleanLoops} of ${LEARNING.drill.cleanLoops} clean loops` : 'back in context'})
              </span>
              <span className="flex gap-1">
                <Button size="sm" onClick={() => runStep(continueStep())}>
                  Continue drill
                </Button>
                <Button size="sm" variant="ghost" onClick={() => stopDrill(part.id)}>
                  Stop
                </Button>
              </span>
            </div>
          ) : pp.troubleSpots.length ? (
            <ul className="flex flex-col gap-1.5">
              {pp.troubleSpots.map((s) => (
                <li key={s.measure} className="flex items-center justify-between rounded-lg border border-ink/8 px-3 py-2 text-[14px]">
                  <span>
                    m. {measureLabel(song, s.measure)}, beat {s.beat + 1}: wrong in {s.errorRuns} of the last {LEARNING.drill.window} runs
                  </span>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await beginDrill({ partId: part.id, measure: s.measure, beat: s.beat, hand: STAGES[pp.stage - 1].hands })
                      runStep(continueStep())
                    }}
                  >
                    <Crosshair /> Drill
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">None. A measure that goes wrong in 3 of 4 runs shows up here.</p>
          )}
          {pp.drills.some((x) => x.finishedAt) && (
            <p className="mt-2 text-[12px] text-muted-foreground">
              Fixed: {pp.drills.filter((x) => x.finishedAt).map((x) => `m. ${measureLabel(song, x.measure)}`).join(', ')}
            </p>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Review</h3>
          <p className="text-[14px]">
            {pp.passed[7] && pp.review.dueAt
              ? isDue(pp.review, new Date())
                ? 'Due now: Continue will bring it up first.'
                : `Next review ${fmtDay(pp.review.dueAt)} (every ${pp.review.intervalDays} day${pp.review.intervalDays === 1 ? '' : 's'} for now).`
              : 'Starts when Together in time passes.'}
          </p>
        </div>

        <div className="rounded-lg border border-ink/8 bg-ink/[0.02] p-4">
          <h3 className="mb-2 font-display font-semibold">Coaching</h3>
          <dl className="flex flex-col gap-2 text-[14px]">
            {card.lines.map((l) => (
              <div key={l.label}>
                <dt className="text-[12px] font-medium text-muted-foreground">{l.label}</dt>
                <dd>{l.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

function LinkRow({ label, step, done, best }: { label: string; step: Step | null; done: boolean; best?: number }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-[14px]">
      <span className={`grid size-5 place-items-center rounded-full ${done ? 'bg-success/20 text-success' : 'bg-ink/5 text-muted-foreground'}`}>
        {done ? <Check className="size-3" /> : step ? <ArrowRight className="size-3" /> : <Lock className="size-3" />}
      </span>
      <span className="flex-1">
        {label}
        {!step && <span className="ml-2 text-[12px] text-muted-foreground">after Together in time</span>}
      </span>
      {best !== undefined && <span className="tabular-nums text-[13px] text-muted-foreground">best {best.toFixed(1)}</span>}
      {step && (
        <Button size="sm" variant="ghost" onClick={() => runStep(step)}>
          Open
        </Button>
      )}
    </li>
  )
}

function FullPerformanceCard() {
  const { song, plan, progress } = useLearning()
  const pedal = useDevice((s) => s.pedal)
  if (!song || !plan || !progress) return null
  const unlocked = fullUnlocked(plan, progress)
  const full = fullSteps(song, plan, progress)
  const learned = plan.parts.filter((p) => progress.parts[p.id]?.passed[7]).length
  const days = new Set(progress.full.blindRuns.filter((r) => r.closeness >= LEARNING.mastery.closeness && r.tempo >= 100).map((r) => r.at.slice(0, 10))).size
  return (
    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border bg-card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          {unlocked ? null : <Lock className="size-4 text-muted-foreground" />} Full Performance
        </h2>
        {progress.full.masteredAt ? (
          <p className="mt-1 text-success">Mastered on {fmtDay(progress.full.masteredAt)}.</p>
        ) : unlocked && full ? (
          <>
            <p className="mt-1 text-[14px] text-muted-foreground">
              The whole song in time at 100%, then from memory. Mastered = Closeness {LEARNING.mastery.closeness}+ from memory on {LEARNING.mastery.distinctDays} different days ({days} so far).
            </p>
            <div className="mt-3 flex gap-2">
              <Button onClick={() => runStep(full.flow)}>In time</Button>
              <Button variant="secondary" onClick={() => runStep(full.blind)}>
                From memory
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-1 text-[14px] text-muted-foreground">
            Unlocks when every part has passed Together in time ({learned} of {plan.parts.length}) and a cumulative run of the whole song passes at 100%.
          </p>
        )}
      </div>
      <div className="rounded-xl border bg-card p-5 text-[14px]">
        <h2 className="font-display text-lg font-semibold">GX49 for this song</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Sustain footswitch plugged in {pedal ? '(pressed now)' : '(press it once: the Pedal label in the status bar lights)'}.</li>
          <li>A dynamic velocity curve, not a fixed-velocity setting; pitch bend and mod wheel untouched; transpose at 0.</li>
          <li>Velocity curve and global MIDI channel are set in the GX49's setup functions; Nektar's user guide lists the button combinations.</li>
          {useSettings.getState().octaveMode === 'software' ? (
            <li>Octave buttons: leave them alone. Keyfall shifts octaves for you; each part's card shows the octave it plays in (Settings → Keyboard to switch to manual).</li>
          ) : (
            <li>Octave buttons: each part shows its setting; in-song changes get a dashed line and a countdown.</li>
          )}
        </ul>
      </div>
    </section>
  )
}
