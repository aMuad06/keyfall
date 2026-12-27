import type { Attempt } from '@/grading/types'

/**
 * Standard MIDI File (format 0) for an attempt, so it can be heard and compared elsewhere.
 * One tempo event at the practice BPM; times convert exactly back to ms (960 PPQ).
 */
export const PPQ = 960

export function attemptToMidi(a: Attempt, bpm: number): Uint8Array {
  const usPerBeat = Math.round(60_000_000 / bpm)
  const tick = (ms: number) => Math.max(0, Math.round((ms * 1000 * PPQ) / usPerBeat))
  type Ev = { t: number; order: number; bytes: number[] }
  const evs: Ev[] = []
  for (const n of a.events) {
    evs.push({ t: tick(n.onMs), order: 1, bytes: [0x90, n.midi & 127, Math.max(1, Math.min(127, n.velocity))] })
    evs.push({ t: tick(n.offMs), order: 0, bytes: [0x80, n.midi & 127, 0] })
  }
  for (const p of a.pedal) {
    evs.push({ t: tick(p.downAt), order: 1, bytes: [0xb0, 64, 127] })
    evs.push({ t: tick(p.upAt), order: 0, bytes: [0xb0, 64, 0] })
  }
  evs.sort((x, y) => x.t - y.t || x.order - y.order)

  const track: number[] = [0x00, 0xff, 0x51, 0x03, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255]
  let last = 0
  for (const e of evs) {
    track.push(...vlq(e.t - last), ...e.bytes)
    last = e.t
  }
  track.push(0x00, 0xff, 0x2f, 0x00)

  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 255, PPQ & 255]
  const len = track.length
  return new Uint8Array([...header, 0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...track])
}

function vlq(n: number): number[] {
  const out = [n & 0x7f]
  while ((n >>= 7) > 0) out.unshift((n & 0x7f) | 0x80)
  return out
}
