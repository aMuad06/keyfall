import type { Song } from './types'

/** Seconds per beat at a given beat, from the tempo map. */
export function bpmAt(song: Song, beat: number): number {
  let bpm = song.tempoMap[0]?.bpm ?? 120
  for (const t of song.tempoMap) if (t.beat <= beat + 1e-6) bpm = t.bpm
  return bpm
}

/** Beat -> seconds from the song start, integrating the tempo map. */
export function beatToSeconds(song: Song, beat: number): number {
  let secs = 0
  let at = 0
  const map = song.tempoMap.length ? song.tempoMap : [{ beat: 0, bpm: 120 }]
  for (let i = 0; i < map.length; i++) {
    const start = Math.max(map[i].beat, at)
    const end = i + 1 < map.length ? Math.min(map[i + 1].beat, beat) : beat
    if (end > start) secs += ((end - start) * 60) / map[i].bpm
    at = Math.max(at, end)
    if (at >= beat) break
  }
  return secs
}
