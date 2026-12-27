import { describe, expect, it } from 'vitest'
import { isBlack, keyAt, layoutKeys, noteName } from '@/game/keyboard-layout'

describe('keyboard layout', () => {
  it('a 49-key C-to-C keyboard has 29 white and 20 black keys', () => {
    const keys = layoutKeys(36, 49, 2900)
    expect(keys.filter((k) => !k.black)).toHaveLength(29)
    expect(keys.filter((k) => k.black)).toHaveLength(20)
    expect(keys.filter((k) => !k.black).every((k) => k.w === 100)).toBe(true)
    expect(keys.at(-1)).toMatchObject({ midi: 84, x: 2800 })
  })
  it('black keys sit across white-key boundaries', () => {
    const keys = layoutKeys(36, 49, 2900)
    const cs = keys.find((k) => k.midi === 37)!
    expect(cs.x).toBeLessThan(100)
    expect(cs.x + cs.w).toBeGreaterThan(100)
  })
  it('hit-tests black keys above white keys', () => {
    const keys = layoutKeys(36, 49, 2900)
    expect(keyAt(keys, 95, 10, 100)?.midi).toBe(37) // upper area over C♯
    expect(keyAt(keys, 95, 90, 100)?.midi).toBe(36) // lower area is the white key
    expect(keyAt(keys, 150, 10, 100)?.midi).toBe(38) // gap between C♯ and D♯ is D
  })
  it('names notes with octave numbers (middle C = C4)', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(61)).toBe('C♯4')
    expect(isBlack(61)).toBe(true)
    expect(isBlack(64)).toBe(false)
  })
})
