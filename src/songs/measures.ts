import type { Song } from './types'

/**
 * Measure numbering. Internally a measure is its 1-based position in the parsed file (corrections,
 * parts, attempts and saved progress all use that, so they stay stable). Everything the player
 * sees uses the printed number instead. The unmetered cadenza is one printed measure split into
 * segments for the chart, shown as "36·1", "36·2"…
 */
export function measureLabel(song: Song, index: number): string {
  const m = song.measures[index - 1]
  if (!m) return String(index)
  return segmentCount(song, m.number) > 1 ? `${m.number}·${m.segment + 1}` : String(m.number)
}

function segmentCount(song: Song, printed: number): number {
  return song.measures.filter((m) => m.number === printed).length
}

/** "m. 12" or "mm. 12–16" in printed numbers. */
export function measureRange(song: Song, from: number, to: number): string {
  return from === to ? `m. ${measureLabel(song, from)}` : `mm. ${measureLabel(song, from)}–${measureLabel(song, to)}`
}
