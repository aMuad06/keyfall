import { describe, expect, it } from 'vitest'
import { beatToSeconds, bpmAt } from '@/songs/load'
import type { Song } from '@/songs/types'

const song = (tempoMap: Song['tempoMap']) => ({ tempoMap }) as Song

describe('tempo map', () => {
  it('converts beats to seconds at a constant tempo', () => {
    expect(beatToSeconds(song([{ beat: 0, bpm: 80 }]), 3)).toBeCloseTo(2.25)
  })
  it('integrates tempo changes', () => {
    const s = song([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }])
    expect(beatToSeconds(s, 4)).toBeCloseTo(4)
    expect(beatToSeconds(s, 6)).toBeCloseTo(5)
    expect(bpmAt(s, 5)).toBe(120)
  })
})
