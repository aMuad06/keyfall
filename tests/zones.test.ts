import { describe, expect, it } from 'vitest'
import { bestSetting, feasibleSettings, planZones, pressInstruction } from '@/songs/zones'
import { RangeTracker } from '@/midi/range'

const n = (midi: number, startBeat: number, durationBeats = 1) => ({ midi, startBeat, durationBeats })

describe('octave settings', () => {
  it('finds the settings at which notes fit the C-to-C 49-key window', () => {
    expect(feasibleSettings([45, 81], 36, 49)).toEqual([0]) // A2..A5 fits C2..C6 only
    expect(feasibleSettings([59, 100], 36, 49)).toEqual([]) // B3..E7 spans 41 keys but no C window holds it
    expect(bestSetting([60, 84], 36, 49).setting).toBe(1) // C4..C6 fits at 0 and +1; centred at +1
  })
  it('says what to press', () => {
    expect(pressInstruction(0, 1)).toBe('Press octave + once (to octave +1)')
    expect(pressInstruction(1, -1)).toBe('Press octave − twice (to octave −1)')
  })
})

describe('range zones', () => {
  it('uses one zone when the notes fit', () => {
    const z = planZones([n(45, 0), n(81, 1)], { fromBeat: 0, toBeat: 3 }, 36, 49)
    expect(z).toHaveLength(1)
    expect(z[0]).toMatchObject({ setting: 0, outside: 0, fromBeat: 0, toBeat: 3 })
  })
  it('leaves one stray note outside rather than changing octave twice in a phrase', () => {
    const notes = [n(60, 0), n(77, 0.5), n(35, 1, 0.5), n(76, 1.5), n(74, 2)]
    const z = planZones(notes, { fromBeat: 0, toBeat: 3 }, 36, 49)
    expect(z).toHaveLength(1)
    expect(z[0].outside).toBe(1)
  })
  it('splits a wide passage into zones and puts the change in the widest gap', () => {
    // Low phrase, a held note, then a high phrase out of reach of the low window.
    const notes = [n(36, 0, 0.5), n(40, 0.5, 0.5), n(43, 1, 3), n(96, 4, 0.5), n(100, 4.5, 0.5), n(103, 5, 0.5)]
    const z = planZones(notes, { fromBeat: 0, toBeat: 6 }, 36, 49)
    expect(z.map((x) => x.setting)).toEqual([0, 2])
    expect(z[1].fromBeat).toBe(2.5) // halfway through the held note's gap
    expect(z[1].firstOnsetBeat).toBe(4)
    expect(z.every((x) => x.outside === 0)).toBe(true)
  })
})

describe('range tracker with expected zones', () => {
  it('accepts an expected octave change from the note itself, without asking for the lowest key', () => {
    const r = new RangeTracker(49, 36, 0)
    r.expected = [36, 48]
    expect(r.onNote(90)).toEqual({ kind: 'shifted', lowest: 48 })
    expect(r.lowest).toBe(48)
    expect(r.awaiting).toBe(false)
    expect(r.onNote(60)).toEqual({ kind: 'in-range' })
  })
  it('still asks to re-sync for an unexpected shift', () => {
    const r = new RangeTracker(49, 36, 0)
    r.expected = [36]
    expect(r.onNote(100).kind).toBe('out-of-range')
  })
})
