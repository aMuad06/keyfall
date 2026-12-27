import { HAND, P } from '@/theme/palette'
import { audioClockOffsetMs, audioContext, outputDelaySec } from '@/audio/context'
import { CC_SUSTAIN, isPedalDown } from '@/midi/messages'
import { inputBus, type BusEvent } from '@/midi/bus'
import type { Attempt, AttemptMode, PlayedNote } from '@/grading/types'
import type { Metronome } from '@/audio/metronome'
import type { Piano } from '@/audio/piano'
import type { Accompaniment } from '@/audio/accompaniment'
import type { Chart, ChartNote } from './chart'
import { LiveJudge, type JudgmentKind } from './judge'

export type GameMode = 'flow' | 'classic' | 'wait' | 'blind' | 'listen'
export type Phase = 'ready' | 'countin' | 'playing' | 'failed' | 'finished'

export type SessionOptions = {
  chart: Chart
  mode: GameMode
  countIn: boolean
  inputOffsetMs: number
  audioOffsetMs: number
  piano: Piano
  metronome: Metronome
  onFinish: (s: GameSession, attempt: Attempt | null) => void
  onFail?: (s: GameSession) => void
  /** One-hand runs only: the app plays the other hand softly. Never graded. */
  accompany?: Accompaniment | null
  /** A correct hit, with the notes that were due: evidence of where the keyboard's range is. */
  onHit?: (n: ChartNote, due: ChartNote[]) => void
  /** A wrong key, with the notes that were due: an octave-off press shows where the range is. */
  onWrong?: (midi: number, due: ChartNote[]) => void
  /** Recorded on the Attempt (Learning Path steps). */
  step?: Attempt['step']
}

/** Short-lived visual effects, read by the renderer and pruned there. */
export type Effects = {
  labels: { midi: number; kind: JudgmentKind; t: number }[]
  ghosts: { midi: number; t: number }[]
  /** Key colour while held: hand colour for a correct press, red for a wrong one. */
  keys: Map<number, { color: string; wrong: boolean }>
  failure: { midi: number; kind: 'wrong' | 'miss'; t: number } | null
}

/** Live theme colours (see src/theme/palette.ts). */
export { HAND as HAND_COLORS } from '@/theme/palette'
const END_PAD_MS = 900

/**
 * One run of the game. Owns the clock, the live judge and the performance log. Holds no
 * React state: the renderer reads it every frame and the top bar polls it a few times a second.
 *
 * Time is "song ms": 0 is the section start at the practice tempo. The clock follows the
 * audio clock (performance.now + audio offset); MIDI timestamps convert onto it and have the
 * calibrated input offset removed.
 */
export class GameSession {
  phase: Phase = 'ready'
  readonly judge: LiveJudge
  readonly effects: Effects = { labels: [], ghosts: [], keys: new Map(), failure: null }
  /** Song time the screen shows while waiting for the start tile. */
  private readyAt: number
  private origin = 0 // audio-clock ms at song time 0
  private clockOffset = 0
  private events: PlayedNote[] = []
  private open = new Map<number, PlayedNote>()
  private pedal: Attempt['pedal'] = []
  private pedalDown: number | null = null
  private unsubscribe: (() => void) | null = null
  private finishedAttempt: Attempt | null = null
  private accompanied = 0 // index into accompNotes of the next note to play
  private readonly accompNotes: ChartNote[]

  constructor(readonly o: SessionOptions) {
    this.judge = new LiveJudge(o.chart, o.mode === 'wait')
    this.readyAt = o.chart.chords[0]?.[0].start ?? 0
    this.accompNotes = o.accompany && o.chart.hands !== 'both' && o.mode !== 'listen' ? o.chart.notes.filter((n) => !n.active) : []
  }

  get mode() {
    return this.o.mode
  }
  get chart() {
    return this.o.chart
  }

  begin() {
    this.unsubscribe = inputBus.subscribe((e) => this.onInput(e))
    if (this.o.mode === 'listen') this.startListen()
  }

  dispose() {
    this.unsubscribe?.()
    this.unsubscribe = null
    if (this.o.mode === 'listen') this.o.piano.stopAll()
    this.o.accompany?.stop()
  }

  private audioNow(perf = performance.now()) {
    return perf + this.clockOffset
  }

  /** Current song time in ms. */
  now(): number {
    if (this.phase === 'ready') return this.readyAt
    if (this.phase === 'failed') return this.effects.failure?.t ?? 0
    return this.audioNow() - this.origin
  }

  private eventTime(e: BusEvent): number {
    return this.audioNow(e.time) - this.o.inputOffsetMs - this.origin
  }

  /** Called every frame by the screen: misses, Wait-mode holds, the end of the run. */
  update() {
    if (this.phase !== 'playing') return
    let t = this.now()
    if (this.o.mode === 'wait') {
      const next = this.judge.nextChord()
      if (next && t > next[0].start) {
        // Hold time at the waiting chord: no time passes until it's played.
        this.origin += t - next[0].start
        t = next[0].start
      }
    } else if (this.o.mode !== 'listen') {
      for (const j of this.judge.tick(t)) {
        this.effects.labels.push({ midi: j.midi, kind: 'miss', t })
        if (this.o.mode === 'classic') return this.fail(j.midi, 'miss', t)
      }
    }
    // Accompaniment: the other hand sounds as the clock passes it (so it waits in Wait mode).
    while (this.accompanied < this.accompNotes.length && this.accompNotes[this.accompanied].start <= t) {
      const n = this.accompNotes[this.accompanied++]
      if (t - n.start < 120) this.o.accompany!.play(n.midi, (n.end - n.start) / 1000)
    }
    const done = this.o.mode === 'listen' ? t > this.chart.endMs + END_PAD_MS : this.judge.finished && t > this.lastEnd() + END_PAD_MS
    if (done) this.finish()
  }

  private lastEnd() {
    return Math.max(0, ...this.chart.notes.filter((n) => n.judged).map((n) => n.end))
  }

  /** Space/Enter: start the count-in (if on) or nothing (the start tile waits for its key). */
  startKey() {
    if (this.phase === 'ready' && this.o.countIn) this.startCountIn()
  }

  /** Esc: stop time and wait at the next tile again, like Piano Tiles after a pause. */
  pause() {
    if (this.phase !== 'playing' && this.phase !== 'countin') return
    if (this.o.mode === 'listen') {
      this.finish()
      return
    }
    for (const [midi] of this.open) this.closeNote(midi, this.now())
    this.readyAt = this.judge.nextChord()?.[0].start ?? this.now()
    this.phase = 'ready'
  }

  private startClockAt(songTime: number, perf = performance.now()) {
    this.clockOffset = audioClockOffsetMs()
    this.origin = this.audioNow(perf) - songTime
  }

  private startCountIn() {
    const c = this.chart
    const lead = c.beatsPerBar * c.beatMs
    this.startClockAt(this.readyAt - lead)
    this.phase = 'countin'
    // Clicks are heard when the visual beat lands: schedule earlier by the output delay.
    const ctx = audioContext()
    const delay = outputDelaySec(this.o.audioOffsetMs)
    const nowSong = this.now()
    for (let b = 0; b < c.beatsPerBar; b++) {
      const songT = this.readyAt - lead + b * c.beatMs
      const at = ctx.currentTime + (songT - nowSong) / 1000 - delay
      if (at > ctx.currentTime) this.o.metronome.click(at, b === 0)
    }
    window.setTimeout(() => {
      if (this.phase === 'countin') this.phase = 'playing'
    }, lead)
  }

  private startListen() {
    const c = this.chart
    const lead = c.beatsPerBar * c.beatMs
    this.startClockAt(-lead)
    this.phase = 'playing'
    const ctx = audioContext()
    const base = ctx.currentTime + lead / 1000 - outputDelaySec(this.o.audioOffsetMs)
    for (const n of c.notes) if (n.active) this.o.piano.playAt(n.midi, 72, base + n.start / 1000, Math.max(0.05, (n.end - n.start) / 1000))
  }

  private onInput(e: BusEvent) {
    if (this.o.mode === 'listen' || this.phase === 'finished' || this.phase === 'failed') return
    if (e.type === 'cc' && e.controller === CC_SUSTAIN) {
      if (this.phase !== 'playing') return
      const t = this.eventTime(e)
      if (isPedalDown(e.value) && this.pedalDown === null) this.pedalDown = t
      else if (!isPedalDown(e.value) && this.pedalDown !== null) {
        this.pedal.push({ downAt: this.pedalDown, upAt: t })
        this.pedalDown = null
      }
      return
    }
    if (e.type === 'noteoff') {
      this.effects.keys.delete(e.note)
      if (this.phase === 'playing') this.closeNote(e.note, this.eventTime(e))
      return
    }
    if (e.type !== 'noteon') return

    if (this.phase === 'ready') {
      const first = this.judge.nextChord()
      if (!first?.some((n) => n.midi === e.note)) {
        this.effects.keys.set(e.note, { color: P.wrong, wrong: true })
        this.effects.ghosts.push({ midi: e.note, t: this.readyAt })
        this.o.onWrong?.(e.note, first ?? [])
        return
      }
      // The start tile: this press is time zero for the chord it belongs to.
      this.startClockAt(this.readyAt, e.time - this.o.inputOffsetMs)
      this.phase = 'playing'
    } else if (this.phase === 'countin') {
      this.phase = 'playing'
    }

    const t = this.eventTime(e)
    const due = this.judge.nextChord() ?? []
    const j = this.judge.noteOn(e.note, t)
    this.open.set(e.note, { midi: e.note, onMs: t, offMs: t, velocity: e.velocity })
    this.effects.labels.push({ midi: e.note, kind: j.kind, t })
    if (j.kind === 'wrong') {
      this.effects.keys.set(e.note, { color: P.wrong, wrong: true })
      this.effects.ghosts.push({ midi: e.note, t })
      this.o.onWrong?.(e.note, due)
      if (this.o.mode === 'classic') this.fail(e.note, 'wrong', t)
    } else {
      this.effects.keys.set(e.note, { color: HAND[j.note!.hand], wrong: false })
      this.o.onHit?.(j.note!, due)
    }
  }

  private closeNote(midi: number, t: number) {
    const n = this.open.get(midi)
    if (!n) return
    this.open.delete(midi)
    n.offMs = Math.max(n.onMs, t)
    this.events.push(n)
    this.judge.noteOff(midi, t)
  }

  private fail(midi: number, kind: 'wrong' | 'miss', t: number) {
    this.effects.failure = { midi, kind, t }
    this.phase = 'failed'
    this.finish(true)
    this.o.onFail?.(this)
  }

  private finish(failed = false) {
    const t = this.effects.failure?.t ?? this.now()
    for (const [midi] of this.open) this.closeNote(midi, t)
    if (this.pedalDown !== null) this.pedal.push({ downAt: this.pedalDown, upAt: t })
    this.pedalDown = null
    if (!failed) this.phase = 'finished'
    const recorded = this.o.mode === 'flow' || this.o.mode === 'classic' || this.o.mode === 'blind'
    this.finishedAttempt = recorded
      ? {
          id: crypto.randomUUID(),
          songId: this.chart.songId,
          createdAt: new Date().toISOString(),
          mode: this.o.mode as AttemptMode,
          practiceTempoPct: this.chart.tempoPct,
          section: this.chart.section,
          ...(this.chart.hands !== 'both' ? { hands: this.chart.hands } : {}),
          ...(this.o.step ? { step: this.o.step } : {}),
          inputOffsetMs: this.o.inputOffsetMs,
          events: [...this.events].sort((a, b) => a.onMs - b.onMs),
          pedal: this.pedal,
        }
      : null
    this.dispose()
    this.o.onFinish(this, this.finishedAttempt)
  }

  /** performance.now() time at which song time `t` occurs (count-in replays). */
  perfAt(t: number): number {
    return t + this.origin - this.clockOffset
  }

  /** Is this chart note's tile the start tile (resting on the strike line, pulsing)? */
  isStartTile(n: ChartNote): boolean {
    return this.phase === 'ready' && this.judge.nextChord()?.includes(n) === true
  }

  /** Wait mode: did every chord get played without a wrong key? */
  waitResult(): { wrong: number; notes: number; clean: boolean } {
    const c = this.judge.counts
    const notes = this.chart.notes.filter((n) => n.judged).length
    return { wrong: c.wrong, notes, clean: c.wrong === 0 && this.judge.finished }
  }

  /** Wait mode: pitch-only accuracy for the summary. */
  pitchAccuracy(): number {
    const c = this.judge.counts
    const right = c.perfect + c.great + c.good
    return right + c.wrong ? (100 * right) / (right + c.wrong) : 100
  }
}
