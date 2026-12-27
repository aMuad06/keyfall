import { describe, expect, it } from 'vitest'
import { planReplay, rng, type ReplayNote } from '../scripts/lib/replay-plan'

const notes: ReplayNote[] = Array.from({ length: 10 }, (_, i) => ({ midi: 60 + i, start: i * 500, end: i * 500 + 400, chord: i, shift: 0 }))
const ons = (ev: ReturnType<typeof planReplay>['events']) => ev.filter((e) => e.msg[0] === 0x90)

describe('replay plan', () => {
  it('plays a perfect run with the first chord at 0', () => {
    const { events, summary } = planReplay(notes)
    expect(summary).toEqual({ notes: 10, dropped: 0, wrong: 0, extra: 0 })
    expect(ons(events).map((e) => e.at)).toEqual(notes.map((n) => n.start))
  })
  it('offsets, slows, drops, swaps and adds notes, never touching the first chord', () => {
    const { events, summary } = planReplay(notes, { offsetMs: 100, speed: 0.5, dropEvery: 5, wrongEvery: 3, extraEvery: 4 })
    expect(summary).toMatchObject({ dropped: 2, wrong: 3, extra: 2 })
    const o = ons(events)
    expect(o[0].at).toBe(0)
    expect(o[1].at).toBe(1000 + 100)
    expect(o.some((e) => e.msg[1] === 63)).toBe(true) // 3rd note (62) played a semitone up
  })
  it('scales holds and subtracts the software octave shift', () => {
    const { events } = planReplay([{ midi: 72, start: 0, end: 1000, chord: 0, shift: 24 }], { hold: 0.5 })
    expect(events).toEqual([
      { at: 0, msg: [0x90, 48, 80] },
      { at: 500, msg: [0x80, 48, 0] },
    ])
  })
  it('jitter is bounded and repeatable with a seed', () => {
    const a = planReplay(notes, { jitterMs: 20, seed: 9 }).events
    const b = planReplay(notes, { jitterMs: 20, seed: 9 }).events
    expect(a).toEqual(b)
    ons(a).forEach((e, i) => expect(Math.abs(e.at - notes[i].start)).toBeLessThanOrEqual(20))
    const r = rng(1)
    expect(r()).not.toBe(r())
  })
})
