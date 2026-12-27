import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { ArrowLeft, Headphones, Pause, Play, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { buildChart, chartReference, measureLabel, type Chart } from '@/game/chart'
import { noteName, stageLayout, type Stage } from '@/game/keyboard-layout'
import { readKeyboardStyle } from '@/game/keyboard-renderer'
import { liveInput } from '@/game/live-input'
import { GameSession, type GameMode } from '@/game/session'
import { drawStage } from '@/game/stage-renderer'
import { replay, type ReplayOptions } from '@/game/replay'
import { gradeAttempt } from '@/grading/score'
import type { Attempt } from '@/grading/types'
import { buildSong, loadSongSource } from '@/songs/load'
import type { Song } from '@/songs/types'
import { displayRange, useDevice } from '@/store/device'
import { loadAttempts, saveAttempt, setPrefs, useGame } from '@/store/game'
import { metronome, navigate, piano } from '../runtime'

const MODES: { id: GameMode; label: string; hint: string }[] = [
  { id: 'flow', label: 'Flow', hint: 'Mistakes never stop the song. Everything is graded.' },
  { id: 'classic', label: 'Classic', hint: 'Piano Tiles rules: the first wrong key or missed tile ends the run.' },
  { id: 'wait', label: 'Wait (Learn)', hint: 'Tiles stop at the line until you play the right keys. Graded on pitch only.' },
  { id: 'blind', label: 'Blind', hint: 'Tiles hidden: only the keyboard and the line. Graded normally.' },
]

type Panel = 'setup' | 'running' | 'failed' | 'summary'

export function GameScreen({ songId }: { songId: string }) {
  const [song, setSong] = useState<Song | null>(null)
  const [approved, setApproved] = useState(false)
  const [panel, setPanel] = useState<Panel>('setup')
  const [summary, setSummary] = useState<string>('')
  const prefs = useGame((s) => s.prefs)
  const { lowest, count } = useDevice(useShallow(displayRange))
  const defaultLowest = useDevice((s) => s.profile.defaultLowestNote)
  const overlay = useDevice((s) => s.overlay)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef<GameSession | null>(null)
  const viewRef = useRef({ labels: prefs.labels, visibleSec: prefs.visibleSec, lowest, count, overlay, defaultLowest })
  viewRef.current = { labels: prefs.labels, visibleSec: prefs.visibleSec, lowest, count, overlay, defaultLowest }

  useEffect(() => {
    loadSongSource(songId).then((src) => {
      setSong(buildSong(src).song)
      setApproved(!!src.review.approvedAt)
    })
    loadAttempts(songId)
    window.keyfall?.setFullScreen(true)
    return () => {
      window.keyfall?.setFullScreen(false)
      sessionRef.current?.dispose()
      sessionRef.current = null
    }
  }, [songId])

  // Section bounds follow the song once loaded.
  const measureCount = song?.measures.length ?? 1
  const start = Math.min(prefs.startMeasure, measureCount)
  const end = Math.max(start, Math.min(prefs.endMeasure, measureCount))

  const preview = useMemo(
    () => (song ? buildChart(song, { tempoPct: prefs.tempoPct, startMeasure: start, endMeasure: end, lowest, count }) : null),
    [song, prefs.tempoPct, start, end, lowest, count],
  )
  // Behind the setup panel: the keyboard and the first tiles waiting at the strike line.
  const previewRef = useRef<GameSession | null>(null)
  useEffect(() => {
    previewRef.current = preview
      ? new GameSession({ chart: preview, mode: prefs.mode, countIn: prefs.countIn, inputOffsetMs: 0, audioOffsetMs: 0, piano, metronome, onFinish: () => {} })
      : null
  }, [preview, prefs.mode, prefs.countIn])
  const bestRange = useMemo(() => (song ? bestLowest(song, start, end, count) : null), [song, start, end, count])

  const onFinish = useCallback(
    async (s: GameSession, attempt: Attempt | null) => {
      const chart = s.chart
      if (s.mode === 'listen') {
        setPanel('setup')
        return
      }
      if (s.mode === 'wait') {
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
    },
    [],
  )

  const startRunRef = useRef<(m: GameMode) => void>(() => {})
  const startRun = useCallback(
    (mode: GameMode) => {
      if (!song) return
      const p = useGame.getState().prefs
      const { lowest, count } = displayRange(useDevice.getState())
      const s0 = Math.min(p.startMeasure, song.measures.length)
      const chart: Chart = buildChart(song, {
        tempoPct: p.tempoPct,
        startMeasure: s0,
        endMeasure: Math.max(s0, Math.min(p.endMeasure, song.measures.length)),
        lowest,
        count,
      })
      if (!chart.chords.length && mode !== 'listen') {
        toast.error('No notes in this section fit on the keyboard at its current range.')
        return
      }
      sessionRef.current?.dispose()
      const session = new GameSession({
        chart,
        mode,
        countIn: p.countIn,
        inputOffsetMs: useDevice.getState().inputOffsetMs ?? 0,
        audioOffsetMs: useDevice.getState().audioOffsetMs,
        piano,
        metronome,
        onFinish,
      })
      sessionRef.current = session
      session.begin()
      setPanel('running')
    },
    [song, onFinish],
  )
  startRunRef.current = startRun

  // Render loop: reads the session and live input each frame; no React state per frame.
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const style = readKeyboardStyle(canvas)
    let size = { w: 0, h: 0 }
    let stage: Stage | null = null
    let stageKey = ''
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
      if (!size.w) return
      const key = `${size.w}x${size.h}:${v.lowest}:${v.count}`
      if (key !== stageKey) {
        stage = stageLayout(size.w, size.h, v.lowest, v.count)
        stageKey = key
      }
      if (!s || !stage) return
      s.update()
      drawStage(ctx, stage, {
        session: s,
        pxPerMs: stage.strikeY / (v.visibleSec * 1000),
        labels: v.labels,
        octaveShift: v.lowest - v.defaultLowest,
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

  // Keys: Esc pauses (and opens the panel), Space counts in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = sessionRef.current
      if (e.key === 'Escape') {
        if (panel === 'running' && s) {
          s.pause()
          if (s.mode === 'listen') return
          setPanel('setup')
        } else if (panel === 'setup' && s?.phase === 'ready') {
          setPanel('running')
        } else {
          navigate('connect')
        }
      } else if ((e.key === ' ' || e.key === 'Enter') && panel === 'running') {
        e.preventDefault()
        s?.startKey()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panel])

  // Dev handle for acceptance tests over the DevTools protocol.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __keyfall?: Record<string, unknown> }
    w.__keyfall = {
      ...(w.__keyfall ?? {}),
      game: {
        start: (mode: GameMode = 'flow') => startRun(mode),
        replay: (o?: ReplayOptions) => (sessionRef.current ? replay(sessionRef.current, o) : Promise.resolve()),
        phase: () => sessionRef.current?.phase,
        result: () => {
          const r = useGame.getState().result
          return r && { closeness: r.report.closeness, grade: r.report.grade, sub: r.report.sub, detail: r.report.detail, verdict: r.report.tempoVerdict, mode: r.attempt.mode }
        },
      },
    }
  }, [startRun])

  const paused = panel === 'setup' && sessionRef.current?.phase === 'ready' && sessionRef.current.mode !== 'listen' && sessionRef.current.judge.counts.perfect + sessionRef.current.judge.counts.great + sessionRef.current.judge.counts.good + sessionRef.current.judge.counts.miss > 0

  return (
    <div className="relative flex h-full flex-col bg-[#0b0d18]">
      <TopBar sessionRef={sessionRef} song={song} running={panel === 'running'} />
      <canvas ref={canvasRef} className="min-h-0 w-full flex-1" />
      {panel === 'setup' && song && preview && (
        <SetupPanel
          song={song}
          approved={approved}
          chart={preview}
          start={start}
          end={end}
          paused={paused}
          lowest={lowest}
          bestRange={bestRange}
          onStart={() => startRun(prefs.mode)}
          onResume={() => setPanel('running')}
          onListen={() => startRun('listen')}
        />
      )}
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

/** The C-aligned 49-key window that fits the most notes of a section. */
function bestLowest(song: Song, start: number, end: number, count: number) {
  const a = song.measures[start - 1].startBeat
  const last = song.measures[end - 1]
  const b = last.startBeat + last.durationBeats
  const notes = song.notes.filter((n) => n.startBeat >= a && n.startBeat < b)
  let best = { lowest: 36, fit: -1, total: notes.length }
  for (let lo = 12; lo <= 60; lo += 12) {
    const fit = notes.filter((n) => n.midi >= lo && n.midi < lo + count).length
    if (fit > best.fit) best = { lowest: lo, fit, total: notes.length }
  }
  return best
}

function TopBar({ sessionRef, song, running }: { sessionRef: React.RefObject<GameSession | null>; song: Song | null; running: boolean }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 125)
    return () => clearInterval(id)
  }, [])
  const connected = useDevice((s) => s.midiStatus === 'connected')
  const calibrating = useDevice((s) => s.calibrating)
  const s = sessionRef.current
  const now = s?.now() ?? 0
  const bar = s ? [...s.chart.bars].reverse().find((b) => b.t <= now + 1) ?? s.chart.bars[0] : null
  const closeness = s && s.mode !== 'listen' ? s.judge.liveCloseness : null
  return (
    <header className="drag-region flex h-11 shrink-0 items-center gap-6 border-b border-white/5 bg-[#0d0f1c] pl-24 pr-4 text-[13px] text-muted-foreground">
      <span className="font-display text-[14px] font-semibold text-foreground">{song?.title ?? 'Keyfall'}</span>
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
          <span className="capitalize">{s.mode}</span>
        </>
      )}
      <span className="ml-auto flex items-center gap-2" role="status">
        <span className={`size-2 rounded-full ${!connected ? 'bg-muted-foreground/50' : calibrating ? 'bg-primary' : 'bg-success'}`} />
        {!connected ? 'No keyboard' : calibrating ? 'Press your lowest key' : 'GX49'}
      </span>
      {running && (
        <span className="no-drag text-muted-foreground/70">
          <Pause className="mr-1 inline size-3.5" /> Esc
        </span>
      )}
    </header>
  )
}

function Overlay({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] grid place-items-center">
      <div className="w-[440px] rounded-xl border border-white/10 bg-[#121526]/95 p-6 shadow-2xl backdrop-blur">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="mt-2 text-[15px] text-muted-foreground">{body}</p>
        <div className="mt-5 flex gap-2">{children}</div>
      </div>
    </div>
  )
}

function SetupPanel(props: {
  song: Song
  approved: boolean
  chart: Chart
  start: number
  end: number
  paused: boolean
  lowest: number
  bestRange: { lowest: number; fit: number; total: number } | null
  onStart: () => void
  onResume: () => void
  onListen: () => void
}) {
  const { song, chart, start, end, paused, lowest, bestRange } = props
  const prefs = useGame((s) => s.prefs)
  const measures = song.measures.map((m) => ({ i: m.index, label: measureLabel(song, m.index) }))
  const mode = MODES.find((m) => m.id === prefs.mode)!
  const minutes = Math.floor(chart.endMs / 60000)
  const seconds = Math.round((chart.endMs % 60000) / 1000)
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] overflow-y-auto">
      <div className="mx-auto my-6 w-[min(720px,92%)] rounded-xl border border-white/10 bg-[#121526]/95 p-6 shadow-2xl backdrop-blur">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold">{song.title}</h2>
            <p className="text-sm text-muted-foreground">
              Tiles fall onto the keys below. When a tile touches its key, press that key on your GX49; hold it as long as the tile is tall. You don't
              need to read music. Key names: {prefs.labels === 'none' ? 'off' : prefs.labels === 'all' ? 'on every key' : 'on every C'}.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('connect')}>
            <ArrowLeft /> Back
          </Button>
        </div>

        {!props.approved && (
          <p className="mt-3 rounded-md bg-primary/10 px-3 py-2 text-[13px] text-primary">
            This chart hasn't been approved in Score Check yet, so grading uses the current transcription.
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Field label="Mode">
            <Select value={prefs.mode} onValueChange={(v) => setPrefs({ mode: v as GameMode })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[12px] text-muted-foreground">{mode.hint}</p>
          </Field>
          <Field label={`Tempo ${prefs.tempoPct}% · ${Math.round(chart.targetBpm)} BPM (piece: ${chart.realBpm})`}>
            <Slider min={40} max={120} step={5} value={[prefs.tempoPct]} onValueChange={([v]) => setPrefs({ tempoPct: v })} />
          </Field>
          <Field label="From measure">
            <MeasureSelect value={start} measures={measures} onChange={(v) => setPrefs({ startMeasure: v, endMeasure: Math.max(v, end) })} />
          </Field>
          <Field label="To measure">
            <MeasureSelect value={end} measures={measures.filter((m) => m.i >= start)} onChange={(v) => setPrefs({ endMeasure: v })} />
          </Field>
          <Field label={`Look-ahead ${prefs.visibleSec} s of music on screen`}>
            <Slider min={1.5} max={6} step={0.5} value={[prefs.visibleSec]} onValueChange={([v]) => setPrefs({ visibleSec: v })} />
          </Field>
          <Field label="Key names">
            <Select value={prefs.labels} onValueChange={(v) => setPrefs({ labels: v as typeof prefs.labels })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Off</SelectItem>
                <SelectItem value="c-only">C only</SelectItem>
                <SelectItem value="all">All keys</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={prefs.countIn} onChange={(e) => setPrefs({ countIn: e.target.checked })} />
            Metronome count-in (Space to start)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={prefs.loop} onChange={(e) => setPrefs({ loop: e.target.checked })} />
            Loop this section
          </label>
        </div>

        <p className="mt-4 text-[13px] text-muted-foreground">
          {chart.chords.length} tiles to play · {minutes}:{String(seconds).padStart(2, '0')} at this tempo
          {chart.outOfRange > 0 && ` · ${chart.outOfRange} notes fall outside your keyboard and won't be scored`}
          {bestRange && bestRange.lowest !== lowest && bestRange.fit > chart.notes.length - chart.outOfRange && (
            <>
              {' '}
              · This section fits best with your lowest key on {noteName(bestRange.lowest)} ({bestRange.fit} of {bestRange.total} notes): use the GX49's octave{' '}
              {bestRange.lowest > lowest ? '+' : '−'} button, then press your lowest key to re-sync.
            </>
          )}
        </p>

        <div className="mt-5 flex gap-2">
          {paused ? (
            <>
              <Button onClick={props.onResume}>
                <Play /> Resume
              </Button>
              <Button variant="secondary" onClick={props.onStart}>
                <RotateCcw /> Restart
              </Button>
            </>
          ) : (
            <Button onClick={props.onStart}>
              <Play /> Start
            </Button>
          )}
          <Button variant="secondary" onClick={props.onListen}>
            <Headphones /> Listen first
          </Button>
        </div>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[13px] text-muted-foreground">{label}</div>
      {children}
    </div>
  )
}

function MeasureSelect({ value, measures, onChange }: { value: number; measures: { i: number; label: string }[]; onChange: (v: number) => void }) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {measures.map((m) => (
          <SelectItem key={m.i} value={String(m.i)}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
