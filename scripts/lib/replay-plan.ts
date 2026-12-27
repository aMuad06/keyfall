/**
 * Pure scheduling for the MIDI replay script (no I/O), so it can be unit-tested.
 * Erasable TypeScript only: Node runs this file directly.
 */
export type ReplayNote = {
  /** Song pitch (what the chart expects to hear). */
  midi: number
  /** ms from the run's start, at practice tempo. */
  start: number
  end: number
  /** Notes sharing a chord id start together. */
  chord: number
  /** Semitones Keyfall adds to the key in software octave mode at this note (0 in manual mode). */
  shift: number
}

export type ReplayOptions = {
  /** Playing speed relative to the chart (0.9 = 10% slow). */
  speed?: number
  /** Every note after the first chord arrives this much later (ms, negative = early). */
  offsetMs?: number
  /** Uniform random timing error ±ms on each note after the first chord. */
  jitterMs?: number
  /** Leave out every Nth note (0 = none). */
  dropEvery?: number
  /** Play the key a semitone up instead of every Nth note. */
  wrongEvery?: number
  /** Add an extra key (a 3rd above) with every Nth note. */
  extraEvery?: number
  /** Hold length relative to written (0.5 = released at half length). */
  hold?: number
  velocity?: number
  seed?: number
}

export type ReplayEvent = { at: number; msg: [number, number, number] }

export type ReplaySummary = { notes: number; dropped: number; wrong: number; extra: number }

/** Deterministic PRNG (mulberry32) so a jittered run can be repeated exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * MIDI events (raw key numbers, ms from the first chord) for a run. The first chord is always
 * exact and complete: Keyfall's start tile waits for it, so the clock starts there.
 */
export function planReplay(notes: ReplayNote[], o: ReplayOptions = {}): { events: ReplayEvent[]; summary: ReplaySummary } {
  const speed = o.speed ?? 1
  const hold = o.hold ?? 1
  const vel = o.velocity ?? 80
  const rand = rng(o.seed ?? 1)
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi)
  const summary: ReplaySummary = { notes: 0, dropped: 0, wrong: 0, extra: 0 }
  if (!sorted.length) return { events: [], summary }
  const t0 = sorted[0].start
  const firstChord = sorted[0].chord
  const events: ReplayEvent[] = []
  const key = (m: number, shift: number) => Math.max(0, Math.min(127, m - shift))
  // A real key can't go down while it is already down: track when each key is busy, and
  // move a wrong or extra note to another key (or leave the extra out) rather than collide.
  const busy = new Map<number, [number, number][]>()
  const free = (k: number, from: number, to: number) => !(busy.get(k) ?? []).some(([a, b]) => from < b + 5 && a < to + 5)
  const take = (k: number, from: number, to: number) => busy.set(k, [...(busy.get(k) ?? []), [from, to]])
  const timed = sorted.map((n) => ({ n, on: Math.max(0, (n.start - t0) / speed), len: Math.max(10, ((n.end - n.start) * hold) / speed) }))
  // The written notes reserve their keys first (at written timing), so errors avoid them.
  for (const { n, on, len } of timed) take(key(n.midi, n.shift), on, on + len)
  timed.forEach(({ n, on: written, len }, i) => {
    const first = n.chord === firstChord
    const nth = i + 1
    if (!first && o.dropEvery && nth % o.dropEvery === 0) {
      summary.dropped++
      return
    }
    const err = first ? 0 : (o.offsetMs ?? 0) + (o.jitterMs ? (rand() * 2 - 1) * o.jitterMs : 0)
    const on = Math.max(0, written + err)
    let k = key(n.midi, n.shift)
    if (!first && o.wrongEvery && nth % o.wrongEvery === 0) {
      const alt = [k + 1, k - 1, k + 2, k - 2].find((x) => free(x, on, on + len))
      if (alt !== undefined) {
        k = alt
        take(k, on, on + len)
        summary.wrong++
      }
    }
    events.push({ at: on, msg: [0x90, k, vel] }, { at: on + len, msg: [0x80, k, 0] })
    summary.notes++
    if (!first && o.extraEvery && nth % o.extraEvery === 0) {
      const xl = Math.min(len, 120)
      const x = [4, 3, 5, -3, -4].map((d) => key(n.midi + d, n.shift)).find((c) => free(c, on, on + xl))
      if (x !== undefined) {
        take(x, on, on + xl)
        events.push({ at: on + 1, msg: [0x90, x, vel] }, { at: on + xl, msg: [0x80, x, 0] })
        summary.extra++
      }
    }
  })
  // Releases before presses at the same instant, so a repeated key re-strikes cleanly.
  events.sort((a, b) => a.at - b.at || (a.msg[0] === 0x80 ? -1 : 1) - (b.msg[0] === 0x80 ? -1 : 1))
  return { events, summary }
}
