import { beatToSeconds, bpmAt } from '@/songs/load'
import type { Hand, Song } from '@/songs/types'
import { GRADING } from '@/grading/grading.config'
import type { RefNote } from '@/grading/types'

/** One tile. Times are ms from the section start at the practice tempo. */
export type ChartNote = {
  i: number
  id: string
  midi: number
  hand: Hand
  finger?: number
  start: number
  end: number
  /** Tap tiles: judged on press only. */
  tap: boolean
  /** Notes sharing a start time share a chord id (drawn joined, completed together). */
  chord: number
  measure: number
  label: string
  /** False when the key isn't on the keyboard at the current range: shown at the edge, not judged. */
  inRange: boolean
}

export type Chart = {
  songId: string
  title: string
  notes: ChartNote[]
  /** Only the judged notes, grouped by chord, in time order. */
  chords: ChartNote[][]
  bars: { t: number; measure: number; label: string }[]
  beats: number[]
  pedal: { start: number; end: number }[]
  endMs: number
  tempoPct: number
  targetBpm: number
  realBpm: number
  beatsPerBar: number
  section: { startMeasure: number; endMeasure: number }
  outOfRange: number
  /** ms per beat at the practice tempo, at the section start. */
  beatMs: number
}

export type ChartOptions = {
  tempoPct: number
  startMeasure: number
  endMeasure: number
  lowest: number
  count: number
}

export function measureLabel(song: Song, index: number): string {
  const m = song.measures[index - 1]
  if (!m) return String(index)
  return m.segment ? `${m.number}·${m.segment + 1}` : String(m.number)
}

/** Build the tiles for a section of a song at a practice tempo and keyboard range. */
export function buildChart(song: Song, o: ChartOptions): Chart {
  const first = song.measures[o.startMeasure - 1]
  const last = song.measures[o.endMeasure - 1]
  if (!first || !last) throw new Error('Section is outside the song')
  const startBeat = first.startBeat
  const endBeat = last.startBeat + last.durationBeats
  const scale = 100 / o.tempoPct
  const t0 = beatToSeconds(song, startBeat)
  const ms = (beat: number) => (beatToSeconds(song, beat) - t0) * 1000 * scale
  const hi = o.lowest + o.count - 1

  const inSection = song.notes
    .filter((n) => n.startBeat >= startBeat - 1e-6 && n.startBeat < endBeat - 1e-6)
    .sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)

  const notes: ChartNote[] = []
  let chord = -1
  let chordBeat = -Infinity
  for (const n of inSection) {
    if (Math.abs(n.startBeat - chordBeat) > 1e-4) {
      chord++
      chordBeat = n.startBeat
    }
    const m = song.measures[n.measure - 1]
    const beatIn = m ? n.startBeat - m.startBeat + 1 : 1
    notes.push({
      i: notes.length,
      id: n.id,
      midi: n.midi,
      hand: n.hand,
      finger: n.finger,
      start: ms(n.startBeat),
      end: ms(Math.min(n.startBeat + n.durationBeats, endBeat + 8)),
      tap: n.durationBeats < GRADING.tapMaxBeats - 1e-6,
      chord,
      measure: n.measure,
      label: `Measure ${measureLabel(song, n.measure)}, beat ${+beatIn.toFixed(2)}`,
      inRange: n.midi >= o.lowest && n.midi <= hi,
    })
  }

  const chordMap = new Map<number, ChartNote[]>()
  for (const n of notes) if (n.inRange) (chordMap.get(n.chord) ?? chordMap.set(n.chord, []).get(n.chord)!).push(n)

  const bars: Chart['bars'] = []
  const beats: number[] = []
  for (let i = o.startMeasure; i <= o.endMeasure; i++) {
    const m = song.measures[i - 1]
    bars.push({ t: ms(m.startBeat), measure: i, label: measureLabel(song, i) })
    for (let b = 1; b < m.durationBeats - 1e-6; b++) beats.push(ms(m.startBeat + b))
  }

  const pedal = song.pedal
    .filter((p) => p.endBeat > startBeat && p.startBeat < endBeat)
    .map((p) => ({ start: ms(Math.max(p.startBeat, startBeat)), end: ms(Math.min(p.endBeat, endBeat)) }))

  const realBpm = bpmAt(song, startBeat)
  return {
    songId: song.id,
    title: song.title,
    notes,
    chords: [...chordMap.values()],
    bars,
    beats,
    pedal,
    endMs: Math.max(ms(endBeat), ...notes.map((n) => n.end)),
    tempoPct: o.tempoPct,
    targetBpm: (realBpm * o.tempoPct) / 100,
    realBpm,
    beatsPerBar: first.timeSignature[0],
    section: { startMeasure: o.startMeasure, endMeasure: o.endMeasure },
    outOfRange: notes.filter((n) => !n.inRange).length,
    beatMs: (60000 / realBpm) * scale,
  }
}

/** The reference ("perfect playing") the report grades against: the judged notes. */
export const chartReference = (c: Chart): RefNote[] =>
  c.notes
    .filter((n) => n.inRange)
    .map((n) => ({ id: n.id, midi: n.midi, onMs: n.start, offMs: n.end, tap: n.tap, hand: n.hand, measure: n.measure, label: n.label }))
