import { useEffect, useMemo, useRef, useState } from 'react'
import { motionReduced, useSettings } from '@/store/settings'
import { toast } from 'sonner'
import { ArrowLeft, Crosshair, Crown, Download, GraduationCap, Pause, Play, RotateCcw, SkipForward, Star, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { audioContext } from '@/audio/context'
import { isBlack, noteName } from '@/game/keyboard-layout'
import { attemptToMidi } from '@/game/midi-file'
import { HAND as HAND_COLORS, P } from '@/theme/palette'
import type { Chart } from '@/game/chart'
import { REWARDS, type Grade } from '@/grading/grading.config'
import type { Report } from '@/grading/score'
import type { Attempt } from '@/grading/types'
import { setPrefs, useGame } from '@/store/game'
import { beginDrill, continueStep, setActiveStep, useLearning } from '@/store/learning'
import { StageBanner } from '../game/panels'
import { onControl } from '@/midi/controls'
import { navigate, piano } from '../runtime'

export function ReportScreen() {
  const result = useGame((s) => s.result)
  const attempts = useGame((s) => s.attempts)
  // Esc leaves; R (or a MIDI-learned restart) plays the same section again. In the Learning
  // Path, Enter / Space / MIDI play continue (StepResultBanner); in Free Practice they replay.
  useEffect(() => {
    const inStep = () => !!useGame.getState().result?.attempt.step
    const again = () => navigate('play') // same as "Play again"

    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (e.metaKey || e.ctrlKey || target?.closest('input, textarea')) return
      // A focused button keeps Enter and Space for itself; letters and Esc always work.
      if ((e.key === 'Enter' || e.key === ' ') && target?.closest('button')) return
      if (e.key === 'Escape') navigate(inStep() ? 'learn' : 'play')
      else if (e.key.toLowerCase() === 'r') again()
      else if (!inStep() && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        again()
      }
    }
    window.addEventListener('keydown', onKey)
    const off = onControl((a) => {
      if (a === 'restart' || (a === 'playPause' && !inStep())) again()
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [])
  if (!result) {
    return (
      <div className="m-auto text-muted-foreground">
        No attempt yet. <Button variant="link" onClick={() => navigate('play')}>Play</Button>
      </div>
    )
  }
  const { attempt, report, chart } = result
  const fromPath = !!attempt.step
  const sameSection = attempts.filter(
    (a) =>
      a.songId === attempt.songId &&
      a.section.startMeasure === attempt.section.startMeasure &&
      a.section.endMeasure === attempt.section.endMeasure &&
      a.section.fromBeat === attempt.section.fromBeat &&
      a.section.toBeat === attempt.section.toBeat &&
      (a.hands ?? 'both') === (attempt.hands ?? 'both') &&
      a.summary,
  )
  const previous = sameSection.filter((a) => a.id !== attempt.id)
  const best = previous.length ? Math.max(...previous.map((a) => a.summary!.closeness)) : null
  const last = previous.at(-1)?.summary?.closeness ?? null

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-10">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => navigate(fromPath ? 'learn' : 'play')}>
          <ArrowLeft /> {fromPath ? 'Learning Path' : 'Back to the song'}
        </Button>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => exportMid(attempt, chart)}>
            <Download /> Export .mid
          </Button>
          {!fromPath && (
            <Button size="sm" onClick={() => navigate('play')}>
              <RotateCcw /> Play again <kbd className="ml-1 text-[12px] opacity-70">R</kbd>
            </Button>
          )}
        </div>
      </div>

      {fromPath && <StepResultBanner attemptId={attempt.id} />}

      <Headline report={report} attempt={attempt} chart={chart} best={best} last={last} />

      <div className="grid gap-3 md:grid-cols-2">
        {(['notes', 'timing', 'duration', 'tempo'] as const).map((k) => (
          <SubBar key={k} label={k[0].toUpperCase() + k.slice(1)} value={report.sub[k]} text={k === 'tempo' ? `${report.explanations.tempo} ${report.tempoVerdict}` : report.explanations[k]} />
        ))}
      </div>

      <Section title="Your notes against the score">
        <PianoRollCompare report={report} attempt={attempt} chart={chart} />
      </Section>

      <div className="grid gap-5 md:grid-cols-2">
        <Section title="Tempo through the run">
          <TempoGraph report={report} chart={chart} />
        </Section>
        <Section title="Timing: early or late?">
          <Histogram errors={report.rawErrors} />
        </Section>
      </div>

      <Section title="Measures (click one to loop it)">
        <Heatmap report={report} chart={chart} />
      </Section>

      <div className="grid gap-5 md:grid-cols-2">
        <Section title="Top mistakes">
          {report.mistakes.length ? (
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px]">
              {report.mistakes.map((m, i) => (
                <li key={i}>{m.text}</li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">Nothing to fix. Try a faster tempo.</p>
          )}
        </Section>
        <Section title="Progress on this section">
          <ProgressChart attempts={sameSection} currentId={attempt.id} />
        </Section>
      </div>
    </div>
  )
}

/** Learning Path runs: the stage result on top, the next step, and a Spot Drill offer if one is due. */
function StepResultBanner({ attemptId }: { attemptId: string }) {
  const last = useLearning((s) => s.lastResult)
  const song = useLearning((s) => s.song)
  const [dismissed, setDismissed] = useState(false)
  const next = () => {
    const step = continueStep()
    setActiveStep(step)
    navigate(step ? 'play' : 'learn') // null: the session just ended, so show its summary
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement)?.closest('button')) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    const off = onControl((a) => a === 'playPause' && next())
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [])
  if (!last || last.attemptId !== attemptId) return null
  const offer = last.result.drillOffer
  const label = (m: number) => {
    const x = song?.measures[m - 1]
    return x ? (x.segment ? `${x.number}·${x.segment + 1}` : String(x.number)) : String(m)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{last.step.title}</div>
          <StageBanner result={last.result} />
        </div>
        <div className="flex gap-2">
          <Button onClick={next}>
            <SkipForward /> Next step <span className="ml-1 text-xs opacity-70">Enter</span>
          </Button>
          <Button variant="ghost" onClick={() => navigate('learn')}>
            <GraduationCap /> Learning Path
          </Button>
        </div>
      </div>
      {offer && !dismissed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-[15px]">
          <span>
            Measure {label(offer.measure)}, beat {offer.beat + 1} went wrong in {offer.errorRuns} of your last 4 runs. A short Spot Drill: just that measure, slower, then
            back in context.
          </span>
          <span className="flex gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await beginDrill(offer)
                next()
              }}
            >
              <Crosshair /> Drill this spot
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
              Not now
            </Button>
          </span>
        </div>
      )}
    </div>
  )
}

async function exportMid(a: Attempt, chart: Chart) {
  const bytes = attemptToMidi(a, chart.targetBpm)
  const name = `${chart.title} m${a.section.startMeasure}-${a.section.endMeasure} ${a.practiceTempoPct}% ${a.createdAt.slice(0, 16).replace(':', '')}.mid`
  const path = await window.keyfall?.attempts.exportMid(name, bytes)
  if (path) toast.success('Saved MIDI file', { description: path })
}

function Headline({ report, attempt, chart, best, last }: { report: Report; attempt: Attempt; chart: Chart; best: number | null; last: number | null }) {
  const reward = REWARDS[report.grade as Grade]
  const delta = (ref: number | null, label: string) =>
    ref === null ? null : (
      <span className={report.closeness >= ref ? 'text-success' : 'text-destructive'}>
        {report.closeness >= ref ? '+' : ''}
        {(report.closeness - ref).toFixed(1)} vs {label}
      </span>
    )
  return (
    <div className="flex items-center gap-8 rounded-xl border bg-card p-6">
      <div>
        <div className="text-sm text-muted-foreground">Closeness</div>
        <div className="font-display text-6xl font-semibold tabular-nums" aria-label={`Closeness ${report.closeness.toFixed(1)}`}>
          <CountUp value={report.closeness} />
        </div>
      </div>
      <div className="flex flex-col items-center">
        <div className="font-display text-5xl font-bold text-primary">{report.grade}</div>
        <div className="mt-1 flex gap-0.5 text-primary">
          {Array.from({ length: reward.crowns }, (_, i) => <Crown key={`c${i}`} className="size-5 fill-current" />)}
          {Array.from({ length: reward.stars }, (_, i) => <Star key={`s${i}`} className="size-5 fill-current" />)}
          {reward.crowns + reward.stars === 0 && <span className="text-xs text-muted-foreground">keep going</span>}
        </div>
      </div>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <span>
          {attempt.mode[0].toUpperCase() + attempt.mode.slice(1)} · {attempt.practiceTempoPct}% tempo ({Math.round(chart.targetBpm)} BPM; the piece is {chart.realBpm}) ·
          measures {chart.bars[0]?.label}–{chart.bars.at(-1)?.label}
        </span>
        <span className="flex gap-3">
          {delta(best, 'your best') ?? <span>First attempt on this section</span>}
          {delta(last, 'last time')}
        </span>
        {attempt.summary && !attempt.summary.completed && <span className="text-destructive">Run ended early (Classic).</span>}
        {chart.outOfRange > 0 && <span>{chart.outOfRange} notes outside your keyboard's range were not scored.</span>}
      </div>
    </div>
  )
}

function SubBar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-lg">{value.toFixed(1)}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">{text}</p>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h3 className="mb-3 font-medium">{title}</h3>
      {children}
    </section>
  )
}

// --- piano roll ------------------------------------------------------------------

type PlayMode = 'reference' | 'attempt' | 'both'

function PianoRollCompare({ report, attempt, chart }: { report: Report; attempt: Attempt; chart: Chart }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(0.12) // px per ms
  const [scroll, setScroll] = useState(0) // ms at the left edge
  const [playing, setPlaying] = useState<PlayMode | null>(null)
  const playStart = useRef<{ ctxTime: number; fromMs: number } | null>(null)
  const a = report.alignment

  const lanes = useMemo(() => {
    const pitches = [...chart.notes.filter((n) => n.judged).map((n) => n.midi), ...attempt.events.map((e) => e.midi)]
    const lo = Math.min(...pitches) - 2
    const hi = Math.max(...pitches) + 2
    return { lo, hi }
  }, [chart, attempt])

  const endMs = Math.max(chart.endMs, ...attempt.events.map((e) => e.offMs))

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let raf = 0
    const hatch = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 6
      const g = c.getContext('2d')!
      g.strokeStyle = P.ink(0.7)
      g.beginPath()
      g.moveTo(0, 6)
      g.lineTo(6, 0)
      g.stroke()
      return ctx.createPattern(c, 'repeat')!
    })()
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const r = canvas.getBoundingClientRect()
      if (canvas.width !== Math.round(r.width * dpr)) {
        canvas.width = Math.round(r.width * dpr)
        canvas.height = Math.round(r.height * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const W = r.width
      const H = r.height
      const kw = 44
      const rows = lanes.hi - lanes.lo + 1
      const rh = H / rows
      const x = (t: number) => kw + (t - scroll) * zoom
      const y = (m: number) => (lanes.hi - m) * rh
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = P.highway
      ctx.fillRect(0, 0, W, H)
      for (let m = lanes.lo; m <= lanes.hi; m++) {
        if (isBlack(m)) {
          ctx.fillStyle = P.shade(P.dark ? 0.25 : 0.05)
          ctx.fillRect(kw, y(m), W - kw, rh)
        }
      }
      for (const b of chart.bars) {
        ctx.fillStyle = P.ink(0.08)
        ctx.fillRect(x(b.t), 0, 1, H)
        ctx.fillStyle = P.ink(0.45)
        ctx.font = '10px -apple-system, sans-serif'
        ctx.fillText(b.label, x(b.t) + 3, 10)
      }
      // Reference: outlined bars
      const ref = chart.notes.filter((n) => n.judged)
      ctx.lineWidth = 1.5
      for (const n of ref) {
        ctx.strokeStyle = HAND_COLORS[n.hand]
        ctx.strokeRect(x(n.start) + 0.5, y(n.midi) + 1.5, Math.max(3, (n.end - n.start) * zoom) - 1, rh - 3)
      }
      // Attempt: filled bars on top
      const handOf = new Map(a.matches.map((m) => [m.played, m.ref.hand]))
      const wrongSet = new Set(a.wrong.map((w) => w.played))
      const extraSet = new Set(a.extra)
      for (const e of attempt.events) {
        const px = x(e.onMs)
        const pw = Math.max(3, (e.offMs - e.onMs) * zoom)
        if (px > W || px + pw < kw) continue
        if (extraSet.has(e)) ctx.fillStyle = hatch
        else if (wrongSet.has(e)) ctx.fillStyle = P.wrong
        else ctx.fillStyle = HAND_COLORS[handOf.get(e) ?? 'R']
        ctx.globalAlpha = extraSet.has(e) ? 1 : 0.7
        ctx.fillRect(px, y(e.midi) + 3, pw, rh - 6)
        ctx.globalAlpha = 1
      }
      // Keyboard on the left edge
      for (let m = lanes.lo; m <= lanes.hi; m++) {
        ctx.fillStyle = isBlack(m) ? '#1b1d27' : '#e9e6de'
        ctx.fillRect(0, y(m), kw, rh - 0.5)
        if (m % 12 === 0 && rh > 7) {
          ctx.fillStyle = '#333'
          ctx.font = `${Math.min(10, rh)}px -apple-system, sans-serif`
          ctx.fillText(noteName(m), 3, y(m) + rh - 2)
        }
      }
      // Playhead
      if (playStart.current) {
        const t = playStart.current.fromMs + (audioContext().currentTime - playStart.current.ctxTime) * 1000
        ctx.fillStyle = P.primary
        ctx.fillRect(x(t), 0, 2, H)
        if (x(t) > W - 40) setScroll(t - 200)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [zoom, scroll, lanes, chart, attempt, a])

  const stop = () => {
    piano.stopAll()
    playStart.current = null
    setPlaying(null)
  }
  useEffect(() => () => piano.stopAll(), [])

  const play = (mode: PlayMode) => {
    stop()
    const ctx = audioContext()
    const from = Math.max(0, scroll)
    const t0 = ctx.currentTime + 0.15
    const refVoice = piano.player(mode === 'both' ? 1 : 0)
    const attVoice = piano.player(mode === 'both' ? -1 : 0)
    if (!refVoice || !attVoice) return
    if (mode !== 'attempt')
      for (const n of chart.notes) if (n.judged && n.start >= from) refVoice.playAt(n.midi, 72, t0 + (n.start - from) / 1000, Math.max(0.05, (n.end - n.start) / 1000))
    if (mode !== 'reference')
      for (const e of attempt.events) if (e.onMs >= from) attVoice.playAt(e.midi, e.velocity, t0 + (e.onMs - from) / 1000, Math.max(0.05, (e.offMs - e.onMs) / 1000))
    playStart.current = { ctxTime: t0, fromMs: from }
    setPlaying(mode)
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        {(['reference', 'attempt', 'both'] as const).map((m) => (
          <Button key={m} size="sm" variant={playing === m ? 'default' : 'secondary'} onClick={() => (playing === m ? stop() : play(m))}>
            {playing === m ? <Pause /> : <Play />} {m === 'reference' ? 'Reference' : m === 'attempt' ? 'My attempt' : 'Both (me left, score right)'}
          </Button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.02, z / 1.5))}>
            <ZoomOut />
          </Button>
          <Button size="icon" variant="ghost" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1, z * 1.5))}>
            <ZoomIn />
          </Button>
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="h-80 w-full rounded-md"
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) setZoom((z) => Math.max(0.02, Math.min(1, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))
          else setScroll((s) => Math.max(0, Math.min(endMs, s + (e.deltaX || e.deltaY) / zoom)))
        }}
      />
      <p className="mt-2 text-[12px] text-muted-foreground">
        Outlines are the score; filled bars are what you played. Red = wrong note, hatched = extra note, an empty outline = missed. Scroll to move, ⌘-scroll to
        zoom.
      </p>
    </div>
  )
}

// --- small charts (SVG) ------------------------------------------------------------

function TempoGraph({ report, chart }: { report: Report; chart: Chart }) {
  const W = 520
  const H = 180
  const pts = report.tempoCurve
  if (pts.length < 2) return <p className="text-muted-foreground">Not enough notes to draw a tempo line.</p>
  const tMax = Math.max(...pts.map((p) => p[0]), 1)
  const bpms = [...pts.map((p) => p[1]), chart.targetBpm, chart.realBpm]
  const lo = Math.min(...bpms) * 0.92
  const hi = Math.max(...bpms) * 1.05
  const x = (t: number) => 36 + (t / tMax) * (W - 46)
  const y = (b: number) => H - 20 - ((b - lo) / (hi - lo)) * (H - 30)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      <line x1={36} x2={W - 10} y1={y(chart.targetBpm)} y2={y(chart.targetBpm)} className="stroke-primary" strokeDasharray="4 4" />
      <text x={W - 12} y={y(chart.targetBpm) - 4} className="fill-primary" fontSize="11" textAnchor="end">
        practice {Math.round(chart.targetBpm)}
      </text>
      {chart.realBpm !== chart.targetBpm && (
        <>
          <line x1={36} x2={W - 10} y1={y(chart.realBpm)} y2={y(chart.realBpm)} style={{ stroke: 'var(--note-folded)' }} strokeDasharray="2 4" />
          <text x={W - 12} y={y(chart.realBpm) - 4} style={{ fill: 'var(--note-folded)' }} fontSize="11" textAnchor="end">
            real {chart.realBpm}
          </text>
        </>
      )}
      <path d={path} fill="none" style={{ stroke: 'var(--hand-right)' }} strokeWidth="2" />
      <text x={4} y={y(hi) + 10} fill="currentColor" opacity="0.5" fontSize="10">
        {Math.round(hi)}
      </text>
      <text x={4} y={H - 20} fill="currentColor" opacity="0.5" fontSize="10">
        {Math.round(lo)}
      </text>
    </svg>
  )
}

function Histogram({ errors }: { errors: number[] }) {
  const W = 520
  const H = 180
  const bins = Array.from({ length: 31 }, () => 0)
  for (const e of errors) bins[Math.max(0, Math.min(30, Math.round(e / 10) + 15))]++
  const max = Math.max(1, ...bins)
  const bw = (W - 20) / bins.length
  const early = errors.filter((e) => e < -15).length
  const late = errors.filter((e) => e > 15).length
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {bins.map((b, i) => (
          <rect key={i} x={10 + i * bw + 1} y={H - 24 - (b / max) * (H - 34)} width={bw - 2} height={(b / max) * (H - 34)} style={{ fill: i === 15 ? 'var(--primary)' : 'var(--hand-right)' }} opacity={0.85} />
        ))}
        <line x1={10 + 15.5 * bw} x2={10 + 15.5 * bw} y1={4} y2={H - 22} stroke="white" opacity={0.3} />
        <text x={10} y={H - 6} fill="currentColor" opacity="0.6" fontSize="11">
          150 ms early
        </text>
        <text x={W / 2} y={H - 6} fill="currentColor" opacity="0.6" fontSize="11" textAnchor="middle">
          on time
        </text>
        <text x={W - 10} y={H - 6} fill="currentColor" opacity="0.6" fontSize="11" textAnchor="end">
          150 ms late
        </text>
      </svg>
      <p className="text-[13px] text-muted-foreground">
        {early > late * 1.5 ? 'You tend to rush (play early).' : late > early * 1.5 ? 'You tend to drag (play late).' : 'No strong lean early or late.'}
      </p>
    </div>
  )
}

function Heatmap({ report, chart }: { report: Report; chart: Chart }) {
  // Colour-blind mode: a blue-to-vermilion scale (Okabe–Ito) instead of green-to-red. The score is printed in each cell too.
  const cb = useSettings((s) => s.handColors === 'colorblind')
  const scale = cb ? ['#4a9fd8', '#86c5ea', '#c9c3b8', '#e69f00', '#d55e00'] : ['#2f9e6b', '#5fae5a', '#b6a93c', '#d08a2e', '#c8424c']
  const color = (v: number) => scale[v >= 95 ? 0 : v >= 88 ? 1 : v >= 78 ? 2 : v >= 65 ? 3 : 4]
  return (
    <div className="flex flex-wrap gap-1.5">
      {chart.bars.map((b) => {
        const v = report.perMeasure.get(b.measure)
        return (
          <button
            key={b.measure}
            title={v === undefined ? `Measure ${b.label}: no scored notes` : `Measure ${b.label}: ${v.toFixed(1)}. Click to loop it.`}
            className="flex h-11 w-12 flex-col items-center justify-center rounded-md text-[11px] text-ink/90 transition hover:ring-2 hover:ring-ink/50"
            style={{ background: v === undefined ? 'rgb(var(--ink) / 0.08)' : color(v) }}
            onClick={() => {
              setPrefs({ startMeasure: b.measure, endMeasure: b.measure, loop: true, mode: 'flow' })
              setActiveStep(null)
              navigate('play')
            }}
          >
            <span className="opacity-80">{b.label}</span>
            <span className="font-semibold tabular-nums">{v === undefined ? '–' : Math.round(v)}</span>
          </button>
        )
      })}
    </div>
  )
}

function ProgressChart({ attempts, currentId }: { attempts: Attempt[]; currentId: string }) {
  const W = 520
  const H = 180
  if (attempts.length < 2) return <p className="text-muted-foreground">Play this section again to see your progress line.</p>
  const x = (i: number) => 30 + (i / (attempts.length - 1)) * (W - 50)
  const y = (v: number) => H - 22 - (v / 100) * (H - 34)
  const path = attempts.map((a, i) => `${i ? 'L' : 'M'}${x(i)},${y(a.summary!.closeness)}`).join('')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      <line x1={30} x2={W - 20} y1={y(95)} y2={y(95)} style={{ stroke: 'var(--success)' }} strokeDasharray="3 4" opacity={0.6} />
      <text x={W - 20} y={y(95) - 3} style={{ fill: 'var(--success)' }} fontSize="10" textAnchor="end">
        S
      </text>
      <path d={path} fill="none" style={{ stroke: 'var(--hand-right)' }} strokeWidth="2" />
      {attempts.map((a, i) => (
        <g key={a.id}>
          <circle cx={x(i)} cy={y(a.summary!.closeness)} r={a.id === currentId ? 5 : 3.5} style={{ fill: a.id === currentId ? 'var(--primary)' : 'var(--hand-right)' }} />
          <text x={x(i)} y={y(a.summary!.closeness) - 8} fill="currentColor" opacity="0.6" fontSize="9" textAnchor="middle">
            {a.practiceTempoPct}%
          </text>
        </g>
      ))}
    </svg>
  )
}

/** Magic UI-style number ticker for the headline score: counts up once, ~0.9 s, ease-out. */
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (motionReduced() ? value : 0))
  useEffect(() => {
    if (motionReduced()) {
      setShown(value)
      return
    }
    const t0 = performance.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / 900)
      setShown(value * (1 - (1 - p) ** 3))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span aria-hidden>{shown.toFixed(1)}</span>
}
