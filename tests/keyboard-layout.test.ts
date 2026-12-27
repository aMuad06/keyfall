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

describe('stage alignment (tiles sit exactly over their keys)', async () => {
  const { stageLayout, laneRect, tileRect } = await import('@/game/keyboard-layout')
  const sizes: [number, number][] = [[800, 500], [1024, 640], [1280, 800], [1439.5, 900], [1512, 945], [1920, 1080], [2560, 1440], [3024, 1890]]
  it.each(sizes)('every lane and tile matches its key at %s×%s', (w, h) => {
    const stage = stageLayout(w, h, 36, 49)
    // The drawn keyboard uses layoutKeys over the keys area, translated by keysX.
    const drawn = layoutKeys(36, 49, stage.keysW)
    expect(stage.keys).toHaveLength(49)
    for (const [i, k] of stage.keys.entries()) {
      const lane = laneRect(stage, k.midi)!
      expect(lane.x).toBe(drawn[i].x + stage.keysX)
      expect(lane.w).toBe(drawn[i].w)
      const tile = tileRect(stage, k.midi, 1000, 1500, 0, 0.3)!
      expect(tile.x).toBe(k.x)
      expect(tile.w).toBe(k.w)
    }
    // Keys fill the keys area exactly, between the control strip and the pedal lane.
    const whites = stage.keys.filter((k) => !k.black)
    expect(whites[0].x).toBe(stage.strip.w)
    expect(whites.at(-1)!.x + whites.at(-1)!.w).toBeCloseTo(stage.pedal.x, 6)
  })
  it('a tile touches the strike line exactly at its start time; height = duration', () => {
    const stage = stageLayout(1280, 800, 36, 49)
    const t = tileRect(stage, 60, 2000, 2750, 2000, 0.2)!
    expect(t.bottom).toBe(stage.strikeY)
    expect(t.h).toBeCloseTo(150)
    const earlier = tileRect(stage, 60, 2000, 2750, 1000, 0.2)!
    expect(stage.strikeY - earlier.bottom).toBeCloseTo(200)
  })
})
