import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Pause, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buildChart, chartReference, lowestFor, zoneAt, type Chart, type ChartNote, type HandSel } from '@/game/chart'
import { noteName, stageLayout, type Stage } from '@/game/keyboard-layout'
import { readKeyboardStyle } from '@/game/keyboard-renderer'
import { liveInput } from '@/game/live-input'
import { GameSession, type GameMode } from '@/game/session'
import { drawStage } from '@/game/stage-renderer'
import { replay, type ReplayOptions } from '@/game/replay'
import { gradeAttempt } from '@/grading/score'
import type { Attempt } from '@/grading/types'
import type { Song } from '@/songs/types'
import { settingFor } from '@/songs/zones'
import type { Step } from '@/learning/engine'
import { errorSpots } from '@/learning/spots'
import { useDevice } from '@/store/device'
import { loadAttempts, saveAttempt, setPrefs, useGame, type GamePrefs } from '@/store/game'
import { onControl } from '@/midi/controls'
import type { MidiAction } from '@/store/settings'
import { continueStep, device, loadLearning, recordOutcome, setActiveStep, useLearning } from '@/store/learning'
import { RangeVotes } from '@/midi/range'
import { confirmRange, expectRanges, getAccompaniment, metronome, navigate, piano, shiftKeysTo } from '../runtime'
import { octaveMode } from '@/midi/octave'
import { useSettings } from '@/store/settings'
import { TEST_HOOKS } from '@/lib/test-hooks'
import { Overlay, PreRunCard, SetupPanel, StepResultOverlay } from './panels'

type Panel = 'setup' | 'running' | 'failed' | 'summary' | 'step-result'

/** Everything a run needs, from a Learning Path step or from the Free Practice settings. */
export type RunConfig = {
  mode: GameMode
  tempoPct: number
  range: { startMeasure: number; endMeasure: number; fromBeat?: number; toBeat?: number }
  hands: HandSel
  octave: Step['octave']
  countIn: boolean
}

export function configFor(step: Step | null, prefs: GamePrefs, song: Song): RunConfig {
  if (step)
    return { mode: step.mode, tempoPct: step.tempoPct, range: step.range, hands: step.hands, octave: step.octave, countIn: prefs.countIn && step.mode !== 'listen' }
  const n = song.measures.length
  const start = Math.min(prefs.startMeasure, n)
  return {
    mode: prefs.mode,
    tempoPct: prefs.tempoPct,
    range: { startMeasure: start, endMeasure: Math.max(start, Math.min(prefs.endMeasure, n)) },
    hands: prefs.hands,
    octave: { kind: 'zones' },
    countIn: prefs.countIn,
  }
}

/** The GX49's octave setting as last detected from its notes (null while unknown). */
export const deviceSetting = () => {
  const s = useDevice.getState()
  return s.lowestNote === null || s.calibrating ? null : settingFor(s.lowestNote, s.profile.defaultLowestNote)
}

export function chartFor(song: Song, cfg: RunConfig, hands = cfg.hands): Chart {
  const d = device()
  return buildChart(song, {
    tempoPct: cfg.tempoPct,
    startMeasure: cfg.range.startMeasure,
    endMeasure: cfg.range.endMeasure,
    fromBeat: cfg.range.fromBeat,
    toBeat: cfg.range.toBeat,
    hands,
    octave: cfg.octave.kind === 'fixed' ? { kind: 'fixed', lowest: lowestFor(cfg.octave.setting, d.base) } : { kind: 'zones', prefer: octaveMode() === 'software' ? undefined : (deviceSetting() ?? undefined) },
    base: d.base,
    count: d.count,
  })
}

const HAND_LISTEN: Record<HandSel, string> = { both: 'both hands', R: 'right hand alone', L: 'left hand alone' }

export function GameScreen({ songId }: { songId: string }) {
  const song = useLearning((s) => s.song)
  const approved = useLearning((s) => !!s.source?.review.approvedAt)
  const active = useLearning((s) => s.active)
  const lprefs = useLearning((s) => s.prefs)
  const [panel, setPanel] = useState<Panel>('setup')
  const [summary, setSummary] = useState<string>('')
  const [listening, setListening] = useState<HandSel | null>(null)
  const prefs = useGame((s) => s.prefs)
  const overlay = useDevice((s) => s.overlay)
  const lowestNote = useDevice((s) => s.lowestNote)
  const calibrating = useDevice((s) => s.calibrating)
  const base = useDevice((s) => s.profile.defaultLowestNote)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef<GameSession | null>(null)
  const listenQueue = useRef<HandSel[]>([])
  const devSetting = lowestNote === null || calibrating ? null : settingFor(lowestNote, base)
  const oneHand = !!active && active.hands !== 'both'
  const autoOctave = useSettings((s) => s.octaveMode === 'software')
  const viewRef = useRef({ labels: prefs.labels, visibleSec: prefs.visibleSec, overlay, devSetting, autoOctave, hideOther: false, cardOpen: true })
  viewRef.current = { labels: prefs.labels, visibleSec: prefs.visibleSec, overlay, devSetting, autoOctave, hideOther: oneHand && lprefs.hideOther, cardOpen: panel !== 'running' }

  useEffect(() => {
    loadLearning(songId)
    loadAttempts(songId)
    window.keyfall?.setFullScreen(true)
    return () => {
      window.keyfall?.setFullScreen(false)
      sessionRef.current?.dispose()
      sessionRef.current = null
      expectRanges([])
      shiftKeysTo(null)
    }
  }, [songId])

  const cfg = useMemo(() => (song ? configFor(active, prefs, song) : null), [song, active, prefs])
  const cfgKey = JSON.stringify(cfg)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const preview = useMemo(() => (song && cfg ? chartFor(song, cfg) : null), [song, cfgKey, devSetting])
  // Behind the setup panel: the keyboard and the first tiles waiting at the strike line.
  const previewRef = useRef<GameSession | null>(null)
  useEffect(() => {
    previewRef.current =
      preview && cfg ? new GameSession({ chart: preview, mode: cfg.mode, countIn: cfg.countIn, inputOffsetMs: 0, audioOffsetMs: 0, piano, metronome, onFinish: () => {} }) : null
  }, [preview]) // eslint-disable-line react-hooks/exhaustive-deps

  // Where the GX49's range is, read from each press against the notes that were due (see
  // RangeVotes). rangeSeenAt marks when the evidence last settled, so the "wrong octave" banner
  // waits for real evidence after a change line.
  const votesRef = useRef(new RangeVotes())
  const rangeSeenAt = useRef(-Infinity)
  const onPress = useCallback((midi: number, due: ChartNote[]) => {
    if (octaveMode() === 'software') return // the keys are wherever Keyfall put them
    const lowest = votesRef.current.push(midi, due)
    if (lowest === null) return
    const d = useDevice.getState()
    if (Math.abs(settingFor(lowest, d.profile.defaultLowestNote)) > 3) return
    rangeSeenAt.current = sessionRef.current?.now() ?? -Infinity
    if (d.lowestNote !== lowest || d.calibrating) confirmRange(lowest)
  }, [])
  const onHit = useCallback((n: ChartNote, due: ChartNote[]) => onPress(n.midi, due), [onPress])
  const onWrong = onPress

  const startRunRef = useRef<(m?: GameMode, hands?: HandSel) => void>(() => {})

  const onFinish = useCallback(async (s: GameSession, attempt: Attempt | null) => {
    const chart = s.chart
    const step = useLearning.getState().active
    if (s.mode === 'listen') {
      if (step?.kind === 'listen') {
        const next = listenQueue.current.shift()
        if (next) {
          startRunRef.current('listen', next)
          return
        }
        setListening(null)
        await recordOutcome(step, { type: 'listen' })
        setPanel('step-result')
        return
      }
      setListening(null)
      setPanel('setup')
      return
    }
    if (s.mode === 'wait') {
      if (step && step.mode === 'wait') {
        const w = s.waitResult()
        await recordOutcome(step, { type: 'wait', clean: w.clean, wrong: w.wrong })
        setPanel('step-result')
        return
      }
      setSummary(`Pitch accuracy ${s.pitchAccuracy().toFixed(1)}% (Wait mode grades pitch only; no timing).`)
      setPanel('summary')
      return
    }
    if (!attempt) return
    const report = gradeAttempt({
      reference: chartReference(chart),
      events: attempt.events,
      pedal: attempt.pedal,
      targetBpm: chart.targetBpm,
      realBpm: chart.realBpm,
    })
    attempt.summary = { closeness: report.closeness, grade: report.grade, completed: s.phase !== 'failed' }
    await saveAttempt(attempt)
    useGame.setState({ result: { attempt, report, chart } })
    if (step && (step.mode === 'flow' || step.mode === 'blind')) {
      const result = await recordOutcome(step, {
        type: 'graded',
        closeness: report.closeness,
        notes: report.sub.notes,
        tempoPct: chart.tempoPct,
        errorSpots: errorSpots(report, chart),
        attemptId: attempt.id,
      })
      if (result?.repeat && step.autoRepeat) {
        // Drill loops run again straight away, with the count shown briefly.
        toast(`${result.headline} · Closeness ${report.closeness.toFixed(1)}`, { id: 'drill-loop' })
        setActiveStep(continueStep())
        setTimeout(() => startRunRef.current(), 0)
        return
      }
      navigate('report')
      return
    }
    if (s.phase === 'failed') {
      setPanel('failed')
      return
    }
    const p = useGame.getState().prefs
    if (p.loop) {
      toast(`Closeness ${report.closeness.toFixed(1)} · ${report.grade}`, { id: 'loop-result' })
      startRunRef.current(p.mode)
      return
    }
    navigate('report')
  }, [])

  const startRun = useCallback(
    (modeOverride?: GameMode, handsOverride?: HandSel) => {
      const current = useLearning.getState().song
      if (!current) return
      const step = useLearning.getState().active
      const c = configFor(step, useGame.getState().prefs, current)
      const mode = modeOverride ?? c.mode
      // The Listen stage plays both hands, then each hand alone.
      let hands = handsOverride ?? c.hands
      if (mode === 'listen' && step?.kind === 'listen' && !handsOverride) {
        listenQueue.current = [...(step.listenHands ?? ['both'])]
        hands = listenQueue.current.shift() ?? 'both'
      }
      const chart = chartFor(current, c, hands)
      if (!chart.chords.length && mode !== 'listen') {
        toast.error('No notes here fit on the keyboard.')
        return
      }
      const lp = useLearning.getState().prefs
      sessionRef.current?.dispose()
      votesRef.current.reset()
      rangeSeenAt.current = -Infinity
      const session = new GameSession({
        chart,
        mode,
        countIn: c.countIn && mode !== 'listen',
        inputOffsetMs: useDevice.getState().inputOffsetMs ?? 0,
        audioOffsetMs: useDevice.getState().audioOffsetMs,
        piano,
        metronome,
        onFinish,
        onHit,
        onWrong,
        accompany: step?.accompaniment && lp.accompaniment && chart.hands !== 'both' && mode !== 'listen' ? getAccompaniment() : null,
        step: step ? { kind: step.kind, partId: step.partId, stage: step.stage } : undefined,
      })
      sessionRef.current = session
      session.begin()
      setListening(mode === 'listen' ? hands : null)
      setPanel('running')
    },
    [onFinish, onHit, onWrong],
  )
  startRunRef.current = startRun

  const goNext = useCallback(() => {
    const next = continueStep()
    setActiveStep(next)
    if (!next) {
      navigate('learn')
      return
    }
    setPanel('setup')
  }, [])

  // Render loop: reads the session and live input each frame; no React state per frame.
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const style = readKeyboardStyle(canvas)
    let size = { w: 0, h: 0 }
    let stage: Stage | null = null
    let stageKey = ''
    let expectKey = ''
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1
      const r = canvas.getBoundingClientRect()
      canvas.width = Math.round(r.width * dpr)
      canvas.height = Math.round(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = { w: r.width, h: r.height }
    })
    ro.observe(canvas)
    let raf = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const s = sessionRef.current ?? previewRef.current
      const v = viewRef.current
      if (!size.w || !s) return
      s.update()
      // The keyboard shows the range zone in effect now; it moves at each octave change.
      const now = s.now()
      const zone = zoneAt(s.chart, now)
      const count = useDevice.getState().profile.keyCount
      const key = `${size.w}x${size.h}:${zone.lowest}:${count}`
      if (key !== stageKey) {
        stage = stageLayout(size.w, size.h, zone.lowest, count)
        stageKey = key
      }
      // Software octave mode: the keys follow the zone. (Held keys keep the offset they began with.)
      if (useSettings.getState().octaveMode === 'software') shiftKeysTo(zone.lowest)
      // Manual mode: tell the range tracker which ranges to accept without asking for the lowest key again.
      else if (s === sessionRef.current && s.phase !== 'finished') {
        const next = s.chart.zones.find((z) => z.start > now && z.start - now < 8000)
        const want = [zone.lowest, ...(next ? [next.lowest] : [])]
        const k = want.join(',')
        if (k !== expectKey) {
          expectRanges(want)
          expectKey = k
        }
      }
      if (!stage) return
      drawStage(ctx, stage, {
        session: s,
        pxPerMs: stage.strikeY / (v.visibleSec * 1000),
        labels: v.labels,
        deviceSetting: v.devSetting,
        autoOctave: v.autoOctave,
        hideOther: v.hideOther,
        cardOpen: v.cardOpen,
        rangeSeenAt: rangeSeenAt.current,
        pressed: liveInput.down,
        pedalDown: liveInput.pedal,
        outlines: v.overlay,
        style,
      })
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  // App controls (spec §5.4), from the computer keyboard or from MIDI-learned buttons.
  // Esc pauses and opens the panel; Space starts, counts in, pauses and resumes.
  const control = useCallback(
    (a: MidiAction) => {
      const s = sessionRef.current
      const step = useLearning.getState().active
      const p = useGame.getState().prefs
      const stepOwns = (what: string) => {
        toast(`${what} is set by the Learning Path step.`, { id: 'control' })
      }
      switch (a) {
        case 'playPause':
          if (panel === 'running' && s) {
            if (s.phase === 'ready') s.startKey()
            else if (s.phase === 'playing' || s.phase === 'countin') {
              s.pause()
              if (s.mode === 'listen') listenQueue.current = []
              else setPanel('setup')
            }
          } else if (panel === 'setup') {
            const resumable = s?.phase === 'ready' && s.mode !== 'listen' && s.judge.counts.perfect + s.judge.counts.great + s.judge.counts.good + s.judge.counts.miss > 0
            if (resumable) setPanel('running')
            else startRunRef.current()
          }
          return
        case 'restart':
          startRunRef.current()
          return
        case 'toggleLoop':
          if (step) return stepOwns('Looping')
          setPrefs({ loop: !p.loop })
          toast(p.loop ? 'Loop off' : 'Loop on', { id: 'control' })
          return
        case 'slower':
        case 'faster': {
          if (step) return stepOwns('Tempo')
          const tempoPct = Math.max(40, Math.min(120, p.tempoPct + (a === 'faster' ? 5 : -5)))
          setPrefs({ tempoPct })
          toast(`Tempo ${tempoPct}%${panel === 'running' ? ' from the next run' : ''}`, { id: 'control' })
          return
        }
        case 'toggleWait': {
          if (step) return stepOwns('The mode')
          const mode = p.mode === 'wait' ? 'flow' : 'wait'
          setPrefs({ mode })
          toast(mode === 'wait' ? 'Wait mode on' : 'Wait mode off (Flow)', { id: 'control' })
          if (panel === 'running') startRunRef.current(mode)
        }
      }
    },
    [panel],
  )

  useEffect(() => onControl(control), [control])

  // Hot-plug: losing the keyboard mid-run pauses at the next tile (nothing is judged while it's
  // gone); plugging it back in and playing that tile carries on from there.
  useEffect(
    () =>
      useDevice.subscribe((d, prev) => {
        const s = sessionRef.current
        if (prev.midiStatus === 'connected' && d.midiStatus !== 'connected' && s && s.mode !== 'listen') s.pause()
        else if (prev.midiStatus !== 'connected' && d.midiStatus === 'connected' && s?.phase === 'ready' && panel === 'running')
          toast('Keyboard back: play the next tile to carry on.', { id: 'midi-resume' })
      }),
    [panel],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('input, textarea, [role="slider"], [role="combobox"]')) return
      const s = sessionRef.current
      if (e.key === 'Escape') {
        if (panel === 'running' && s) {
          s.pause()
          if (s.mode === 'listen') {
            listenQueue.current = []
            return
          }
          setPanel('setup')
        } else if (panel === 'setup' && s?.phase === 'ready') {
          setPanel('running')
        } else {
          navigate('learn')
        }
        return
      }
      const map: Record<string, MidiAction> = { ' ': 'playPause', Enter: 'playPause', r: 'restart', l: 'toggleLoop', ArrowLeft: 'slower', ArrowRight: 'faster', w: 'toggleWait' }
      const a = map[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!a) return
      // Space/Enter on the setup and result panels belong to those panels.
      if (a === 'playPause' && panel !== 'running') return
      // Enter on a focused button clicks it; don't also act.
      if (e.key === 'Enter' && target?.closest('button')) return
      e.preventDefault()
      control(a)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panel, control])

  const panelRef = useRef(panel)
  panelRef.current = panel

  // Dev handle for acceptance tests over the DevTools protocol.
  useEffect(() => {
    if (!TEST_HOOKS) return
    const w = window as unknown as { __keyfall?: Record<string, unknown> }
    w.__keyfall = {
      ...w.__keyfall,
      game: {
        start: (mode?: GameMode) => startRun(mode),
        replay: (o?: ReplayOptions) => (sessionRef.current ? replay(sessionRef.current, o) : Promise.resolve()),
        phase: () => sessionRef.current?.phase,
        /** What a perfect player would play now, for scripts/replay.ts (raw keys = midi − shift). */
        chartData: () => {
          const s = sessionRef.current ?? previewRef.current
          if (!s) return null
          const d = useDevice.getState()
          const soft = octaveMode() === 'software' && d.lowestNote !== null
          return {
            mode: s.mode,
            phase: s.phase,
            countIn: s.o.countIn,
            octaveMode: octaveMode(),
            keyboardLowest: d.lowestNote,
            zones: s.chart.zones.map((z) => ({ start: z.start, lowest: z.lowest, setting: z.setting })),
            notes: s.chart.notes
              .filter((n) => n.judged)
              .map((n) => ({ midi: n.midi, start: n.start, end: n.end, chord: n.chord, hand: n.hand, shift: soft ? zoneAt(s.chart, n.start).lowest - d.lowestNote! : 0 })),
          }
        },
        counts: () => sessionRef.current?.judge.counts,
        summary: () => summary,
        panel: () => panelRef.current,
        next: () => goNext(),
        zones: () => (sessionRef.current ?? previewRef.current)?.chart.zones,
        chart: () => {
          const c = (sessionRef.current ?? previewRef.current)?.chart
          return (
            c && {
              hands: c.hands,
              judged: c.notes.filter((n) => n.judged).length,
              other: c.notes.filter((n) => !n.active).length,
              outOfRange: c.outOfRange,
              tempo: c.tempoPct,
              section: c.section,
            }
          )
        },
        result: () => {
          const r = useGame.getState().result
          return (
            r && {
              closeness: r.report.closeness,
              grade: r.report.grade,
              sub: r.report.sub,
              detail: r.report.detail,
              verdict: r.report.tempoVerdict,
              explanations: r.report.explanations,
              mode: r.attempt.mode,
              completed: r.attempt.summary?.completed,
              counts: { matched: r.report.alignment.matches.length, wrong: r.report.alignment.wrong.length, missed: r.report.alignment.missed.length, extra: r.report.alignment.extra.length },
              input: { reference: chartReference(r.chart), events: r.attempt.events, pedal: r.attempt.pedal, targetBpm: r.chart.targetBpm, realBpm: r.chart.realBpm },
            }
          )
        },
        /** Song time on the session clock (ms), to check that Wait mode holds time. */
        now: () => sessionRef.current?.now(),
      },
    }
  }, [startRun, goNext, summary])

  const s = sessionRef.current
  const counts = s?.judge.counts
  const paused = panel === 'setup' && s?.phase === 'ready' && s.mode !== 'listen' && !!counts && counts.perfect + counts.great + counts.good + counts.miss > 0

  return (
    <div className="relative flex h-full flex-col bg-highway">
      <TopBar sessionRef={sessionRef} song={song} running={panel === 'running'} step={active} listening={listening} />
      <canvas ref={canvasRef} className="min-h-0 w-full flex-1" />
      {panel === 'setup' && song && preview && cfg && active && (
        <PreRunCard
          step={active}
          chart={preview}
          paused={paused}
          deviceSetting={devSetting}
          onStart={() => startRun()}
          onResume={() => setPanel('running')}
          onListen={() => startRun('listen')}
        />
      )}
      {panel === 'setup' && song && preview && cfg && !active && (
        <SetupPanel
          song={song}
          approved={approved}
          chart={preview}
          start={cfg.range.startMeasure}
          end={cfg.range.endMeasure}
          paused={paused}
          deviceSetting={devSetting}
          onStart={() => startRun()}
          onResume={() => setPanel('running')}
          onListen={() => startRun('listen')}
        />
      )}
      {panel === 'step-result' && active && <StepResultOverlay onAgain={() => startRun()} onNext={goNext} />}
      {panel === 'failed' && (
        <Overlay title="Run over" body={classicFailText(sessionRef.current)}>
          <Button onClick={() => startRun('classic')}>
            <RotateCcw /> Try again
          </Button>
          <Button variant="secondary" onClick={() => navigate('report')}>
            See report
          </Button>
          <Button variant="ghost" onClick={() => setPanel('setup')}>
            Settings
          </Button>
        </Overlay>
      )}
      {panel === 'summary' && (
        <Overlay title="Section complete" body={summary}>
          <Button onClick={() => startRun('wait')}>
            <RotateCcw /> Again
          </Button>
          <Button variant="ghost" onClick={() => setPanel('setup')}>
            Settings
          </Button>
        </Overlay>
      )}
      {!song && <div className="absolute inset-0 grid place-items-center text-muted-foreground">Loading song…</div>}
    </div>
  )
}

function classicFailText(s: GameSession | null) {
  const f = s?.effects.failure
  if (!f) return ''
  const n = s!.chart.notes.find((x) => x.midi === f.midi && Math.abs(x.start - f.t) < 400)
  return f.kind === 'wrong' ? `Wrong key: ${noteName(f.midi)}${n ? ` near ${n.label.toLowerCase()}` : ''}.` : `Missed ${noteName(f.midi)}${n ? `, ${n.label.toLowerCase()}` : ''}.`
}

function TopBar({
  sessionRef,
  song,
  running,
  step,
  listening,
}: {
  sessionRef: React.RefObject<GameSession | null>
  song: Song | null
  running: boolean
  step: Step | null
  listening: HandSel | null
}) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 125)
    return () => clearInterval(id)
  }, [])
  const connected = useDevice((s) => s.midiStatus === 'connected')
  const calibrating = useDevice((s) => s.calibrating)
  const daily = useLearning((s) => s.session)
  const s = sessionRef.current
  const now = s?.now() ?? 0
  const bar = s ? ([...s.chart.bars].reverse().find((b) => b.t <= now + 1) ?? s.chart.bars[0]) : null
  const closeness = s && s.mode !== 'listen' ? s.judge.liveCloseness : null
  const elapsed = daily ? Math.max(0, (Date.now() - new Date(daily.startedAt).getTime()) / 1000) : 0
  const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
  return (
    <header className="drag-region flex h-11 shrink-0 items-center gap-6 border-b border-ink/5 bg-chrome pl-24 pr-4 text-[13px] text-muted-foreground">
      <span className="font-display text-[14px] font-semibold text-foreground">{step ? step.title : (song?.title ?? 'Keyfall')}</span>
      {s && (
        <>
          <span>
            Measure <span className="tabular-nums text-foreground">{bar?.label ?? '–'}</span>
          </span>
          <span>
            <span className="tabular-nums text-foreground">{Math.round(s.chart.targetBpm)}</span> BPM · {s.chart.tempoPct}%
          </span>
          {closeness !== null && (
            <span>
              Closeness <span className="tabular-nums text-foreground">{closeness.toFixed(1)}</span>
            </span>
          )}
          {closeness !== null && (
            <span>
              Combo <span className="tabular-nums text-primary">{s.judge.combo}</span>
            </span>
          )}
          <span className={listening ? '' : 'capitalize'}>{listening ? `Listening: ${HAND_LISTEN[listening]}` : s.mode}</span>
        </>
      )}
      <span className="ml-auto flex items-center gap-4">
        {daily && (
          <span title="Session time" className="tabular-nums">
            Session <span className={elapsed > daily.minutes * 60 ? 'text-primary' : 'text-foreground'}>{clock(elapsed)}</span> / {daily.minutes}:00
          </span>
        )}
        <span className="flex items-center gap-2" role="status">
          <span className={`size-2 rounded-full ${!connected ? 'bg-muted-foreground/50' : calibrating ? 'bg-primary' : 'bg-success'}`} />
          {!connected ? 'No keyboard' : calibrating ? 'Press your lowest key' : 'GX49'}
        </span>
      </span>
      {running && (
        <span className="no-drag text-muted-foreground/70">
          <Pause className="mr-1 inline size-3.5" /> Esc
        </span>
      )}
    </header>
  )
}
