import { describe, expect, it } from 'vitest'
import { isPedalDown, parseMidi } from '@/midi/messages'

describe('parseMidi', () => {
  it('parses note on with channel and timestamp', () => {
    expect(parseMidi([0x90, 60, 100], 12.5)).toEqual({ type: 'noteon', note: 60, velocity: 100, channel: 1, time: 12.5 })
    expect(parseMidi([0x93, 61, 1], 0)).toMatchObject({ type: 'noteon', channel: 4 })
  })
  it('treats note on with velocity 0 as note off', () => {
    expect(parseMidi([0x90, 60, 0], 0)).toMatchObject({ type: 'noteoff', note: 60 })
  })
  it('parses note off', () => {
    expect(parseMidi([0x80, 60, 64], 0)).toMatchObject({ type: 'noteoff', note: 60, velocity: 64 })
  })
  it('parses sustain and mod wheel CCs', () => {
    expect(parseMidi([0xb0, 64, 127], 0)).toMatchObject({ type: 'cc', controller: 64, value: 127 })
    expect(parseMidi([0xb0, 1, 30], 0)).toMatchObject({ type: 'cc', controller: 1, value: 30 })
  })
  it('parses pitch bend to -1..1', () => {
    expect(parseMidi([0xe0, 0, 64], 0)).toMatchObject({ type: 'pitchbend', value: 0 })
    expect(parseMidi([0xe0, 0x7f, 0x7f], 0)).toMatchObject({ value: 1 })
    expect(parseMidi([0xe0, 0, 0], 0)).toMatchObject({ value: -1 })
  })
  it('parses program change (MIDI Learn only)', () => {
    expect(parseMidi([0xc2, 5], 0)).toEqual({ type: 'program', program: 5, channel: 3, time: 0 })
  })
  it('ignores unsupported and short messages', () => {
    expect(parseMidi([0xd0, 5], 0)).toBeNull() // channel aftertouch
    expect(parseMidi([0xf8], 0)).toBeNull()
  })
  it('pedal threshold is 64', () => {
    expect(isPedalDown(63)).toBe(false)
    expect(isPedalDown(64)).toBe(true)
  })
})
