import { noteName } from '@/game/keyboard-layout'

export type RangeResult =
  | { kind: 'in-range' }
  | { kind: 'calibrated'; lowest: number }
  | { kind: 'rejected'; note: number; reason: string }
  | { kind: 'out-of-range'; note: number } // range changed; now awaiting re-calibration

/**
 * Tracks which MIDI notes the physical keys currently send.
 * Octave/transpose buttons move the range; a note outside it means the player
 * pressed one, so we ask them to press their lowest key again.
 */
export class RangeTracker {
  lowest: number | null
  awaiting: boolean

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
