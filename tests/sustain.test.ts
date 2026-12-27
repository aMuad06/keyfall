import { describe, expect, it } from 'vitest'
import { SustainTracker } from '@/audio/sustain'

describe('SustainTracker', () => {
  it('releases on key up without pedal', () => {
    const s = new SustainTracker()
    s.keyDown(60)
    expect(s.keyUp(60)).toBe(true)
  })
  it('keeps notes ringing under the pedal until it lifts', () => {
    const s = new SustainTracker()
    s.pedalDown()
    s.keyDown(60)
    s.keyDown(64)
    expect(s.keyUp(60)).toBe(false)
    expect(s.keyUp(64)).toBe(false)
    expect(s.pedalUp().sort()).toEqual([60, 64])
  })
  it('does not release keys still held when the pedal lifts', () => {
    const s = new SustainTracker()
    s.pedalDown()
    s.keyDown(60)
    s.keyDown(67)
    s.keyUp(60)
    expect(s.pedalUp()).toEqual([60])
    expect(s.keyUp(67)).toBe(true)
  })
  it('catches notes when the pedal goes down after the key', () => {
    const s = new SustainTracker()
    s.keyDown(60)
    s.pedalDown()
    expect(s.keyUp(60)).toBe(false)
    expect(s.pedalUp()).toEqual([60])
  })
  it('reports re-strikes of a ringing note', () => {
    const s = new SustainTracker()
    s.pedalDown()
    expect(s.keyDown(60)).toBe(false)
    s.keyUp(60)
    expect(s.keyDown(60)).toBe(true)
  })
  it('reset releases everything', () => {
    const s = new SustainTracker()
    s.pedalDown()
    s.keyDown(60)
    s.keyDown(62)
    expect(s.reset().sort()).toEqual([60, 62])
    expect(s.pedal).toBe(false)
  })
})
