import { noteName } from '@/game/keyboard-layout'

export type RangeResult =
  | { kind: 'in-range' }
  | { kind: 'calibrated'; lowest: number }
  | { kind: 'rejected'; note: number; reason: string }
  | { kind: 'out-of-range'; note: number } // range changed; now awaiting re-calibration
  | { kind: 'shifted'; lowest: number } // an expected octave change, confirmed by the note itself

/**
 * Tracks which MIDI notes the physical keys currently send.
 * Octave/transpose buttons move the range; a note outside it means the player
 * pressed one, so we ask them to press their lowest key again.
 */
export class RangeTracker {
  lowest: number | null
  awaiting: boolean
  /**
   * Ranges the game expects right now (its range zones). A note outside the current range
   * that fits one of them is taken as the octave change the player was asked to make, so
   * play continues without asking for the lowest key again.
   */
  expected: number[] = []

  constructor(
    readonly keyCount: number,
    lowest: number | null = null,
    readonly lowestKeyPitchClass?: number,
  ) {
    this.lowest = lowest
    this.awaiting = lowest === null
  }

  get highest(): number | null {
    return this.lowest === null ? null : this.lowest + this.keyCount - 1
  }

  startCalibration() {
    this.awaiting = true
  }

  contains(note: number): boolean {
    return this.lowest !== null && note >= this.lowest && note <= this.lowest + this.keyCount - 1
  }

  onNote(note: number): RangeResult {
    if (this.expected.length && (this.awaiting || !this.contains(note))) {
      const fitsIn = this.expected.filter((lo) => note >= lo && note <= lo + this.keyCount - 1 && lo !== this.lowest)
      if (fitsIn.length) {
        const cur = this.lowest ?? fitsIn[0]
        const lo = fitsIn.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a))
        this.lowest = lo
        this.awaiting = false
        return { kind: 'shifted', lowest: lo }
      }
    }
    if (this.awaiting) {
      const pc = ((note % 12) + 12) % 12
      if (this.lowestKeyPitchClass !== undefined && pc !== this.lowestKeyPitchClass) {
        return {
          kind: 'rejected',
          note,
          reason: `That key sends ${noteName(note)}. Your lowest key should send a C, so transpose is probably on. Set transpose to 0, then press your lowest key again.`,
        }
      }
      if (note + this.keyCount - 1 > 127) {
        return { kind: 'rejected', note, reason: `${noteName(note)} is too high to be the lowest key. Press your lowest key.` }
      }
      this.lowest = note
      this.awaiting = false
      return { kind: 'calibrated', lowest: note }
    }
    if (this.contains(note)) return { kind: 'in-range' }
    this.awaiting = true
    return { kind: 'out-of-range', note }
  }
}

/**
 * Where the keyboard's range is, read from the notes played against the notes that were due.
 * The player presses the key a tile is drawn over, so a press that sends the due note, or a
 * whole number of octaves away from it, says where the octave buttons are. Each press votes
 * for every range that would explain it (an octave doubling explains two), and the range with
 * the most votes over the last few presses wins.
 */
export class RangeVotes {
  private recent: number[][] = []
  constructor(
    readonly window = 3,
    readonly maxOctaves = 3,
  ) {}

  reset() {
    this.recent = []
  }

  /** Record one press; returns the range's lowest note once the evidence settles on one. */
  push(midi: number, due: { midi: number; lowest: number }[]): number | null {
    const cands = new Set<number>()
    for (const n of due) {
      const d = midi - n.midi
      if (d % 12 === 0 && Math.abs(d) <= 12 * this.maxOctaves) cands.add(n.lowest + d)
    }
    if (!cands.size) return null
    this.recent.push([...cands])
    if (this.recent.length > this.window) this.recent.shift()
    const tally = new Map<number, number>()
    for (const c of this.recent) for (const lo of c) tally.set(lo, (tally.get(lo) ?? 0) + 1)
    const ranked = [...tally].sort((a, b) => b[1] - a[1])
    const [best, votes] = ranked[0]
    if (votes < 2 || (ranked[1] && ranked[1][1] === votes)) return null
    return best
  }
}
