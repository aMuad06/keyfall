import { Midi } from '@tonejs/midi'
import { mergeUnisons, resolveKeyOverlaps } from './musicxml'
import type { Hand, Measure, Note, Song } from './types'

export type MidiImportOptions = {
  id: string
  sourceFile: string
  /** Title when the file has none (usually the file name). */
  fallbackTitle?: string
  /**
   * Single-track files: notes at or above this MIDI number go to the right hand. Files with two
   * or more note tracks use the tracks instead (the higher one is the right hand).
   */
  splitAt?: number
}

export const DEFAULT_SPLIT = 60 // middle C

const MAJOR = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
const MINOR = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']
/** Timing in a performed (unquantized) file is kept, only rounded to a 1/96 beat grid. */
const GRID = 96
const snap = (beats: number) => Math.round(beats * GRID) / GRID
const round = (x: number) => Math.round(x * 10000) / 10000

/** How the hands were assigned, for Score Check to explain and offer the split control. */
export type HandSource = { kind: 'tracks'; right: string; left: string } | { kind: 'split'; at: number }

export function midiHandSource(bytes: ArrayBuffer | Uint8Array): HandSource {
  return assignHands(new Midi(bytes), DEFAULT_SPLIT).source
}

function assignHands(midi: Midi, splitAt: number) {
  const tracks = midi.tracks.filter((t) => t.notes.length && t.instrument.percussion !== true)
  if (tracks.length >= 2) {
    // The two busiest tracks are the hands; the one with the higher average pitch is the right.
    const top = [...tracks].sort((a, b) => b.notes.length - a.notes.length).slice(0, 2)
    const avg = (t: (typeof tracks)[number]) => t.notes.reduce((s, n) => s + n.midi, 0) / t.notes.length
    const [r, l] = avg(top[0]) >= avg(top[1]) ? top : [top[1], top[0]]
    const name = (t: (typeof tracks)[number], i: number) => t.name || `Track ${midi.tracks.indexOf(t) + 1 || i}`
    return {
      source: { kind: 'tracks', right: name(r, 1), left: name(l, 2) } as HandSource,
      handOf: (t: (typeof tracks)[number], _midi: number): Hand | null => (t === r ? 'R' : t === l ? 'L' : null),
      tracks,
    }
  }
  return {
    source: { kind: 'split', at: splitAt } as HandSource,
    handOf: (_t: (typeof tracks)[number], m: number): Hand => (m >= splitAt ? 'R' : 'L'),
    tracks,
  }
}

/**
 * Standard MIDI file to Song. Beats are quarter notes (ticks / PPQ). Measures come from the
 * file's time signatures; tempo, key signature and sustain pedal (CC64) are kept. Notes are
 * never invented or moved between octaves.
 */
export function parseMidi(bytes: ArrayBuffer | Uint8Array, opts: MidiImportOptions): Song {
  const midi = new Midi(bytes)
  const ppq = midi.header.ppq || 480
  const beat = (ticks: number) => snap(ticks / ppq)
  const warnings: string[] = []
  const { source, handOf, tracks } = assignHands(midi, opts.splitAt ?? DEFAULT_SPLIT)
  if (!tracks.length) throw new Error('This MIDI file has no notes.')
  if (source.kind === 'split') warnings.push(`One track: the right hand plays ${pitchName(source.at)} and up, the left hand everything below. Move the split if that's wrong.`)
  else warnings.push(`Right hand from “${source.right}”, left hand from “${source.left}”.`)
  const extra = tracks.length - (source.kind === 'tracks' ? 2 : 1)
  if (extra > 0) warnings.push(`Ignored ${extra} other track(s).`)

  // Notes.
  const notes: Note[] = []
  let i = 0
  for (const t of tracks) {
    for (const n of t.notes) {
      const hand = handOf(t, n.midi)
      if (!hand) continue
      const start = beat(n.ticks)
      const dur = Math.max(1 / GRID, beat(n.ticks + n.durationTicks) - start)
      notes.push({ id: `n${i++}`, midi: n.midi, startBeat: start, durationBeats: dur, hand, voice: 1, measure: 0, staff: hand === 'R' ? 1 : 2, velocityHint: Math.round(n.velocity * 127) })
    }
  }
  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)
  const lastBeat = Math.max(...notes.map((n) => n.startBeat + n.durationBeats))

  // Measures from the time signatures.
  const sigs = (midi.header.timeSignatures.length ? midi.header.timeSignatures : [{ ticks: 0, timeSignature: [4, 4] }])
    .map((s) => ({ beat: beat(s.ticks), ts: [s.timeSignature[0], s.timeSignature[1]] as [number, number] }))
    .sort((a, b) => a.beat - b.beat)
  if (!midi.header.timeSignatures.length) warnings.push('No time signature in the file; using 4/4.')
  const measures: Measure[] = []
  let at = 0
  while (at < lastBeat - 1e-6 || measures.length === 0) {
    const sig = [...sigs].reverse().find((s) => s.beat <= at + 1e-6) ?? sigs[0]
    const len = (sig.ts[0] * 4) / sig.ts[1]
    measures.push({ index: measures.length + 1, startBeat: round(at), durationBeats: len, number: measures.length + 1, segment: 0, timeSignature: sig.ts })
    at += len
  }
  const measureOf = (b: number) => {
    let lo = 0
    let hi = measures.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (measures[mid].startBeat <= b + 1e-6) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
  for (const n of notes) n.measure = measureOf(n.startBeat)

  const merged = mergeUnisons(notes)
  const keyed = resolveKeyOverlaps(merged.notes)
  if (merged.removed) warnings.push(`Merged ${merged.removed} doubled note(s).`)
  if (keyed.shortened) warnings.push(`Shortened ${keyed.shortened} held note(s) so the same key can be struck again.`)

  // Tempo.
  const tempoMap: Song['tempoMap'] = []
  for (const t of midi.header.tempos) {
    const b = beat(t.ticks)
    const bpm = Math.round(t.bpm * 100) / 100
    if (tempoMap.at(-1)?.beat === b) tempoMap[tempoMap.length - 1].bpm = bpm
    else if (tempoMap.at(-1)?.bpm !== bpm) tempoMap.push({ beat: b, bpm })
  }
  if (!tempoMap.length || tempoMap[0].beat > 0) tempoMap.unshift({ beat: 0, bpm: tempoMap[0]?.bpm ?? 120 })
  if (!midi.header.tempos.length) warnings.push('No tempo in the file; using ♩ = 120.')
  if (tempoMap.length > 12) warnings.push(`The tempo changes ${tempoMap.length} times: this looks like a recorded performance, so measures may not line up with the printed score.`)

  // Sustain pedal (CC64 ≥ 64 is down), from any track.
  const pedal: Song['pedal'] = []
  const cc = midi.tracks.flatMap((t) => t.controlChanges[64] ?? []).sort((a, b) => a.ticks - b.ticks)
  let down: number | null = null
  for (const c of cc) {
    const b = beat(c.ticks)
    if (c.value >= 0.5 && down === null) down = b
    else if (c.value < 0.5 && down !== null) {
      if (b > down) pedal.push({ startBeat: down, endBeat: b })
      down = null
    }
  }
  if (down !== null) pedal.push({ startBeat: down, endBeat: round(lastBeat) })

  const ks = midi.header.keySignatures[0]
  const keySignature = ks ? keyName(ks.key, ks.scale) : 'C major'

  return {
    id: opts.id,
    title: midi.header.name?.trim() || opts.fallbackTitle || 'Untitled',
    composer: '',
    source: { kind: 'midi', file: opts.sourceFile },
    timeSignature: measures[0].timeSignature,
    tempoMap,
    keySignature,
    measures,
    notes: keyed.notes,
    pedal,
    sections: [],
    warnings,
  }
}

/** @tonejs/midi gives the key as a letter name ("Bb", "F#"); render it like the MusicXML parser. */
function keyName(key: string, scale: string): string {
  const pretty = key.replace('b', '♭').replace('#', '♯')
  const list = scale === 'minor' ? MINOR : MAJOR
  return `${list.includes(pretty) ? pretty : key} ${scale === 'minor' ? 'minor' : 'major'}`
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const pitchName = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`
