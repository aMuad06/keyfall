import { describe, expect, it } from 'vitest'
import { RangeTracker, RangeVotes } from '@/midi/range'

describe('RangeTracker', () => {
  it('starts awaiting calibration and takes the first valid lowest key', () => {
    const r = new RangeTracker(49, null, 0)
    expect(r.awaiting).toBe(true)
    expect(r.onNote(48)).toEqual({ kind: 'calibrated', lowest: 48 })
    expect(r.highest).toBe(96)
  })
  it('rejects a non-C lowest key when transpose is on', () => {
    const r = new RangeTracker(49, null, 0)
    const res = r.onNote(39)
    expect(res.kind).toBe('rejected')
    expect(r.awaiting).toBe(true)
  })
  it('accepts any pitch class without a constraint', () => {
    expect(new RangeTracker(88, null).onNote(21)).toEqual({ kind: 'calibrated', lowest: 21 })
  })
  it('flags notes outside the range and re-enters calibration', () => {
    const r = new RangeTracker(49, 36, 0)
    expect(r.onNote(36).kind).toBe('in-range')
    expect(r.onNote(84).kind).toBe('in-range')
    expect(r.onNote(85)).toEqual({ kind: 'out-of-range', note: 85 })
    expect(r.awaiting).toBe(true)
    expect(r.onNote(48)).toEqual({ kind: 'calibrated', lowest: 48 })
  })
  it('flags notes below the range', () => {
    const r = new RangeTracker(49, 36, 0)
    expect(r.onNote(35).kind).toBe('out-of-range')
  })
  it('rejects a lowest key whose range would exceed MIDI 127', () => {
    expect(new RangeTracker(49, null, 0).onNote(84).kind).toBe('rejected')
  })
})

describe('RangeVotes', () => {
  // Left hand octave C3+C4 drawn in a zone whose lowest key is C3 (48).
  const octave = [{ midi: 48, lowest: 48 }, { midi: 60, lowest: 48 }]
  it('settles on the zone when the drawn keys send the written notes', () => {
    const v = new RangeVotes()
    expect(v.push(48, octave)).toBeNull() // one press is not enough
    expect(v.push(60, octave)).toBe(48)
  })
  it('sees a keyboard an octave low even when one key of an octave sends a due note', () => {
    const v = new RangeVotes()
    v.push(36, octave)
    expect(v.push(48, octave)).toBe(36) // 48 is "right", but both presses fit C2 best
  })
  it('follows an octave change after a couple of presses', () => {
    const v = new RangeVotes()
    const low = [{ midi: 50, lowest: 36 }]
    v.push(50, low); v.push(50, low); v.push(50, low)
    const high = [{ midi: 76, lowest: 48 }]
    expect(v.push(76, high)).toBe(36) // 2 votes for 36 against 1
    expect(v.push(76, high)).toBe(48)
  })
  it('ignores presses that no due note explains', () => {
    const v = new RangeVotes()
    expect(v.push(61, octave)).toBeNull()
    expect(v.push(61, octave)).toBeNull()
  })
})
