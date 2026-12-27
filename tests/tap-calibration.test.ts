import { describe, expect, it } from 'vitest'
import { analyzeTaps } from '@/midi/tap-calibration'
import { correctedTime } from '@/midi/timing'

const beats = Array.from({ length: 16 }, (_, i) => 1000 + i * 600)

describe('analyzeTaps', () => {
  it('finds a consistent late offset', () => {
    const taps = beats.map((b, i) => b + 30 + (i % 2 ? 4 : -4))
    const r = analyzeTaps(beats, taps, 600)
    expect(r.valid).toBe(16)
    expect(r.medianMs).toBe(30)
    expect(r.spreadMs).toBe(4)
    expect(r.ok).toBe(true)
  })
  it('handles early taps', () => {
    const r = analyzeTaps(beats, beats.map((b) => b - 25), 600)
    expect(r.medianMs).toBe(-25)
  })
  it('ignores taps far from any beat and missed beats', () => {
    const taps = beats.slice(0, 12).map((b) => b + 20)
    taps.push(beats[13] + 300) // halfway between beats: rejected
    const r = analyzeTaps(beats, taps, 600)
    expect(r.valid).toBe(12)
    expect(r.offsets[13]).toBeNull()
    expect(r.medianMs).toBe(20)
  })
  it('counts a double tap only once', () => {
    const r = analyzeTaps(beats.slice(0, 2), [1010, 1015, 1612], 600)
    expect(r.offsets).toEqual([10, 12])
  })
  it('is robust to a stray outlier', () => {
    const taps = beats.map((b) => b + 15)
    taps[3] = beats[3] + 200
    expect(analyzeTaps(beats, taps, 600).medianMs).toBe(15)
  })
  it('fails with too few taps', () => {
    expect(analyzeTaps(beats, beats.slice(0, 5), 600).ok).toBe(false)
  })
})

describe('correctedTime', () => {
  it('removes the input offset', () => {
    expect(correctedTime(1030, 30)).toBe(1000)
    expect(correctedTime(980, -20)).toBe(1000)
  })
})
