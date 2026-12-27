/**
 * Software octave shifting (the default). The GX49 stays at the octave it was calibrated at;
 * Keyfall adds a whole-octave offset to incoming notes so the keys always land in the range
 * zone the song needs right now. The player never touches the octave buttons.
 *
 * Manual mode turns this off: the player presses the physical octave buttons and Keyfall reads
 * where the keyboard is from the notes it receives (RangeVotes, re-sync).
 *
 * A held key keeps the offset it was pressed with, so a note held across a zone change is
 * released at the same pitch it started on.
 */
export type OctaveMode = 'software' | 'manual'

let mode: OctaveMode = 'software'
let offset = 0
const held = new Map<number, number>() // raw key -> effective note it sounded
const listeners = new Set<(offset: number) => void>()

export const octaveMode = () => mode
export const softOffset = () => (mode === 'software' ? offset : 0)

export function setOctaveMode(m: OctaveMode) {
  mode = m
  if (m === 'manual') setSoftOffset(0)
}

/** Semitones added to every key; always a multiple of 12. */
export function setSoftOffset(semitones: number) {
  const next = mode === 'software' ? Math.round(semitones / 12) * 12 : 0
  if (next === offset) return
  offset = next
  for (const l of listeners) l(offset)
}

export function onOffsetChange(fn: (offset: number) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Effective note for a raw key press, remembered until its release. */
export function shiftOn(raw: number): number {
  const eff = clamp(raw + softOffset())
  held.set(raw, eff)
  return eff
}

/** Effective note for a raw key release: the one its press sounded. */
export function shiftOff(raw: number): number {
  const eff = held.get(raw)
  held.delete(raw)
  return eff ?? clamp(raw + softOffset())
}

/** Forget held keys (device disconnect, panic). */
export function resetHeld() {
  held.clear()
}

const clamp = (n: number) => Math.max(0, Math.min(127, n))
