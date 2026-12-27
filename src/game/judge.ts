import { liveWindows } from '@/grading/judging'
import type { Chart, ChartNote } from './chart'

export type JudgmentKind = 'perfect' | 'great' | 'good' | 'miss' | 'wrong'
export type Judgment = { kind: JudgmentKind; midi: number; t: number; note?: ChartNote }

export type NoteState = {
  status: 'pending' | 'hit' | 'missed'
  judgment?: JudgmentKind
  hitAt?: number
  releasedAt?: number
}

/**
 * Live judging: instant Perfect/Great/Good/Miss/Wrong, combo and a running Closeness
 * estimate. Pure (times are passed in), so it is unit-tested without a clock. In Wait mode
 * timing windows are ignored and only pitch counts.
 */
export class LiveJudge {
  readonly state: NoteState[]
  combo = 0
  maxCombo = 0
  counts: Record<JudgmentKind, number> = { perfect: 0, great: 0, good: 0, miss: 0, wrong: 0 }
  private credit = 0
  private judged = 0
  private cursor = 0 // first chord that may still be pending
  private held = new Map<number, ChartNote>() // midi -> note being held

  constructor(
    readonly chart: Chart,
    readonly waitMode = false,
    private cfg: ReturnType<typeof liveWindows> = liveWindows(),
  ) {
    this.state = chart.notes.map(() => ({ status: 'pending' as const }))
  }

  /** Estimate shown in the top bar while playing. */
  get liveCloseness(): number {
    return this.judged ? (100 * this.credit) / this.judged : 100
  }

  /** The first chord with any pending note (Wait mode holds time here; the start tile is chord 0). */
  nextChord(): ChartNote[] | null {
    while (this.cursor < this.chart.chords.length && this.chart.chords[this.cursor].every((n) => this.state[n.i].status !== 'pending'))
      this.cursor++
    return this.chart.chords[this.cursor] ?? null
  }

  noteOn(midi: number, t: number): Judgment {
    let best: ChartNote | null = null
    if (this.waitMode) {
      best = this.nextChord()?.find((n) => n.midi === midi && this.state[n.i].status === 'pending') ?? null
    } else {
      for (let c = this.cursor; c < this.chart.chords.length; c++) {
        const chord = this.chart.chords[c]
        if (chord[0].start - t > this.cfg.earlyMs) break
        for (const n of chord) {
          if (n.midi !== midi || this.state[n.i].status !== 'pending') continue
          if (t - n.start > this.cfg.lateMissMs) continue
          if (!best || Math.abs(n.start - t) < Math.abs(best.start - t)) best = n
        }
      }
    }
    if (!best) return this.record({ kind: 'wrong', midi, t })
    const err = Math.abs(t - best.start)
    const kind: JudgmentKind = this.waitMode || err <= this.cfg.perfectMs ? 'perfect' : err <= this.cfg.greatMs ? 'great' : 'good'
    const s = this.state[best.i]
    s.status = 'hit'
    s.judgment = kind
    s.hitAt = t
    if (!best.tap) this.held.set(midi, best)
    return this.record({ kind, midi, t, note: best })
  }

  noteOff(midi: number, t: number): ChartNote | null {
    const n = this.held.get(midi)
    if (!n) return null
    this.held.delete(midi)
    this.state[n.i].releasedAt = t
    return n
  }

  /** Notes whose window has closed without a press become misses. */
  tick(t: number): Judgment[] {
    if (this.waitMode) return []
    const out: Judgment[] = []
    for (let c = this.cursor; c < this.chart.chords.length; c++) {
      const chord = this.chart.chords[c]
      if (t - chord[0].start <= this.cfg.lateMissMs) break
      for (const n of chord) {
        const s = this.state[n.i]
        if (s.status !== 'pending') continue
        s.status = 'missed'
        s.judgment = 'miss'
        out.push(this.record({ kind: 'miss', midi: n.midi, t, note: n }))
      }
    }
    this.nextChord()
    return out
  }

  /** 0..1 of a hold tile completed at time t. */
  holdProgress(n: ChartNote, t: number): number {
    const s = this.state[n.i]
    if (s.status !== 'hit' || n.tap) return s.status === 'hit' ? 1 : 0
    const until = s.releasedAt ?? t
    return Math.max(0, Math.min(1, (until - n.start) / (n.end - n.start)))
  }

  isHeld(n: ChartNote): boolean {
    return this.held.get(n.midi) === n
  }

  get finished(): boolean {
    return this.nextChord() === null
  }

  private record(j: Judgment): Judgment {
    this.counts[j.kind]++
    if (j.kind === 'miss' || j.kind === 'wrong') this.combo = 0
    else {
      this.combo++
      this.maxCombo = Math.max(this.maxCombo, this.combo)
    }
    if (j.kind !== 'wrong' || !this.waitMode) {
      this.judged++
      if (j.kind === 'perfect' || j.kind === 'great' || j.kind === 'good') this.credit += this.cfg.credit[j.kind]
    }
    return j
  }
}
