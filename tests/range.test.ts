import { describe, expect, it } from 'vitest'
import { RangeTracker } from '@/midi/range'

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
