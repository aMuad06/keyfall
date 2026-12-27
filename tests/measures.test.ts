import { describe, expect, it } from 'vitest'
import { measureLabel, measureRange } from '@/songs/measures'
import { realSong } from './helpers/song'

describe('printed measure numbers', () => {
  const song = realSong()
  it('ordinary measures show their printed number', () => {
    expect(measureLabel(song, 1)).toBe('1')
    expect(measureLabel(song, 35)).toBe('35')
  })
  it('the unmetered cadenza (printed 36–38) is shown as segments, never as internal positions', () => {
    expect(song.measures.length).toBe(46)
    expect(measureLabel(song, 36)).toBe('36·1')
    expect(measureLabel(song, 41)).toBe('36·6')
    expect(measureLabel(song, 42)).toBe('37·1')
    expect(measureLabel(song, 46)).toBe('38·2')
    const printed = new Set(song.measures.map((m) => m.number))
    expect(Math.max(...printed)).toBe(38)
  })
  it('ranges', () => {
    expect(measureRange(song, 3, 3)).toBe('m. 3')
    expect(measureRange(song, 33, 46)).toBe('mm. 33–38·2')
  })
})
