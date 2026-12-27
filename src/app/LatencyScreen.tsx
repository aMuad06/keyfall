import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, RotateCcw, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { audioContext, contextTimeToPerf, resumeAudio } from '@/audio/context'
import { inputBus } from '@/midi/bus'
import { analyzeTaps, MIN_VALID_TAPS, type TapAnalysis } from '@/midi/tap-calibration'
import { useDevice } from '@/store/device'
import { metronome, navigate, setInputOffset, setMetronomeVolume } from './runtime'

const BPM = 100
const INTERVAL = 60 / BPM // seconds
const COUNT_IN = 4
const TAP_BEATS = 16
const LEAD_IN = 0.8 // seconds before the first click

type Phase = { kind: 'intro' } | { kind: 'running'; beat: number; taps: number } | { kind: 'result'; analysis: TapAnalysis }

export function LatencyScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' })
  const run = useRef<{ cancel: () => void } | null>(null)
  const starting = useRef(false)

  const start = useCallback(async () => {
    if (starting.current) return
    starting.current = true
    run.current?.cancel()
    await resumeAudio()
    starting.current = false
    const ctx = audioContext()
    const t0 = ctx.currentTime + LEAD_IN
    const beats = Array.from({ length: COUNT_IN + TAP_BEATS }, (_, i) => t0 + i * INTERVAL)
    beats.forEach((t, i) => metronome.click(t, i % 4 === 0))

    const taps: number[] = []
    let lastBeat = -1
    let raf = 0
    setPhase({ kind: 'running', beat: -1, taps: 0 })

    const unsubscribe = inputBus.subscribe((e) => {
      if (e.type !== 'noteon') return
      taps.push(e.time)
      setPhase((p) => (p.kind === 'running' ? { ...p, taps: p.taps + 1 } : p))
    })

    const finish = () => {
      // Beat times as heard: when each click left the speakers, plus the manual output offset.
      const { audioOffsetMs } = useDevice.getState()
      const heard = beats.slice(COUNT_IN).map((t) => contextTimeToPerf(t) + audioOffsetMs)
      const halfBeatMs = INTERVAL * 500
      const countInDone = heard[0] - halfBeatMs // ignore taps during the count-in
      setPhase({ kind: 'result', analysis: analyzeTaps(heard, taps.filter((t) => t > countInDone), INTERVAL * 1000) })
      cleanup()
    }

    const tick = () => {
      const now = ctx.currentTime
      const beat = Math.floor((now - t0) / INTERVAL)
      if (beat !== lastBeat) {
        lastBeat = beat
        setPhase((p) => (p.kind === 'running' ? { ...p, beat } : p))
      }
      if (now > beats[beats.length - 1] + INTERVAL * 0.6) return finish()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    const cleanup = () => {
      cancelAnimationFrame(raf)
      unsubscribe()
      run.current = null
    }
    run.current = {
      cancel: () => {
        metronome.stop()
        cleanup()
      },
    }
  }, [])

  useEffect(() => () => run.current?.cancel(), [])

  // Hands stay on the keyboard: any key starts from the intro screen.
  useEffect(() => {
    if (phase.kind !== 'intro') return
    return inputBus.subscribe((e) => {
      if (e.type === 'noteon') start()
    })
  }, [phase.kind, start])

  // Computer keys: Space/Enter start or save, R retries, Escape goes back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        run.current?.cancel()
        navigate('connect')
      } else if (phase.kind === 'intro' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        start()
      } else if (phase.kind === 'result' && e.key.toLowerCase() === 'r') {
        start()
      } else if (phase.kind === 'result' && (e.key === 'Enter' || e.key === ' ') && phase.analysis.ok) {
        e.preventDefault()
        setInputOffset(Math.round(phase.analysis.medianMs))
        navigate('connect')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, start])

  return (
    <div className="m-auto w-full max-w-2xl">
      <Button variant="ghost" className="mb-4 -ml-3 text-muted-foreground" onClick={() => navigate('connect')}>
        <ArrowLeft /> Back
      </Button>
      <Card>
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
            <Timer className="size-5" />
          </div>
          <CardTitle className="text-xl">Timing calibration</CardTitle>
          <CardDescription className="text-[15px] leading-relaxed">
            Tap any piano key in time with the click. Keyfall measures how far your key presses land from the beat
            and corrects for it when judging.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {phase.kind === 'intro' && <Intro onStart={start} />}
          {phase.kind === 'running' && <Running beat={phase.beat} taps={phase.taps} />}
          {phase.kind === 'result' && <Result analysis={phase.analysis} onRetry={start} />}
        </CardContent>
      </Card>
    </div>
  )
}

function Intro({ onStart }: { onStart: () => void }) {
  const metronomeDb = useDevice((s) => s.metronomeDb)
  return (
    <div className="flex flex-col gap-6">
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-muted-foreground">
        <li>You'll hear four count-in clicks. Don't tap yet.</li>
        <li>Then tap one key on every click, {TAP_BEATS} times. Play naturally, as you would in a song.</li>
        <li>Use the speakers or headphones you'll practise with. Changing them changes the result.</li>
      </ol>
      <div className="flex flex-col gap-2">
        <label htmlFor="metro" className="flex justify-between text-[15px]">
          <span>Click volume</span>
          <span className="tabular text-muted-foreground">{metronomeDb <= -40 ? 'muted' : `${metronomeDb} dB`}</span>
        </label>
        <Slider
          id="metro"
          min={-40}
          max={6}
          step={1}
          value={[metronomeDb]}
          onValueChange={([v]) => setMetronomeVolume(v)}
          onValueCommit={([v]) => setMetronomeVolume(v, true)}
          aria-label="Metronome volume"
        />
      </div>
      <div className="flex items-center gap-4">
        <Button size="lg" onClick={onStart}>
          Start
        </Button>
        <span className="text-[15px] text-muted-foreground">or press any piano key</span>
      </div>
    </div>
  )
}

function Running({ beat, taps }: { beat: number; taps: number }) {
  const counting = beat < COUNT_IN
  const tapBeat = beat - COUNT_IN // 0-based within the tap phase
  return (
    <div className="flex flex-col items-center gap-8 py-6" aria-live="polite">
      <p className="font-display text-6xl font-semibold tracking-tight tabular">
        {beat < 0 ? 'Ready' : counting ? COUNT_IN - beat : 'Tap'}
      </p>
      <div className="flex gap-2" aria-label={`Beat ${Math.max(0, tapBeat + 1)} of ${TAP_BEATS}`}>
        {Array.from({ length: TAP_BEATS }, (_, i) => (
          <span
            key={i}
            className={`size-3 rounded-full transition-colors duration-150 ${
              i <= tapBeat ? 'bg-primary' : 'bg-muted-foreground/25'
            } ${i % 4 === 0 ? 'ring-1 ring-foreground/30' : ''}`}
          />
        ))}
      </div>
      <p className="tabular text-[15px] text-muted-foreground">{counting ? 'Listen…' : `${taps} taps`}</p>
    </div>
  )
}

function Result({ analysis, onRetry }: { analysis: TapAnalysis; onRetry: () => void }) {
  const { medianMs, spreadMs, valid, ok, offsets } = analysis
  const steadiness = spreadMs < 10 ? 'very steady' : spreadMs < 20 ? 'steady' : 'loose; another try may help'
  const RANGE = 150
  const x = (ms: number) => `${50 + (Math.max(-RANGE, Math.min(RANGE, ms)) / RANGE) * 50}%`

  if (!ok) {
    return (
      <div className="flex flex-col gap-5">
        <p className="text-lg font-semibold">Not enough taps landed on the beat</p>
        <p className="text-[15px] text-muted-foreground">
          {valid} of {TAP_BEATS} beats got a tap close to the click; at least {MIN_VALID_TAPS} are needed. Wait for the
          four count-in clicks, then tap once per click.
        </p>
        <div>
          <Button onClick={onRetry}>
            <RotateCcw /> Try again
          </Button>
        </div>
      </div>
    )
  }

  const sign = medianMs > 0 ? '+' : ''
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end gap-4">
        <span className="font-display text-6xl font-semibold tracking-tight tabular">
          {sign}
          {Math.round(medianMs)}
          <span className="ml-1 text-2xl text-muted-foreground">ms</span>
        </span>
      </div>
      <p className="text-[15px] leading-relaxed text-muted-foreground">
        {Math.abs(medianMs) < 3
          ? 'Your key presses land right on the beat.'
          : `Your key presses arrive ${Math.abs(Math.round(medianMs))} ms ${medianMs > 0 ? 'after' : 'before'} the click.`}{' '}
        Spread ±{Math.round(spreadMs)} ms ({steadiness}). {valid} of {TAP_BEATS} beats counted.
      </p>

      <figure aria-label="Tap offsets">
        <div className="relative h-12 rounded-md bg-muted">
          <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/25" />
          <span className="absolute inset-y-1 w-0.5 rounded bg-primary" style={{ left: x(medianMs) }} />
          {offsets.map((o, i) =>
            o === null ? null : (
              <span
                key={i}
                className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-hand-right/80"
                style={{ left: x(o) }}
              />
            ),
          )}
        </div>
        <figcaption className="mt-1.5 flex justify-between text-[13px] text-muted-foreground tabular">
          <span>{RANGE} ms early</span>
          <span>on the beat</span>
          <span>{RANGE} ms late</span>
        </figcaption>
      </figure>

      <div className="flex gap-3">
        <Button
          onClick={() => {
            setInputOffset(Math.round(medianMs))
            navigate('connect')
          }}
        >
          Save
        </Button>
        <Button variant="outline" onClick={onRetry}>
          <RotateCcw /> Try again
        </Button>
        <span className="self-center text-[13px] text-muted-foreground">Enter saves · R retries</span>
      </div>
    </div>
  )
}
