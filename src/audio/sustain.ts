/**
 * Piano damper logic, independent of audio. A note keeps sounding while its key is
 * held OR the sustain pedal is down. Releasing a key under the pedal leaves it ringing
 * until the pedal lifts, unless the key is held again by then.
 */
export class SustainTracker {
  readonly held = new Set<number>() // keys physically down
  readonly sounding = new Set<number>() // notes with an active voice
  pedal = false

  /** Returns true if an existing voice for this note must be cut before re-striking. */
  keyDown(note: number): boolean {
    const restrike = this.sounding.has(note)
    this.held.add(note)
    this.sounding.add(note)
    return restrike
  }

  /** Returns true if the note's voice should be released now. */
  keyUp(note: number): boolean {
    this.held.delete(note)
    if (this.pedal || !this.sounding.has(note)) return false
    this.sounding.delete(note)
    return true
  }

  pedalDown() {
    this.pedal = true
  }

  /** Returns the notes whose voices should be released now. */
  pedalUp(): number[] {
    this.pedal = false
    const released: number[] = []
    for (const n of this.sounding) {
      if (!this.held.has(n)) released.push(n)
    }
    for (const n of released) this.sounding.delete(n)
    return released
  }

  /** Everything off (device disconnected, panic). Returns notes to release. */
  reset(): number[] {
    const all = [...this.sounding]
    this.held.clear()
    this.sounding.clear()
    this.pedal = false
    return all
  }
}
