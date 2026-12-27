import { CC_SUSTAIN, isPedalDown, parseMidi, type MidiEvent } from './messages'
import { liveInput } from '@/game/live-input'
import { shiftOff, shiftOn } from './octave'

/** midi: a real port (or the IAC bus); virtual: dev keys and the on-screen keyboard; replay: in-app replays, already at song pitch. */
export type InputSource = 'midi' | 'virtual' | 'replay'
/** `raw` is the key's own note number before the software octave offset (notes only). */
export type BusEvent = MidiEvent & { source: InputSource; raw?: number }
type Listener = (e: BusEvent) => void

/**
 * The single path every input takes, real or virtual:
 *   1. audio (synchronous, first, for minimum latency)
 *   2. live input snapshot (for renderers)
 *   3. everything else (calibration, game logic, UI)
 */
class InputBus {
  private audio: Listener | null = null
  private listeners = new Set<Listener>()

  setAudioHandler(fn: Listener | null) {
    this.audio = fn
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Raw MIDI bytes from a port or the virtual keyboard. `time` is on the performance.now() clock. */
  receive(data: ArrayLike<number>, time: number, source: InputSource) {
    const parsed = parseMidi(data, time)
    if (!parsed) return
    const e = { ...parsed, source } as BusEvent
    if ((e.type === 'noteon' || e.type === 'noteoff') && source !== 'replay') {
      e.raw = e.note
      e.note = e.type === 'noteon' ? shiftOn(e.note) : shiftOff(e.note)
    }
    this.audio?.(e)
    updateLive(e)
    for (const l of this.listeners) l(e)
  }
}

function updateLive(e: BusEvent) {
  if (e.type === 'noteon') liveInput.down.set(e.note, e.velocity)
  else if (e.type === 'noteoff') liveInput.down.delete(e.note)
  else if (e.type === 'cc' && e.controller === CC_SUSTAIN) liveInput.pedal = isPedalDown(e.value)
  else return
  liveInput.version++
}

export const inputBus = new InputBus()

/** Helpers for the virtual keyboard and test scripts: same bytes a real keyboard sends. */
export const virtualMidi = {
  noteOn: (note: number, velocity = 90) => inputBus.receive([0x90, note, velocity], performance.now(), 'virtual'),
  noteOff: (note: number) => inputBus.receive([0x80, note, 0], performance.now(), 'virtual'),
  pedal: (down: boolean) => inputBus.receive([0xb0, CC_SUSTAIN, down ? 127 : 0], performance.now(), 'virtual'),
}
