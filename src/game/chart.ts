import { beatToSeconds, bpmAt } from '@/songs/tempo'
import type { Hand, Song } from '@/songs/types'
import { GRADING } from '@/grading/grading.config'
import { judging } from '@/grading/judging'
import type { RefNote } from '@/grading/types'
import { lowestFor, planZones, settingFor } from '@/songs/zones'

/** Which hands a run plays. The other hand's notes are shown faintly and never judged. */
export type HandSel = 'both' | 'R' | 'L'
export const handsOf = (h: HandSel): Hand[] => (h === 'both' ? ['L', 'R'] : [h])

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
  /** Beat within its measure, 1-based. */
  beat: number
  label: string
  /** False when the key isn't on the keyboard in its range zone: shown at the edge, not judged. */
  inRange: boolean
  /** False for the hand that isn't being practised (one-hand runs). */
  active: boolean
  /** inRange && active: the notes the judge and the report count. */
  judged: boolean
  /** Lowest key of this note's range zone: its lane is key (midi - lowest) of the keyboard. */
  lowest: number
}

/** A stretch of the run at one octave setting (ms at the practice tempo). */
export type ChartZone = { start: number; end: number; firstOnset: number; lowest: number; setting: number; outside: number }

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
  section: { startMeasure: number; endMeasure: number; fromBeat?: number; toBeat?: number }
  hands: HandSel
  /** Range zones in time order; one zone when the run fits a single octave setting. */
  zones: ChartZone[]
  /** Judged-hand notes that don't fit their zone (shown at the edge, unscored). */
  outOfRange: number
  /** ms per beat at the practice tempo, at the section start. */
  beatMs: number
}

export type ChartOptions = {
  tempoPct: number
  startMeasure: number
  endMeasure: number
  /** Sub-measure bounds in song beats (cadenza runs); default: the measures' own bounds. */
  fromBeat?: number
  toBeat?: number
  hands?: HandSel
  /**
   * Keyboard range: a fixed lowest key, or automatic range zones (octave changes placed at
   * rests and held notes). `lowest` alone is shorthand for a fixed range.
   */
  octave?: { kind: 'fixed'; lowest: number } | { kind: 'zones'; prefer?: number }
  lowest?: number
  /** Lowest key at octave 0 (the device profile's default) and the number of keys. */
  base?: number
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
  const startBeat = o.fromBeat ?? first.startBeat
  const endBeat = o.toBeat ?? last.startBeat + last.durationBeats
  const scale = 100 / o.tempoPct
  const t0 = beatToSeconds(song, startBeat)
  const ms = (beat: number) => (beatToSeconds(song, beat) - t0) * 1000 * scale
  const hands = o.hands ?? 'both'
  const activeHands = handsOf(hands)
  const base = o.base ?? 36

  const inSection = song.notes
    .filter((n) => n.startBeat >= startBeat - 1e-6 && n.startBeat < endBeat - 1e-6)
    .sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)

  // Range zones are planned on the hands being played.
  const octave = o.octave ?? { kind: 'fixed' as const, lowest: o.lowest ?? base }
  const zones =
    octave.kind === 'fixed'
      ? [{ fromBeat: startBeat, toBeat: endBeat, setting: settingFor(octave.lowest, base), lowest: octave.lowest, outside: 0, firstOnsetBeat: startBeat }]
      : planZones(
          inSection.filter((n) => activeHands.includes(n.hand)),
          { fromBeat: startBeat, toBeat: endBeat },
          base,
          o.count,
          { prefer: octave.prefer },
        )
  const zoneFor = (beat: number) => zones.find((z) => beat < z.toBeat - 1e-6) ?? zones[zones.length - 1]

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
    const zone = zoneFor(n.startBeat)
    const inRange = n.midi >= zone.lowest && n.midi <= zone.lowest + o.count - 1
    const active = activeHands.includes(n.hand)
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
      beat: +beatIn.toFixed(3),
      label: `Measure ${measureLabel(song, n.measure)}, beat ${+beatIn.toFixed(2)}`,
      inRange,
      active,
      judged: inRange && active && !(n.ornament && judging().ornaments === 'lenient'),
      lowest: zone.lowest,
    })
  }

  const chordMap = new Map<number, ChartNote[]>()
  for (const n of notes) if (n.judged) (chordMap.get(n.chord) ?? chordMap.set(n.chord, []).get(n.chord)!).push(n)

  const bars: Chart['bars'] = []
  const beats: number[] = []
  for (let i = o.startMeasure; i <= o.endMeasure; i++) {
    const m = song.measures[i - 1]
    if (m.startBeat >= startBeat - 1e-6) bars.push({ t: ms(m.startBeat), measure: i, label: measureLabel(song, i) })
    else bars.push({ t: 0, measure: i, label: measureLabel(song, i) })
    for (let b = 1; b < m.durationBeats - 1e-6; b++) {
      const beat = m.startBeat + b
      if (beat > startBeat + 1e-6 && beat < endBeat - 1e-6) beats.push(ms(beat))
    }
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
    section: {
      startMeasure: o.startMeasure,
      endMeasure: o.endMeasure,
      ...(o.fromBeat !== undefined || o.toBeat !== undefined ? { fromBeat: startBeat, toBeat: endBeat } : {}),
    },
    hands,
    zones: zones.map((z) => ({
      start: ms(z.fromBeat),
      end: ms(z.toBeat),
      firstOnset: ms(z.firstOnsetBeat),
      lowest: z.lowest,
      setting: z.setting,
      outside: z.outside,
    })),
    outOfRange: notes.filter((n) => n.active && !n.inRange).length,
    beatMs: (60000 / realBpm) * scale,
  }
}

/** The reference ("perfect playing") the report grades against: the judged notes. */
export const chartReference = (c: Chart): RefNote[] =>
  c.notes
    .filter((n) => n.judged)
    .map((n) => ({ id: n.id, midi: n.midi, onMs: n.start, offMs: n.end, tap: n.tap, hand: n.hand, measure: n.measure, label: n.label }))

/** The range zone in effect at song time t. */
export function zoneAt(c: Chart, t: number): ChartZone {
  for (const z of c.zones) if (t < z.end) return z
  return c.zones[c.zones.length - 1]
}

/** Lowest key for a setting, re-exported for screens that only import the chart. */
export { lowestFor }
