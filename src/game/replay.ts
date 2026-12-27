import { inputBus } from '@/midi/bus'
import type { GameSession } from './session'

export type ReplayOptions = {
  /** Every note after the start tile arrives this much later than written. */
  lateMs?: number
  /** Playing speed relative to the practice tempo (0.9 = 10% slow). */
  speed?: number
  /** Hold length relative to written (0.5 = half length). */
  holdFactor?: number
  /** Replace every Nth note with the key a semitone up. */
  wrongEvery?: number
  /** A player who never touches the octave buttons: every note comes from the key under its
   *  tile, with the keyboard's lowest note fixed here. */
  stuckLowest?: number
}

/**
 * Dev and acceptance testing: plays the session's chart through the same input path as a
 * real keyboard, with exact event timestamps (latency offset included), so a perfect replay
 * grades as perfect. Start the run first (phase 'ready').
 */
export function replay(session: GameSession, o: ReplayOptions = {}): Promise<void> {
  const { lateMs = 0, speed = 1, holdFactor = 1, wrongEvery = 0, stuckLowest } = o
  const notes = session.chart.notes.filter((n) => n.judged)
  if (!notes.length || session.phase !== 'ready') return Promise.resolve()
  const first = notes[0].start
  // With a count-in the clock runs on its own, so even the first chord can be late.
  const counted = session.o.countIn
  if (counted) session.startKey()
  const firstChord = counted ? -1 : notes[0].chord
  const t0 = (counted ? session.perfAt(first) : performance.now() + 150) + session.o.inputOffsetMs
  type Ev = { at: number; bytes: number[] }
  const evs: Ev[] = []
  notes.forEach((n, i) => {
    const on = t0 + (n.start - first) / speed + (n.chord === firstChord ? 0 : lateMs)
    const off = on + ((n.end - n.start) * holdFactor) / speed
    const written = stuckLowest === undefined ? n.midi : n.midi - n.lowest + stuckLowest
    const midi = wrongEvery && i > 0 && i % wrongEvery === 0 ? written + 1 : written
    evs.push({ at: on, bytes: [0x90, midi, 80] }, { at: off - 0.01, bytes: [0x80, midi, 0] })
  })
  evs.sort((a, b) => a.at - b.at)
  return new Promise((resolve) => {
    let i = 0
    const pump = () => {
      const horizon = performance.now() + 30
      while (i < evs.length && evs[i].at <= horizon) {
        const e = evs[i++]
        inputBus.receive(e.bytes, e.at, stuckLowest === undefined ? 'replay' : 'virtual')
      }
      if (i < evs.length) setTimeout(pump, Math.max(0, evs[i].at - performance.now() - 25))
      else resolve()
    }
    setTimeout(pump, Math.max(0, evs[0].at - performance.now() - 25))
  })
}
