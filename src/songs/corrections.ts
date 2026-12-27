import { parseFraction, parsePitch } from './pitch'
import type { Hand, Note, Song } from './types'

/**
 * Reproducible fixes on top of a parsed score (OMR mistakes, metadata). Kept as data in
 * corrections.json next to the source, never hand-edited into generated files.
 *
 * Positions: `measure` is the parsed measure index (1-based, as shown in Score Check) and
 * `beat` is the musician's count within it: 1 = downbeat, 2.5 = the "and" of beat 2,
 * in quarter notes. `midi` identifies the note at that position.
 */
export type Pos = { measure: number; beat: number }
export type NoteRef = Pos & { midi: number; hand?: Hand }

export type CorrectionOp =
  | ({ op: 'remove'; reason?: string } & NoteRef)
  | ({ op: 'add'; midi: number; duration: number; hand: Hand; finger?: Note['finger']; reason?: string } & Pos)
  | ({
      op: 'change'
      set: { midi?: number; beat?: number; duration?: number; hand?: Hand; finger?: Note['finger'] }
      reason?: string
    } & NoteRef)
  /** Transpose every note starting in [from, to] (inclusive), e.g. a missed or misread 8va. */
  | { op: 'shift'; from: Pos; to: Pos; semitones: number; hand?: Hand; reason?: string }
  | ({ op: 'tempo'; bpm: number; reason?: string } & Pos)
  /** Delete every note starting in measures [from, to] (inclusive), e.g. before re-transcribing. */
  | { op: 'clear'; from: number; to: number; hand?: Hand; reason?: string }
  /**
   * Set a measure's length in beats (unmetered cadenzas). Everything after it moves by the
   * difference: later measures, notes, pedal and tempo changes. Put it before ops that
   * address later measures.
   */
  | { op: 'length'; measure: number; beats: number | string; reason?: string }
  /**
   * A readable sequence of notes, written as printed: "C#6", "Bb4", chords "A3+C#4+E#4",
   * rests "r", and an optional ":<beats>" suffix that overrides both the step and the
   * length for that token ("Ab4:1/4"). `step` and `duration` accept fractions ("16/7").
   */
  | ({
      op: 'run'
      hand: Hand
      step: number | string
      duration?: number | string
      notes: string[]
      reason?: string
    } & Pos)
  /**
   * A doubtful reading for the reviewer; changes nothing by itself. Shown on the measure in
   * Score Check and walked by the Review queue, which can switch to `alternative` (its ops
   * then apply right here, as if written in place).
   */
  | FlagOp

export type FlagOp = {
  op: 'flag'
  /** Stable key for the reviewer's decision (review.json); defaults to "m<measure>". */
  id?: string
  measure: number
  note: string
  /** The reading the chart uses, and why it's uncertain. */
  reading?: string
  uncertain?: string
  alternative?: { description: string; ops: CorrectionOp[] }
}
/** The reviewer's decision on a flag: keep the chart's reading or switch to the alternative. */
export type FlagChoice = 'approved' | 'alternative'

export const flagId = (f: FlagOp) => f.id ?? `m${f.measure}`

/** The op list with each flag followed by its alternative's ops when the reviewer chose it. */
export function expandFlags(ops: CorrectionOp[], choices: Record<string, FlagChoice> = {}): CorrectionOp[] {
  return ops.flatMap((op) => (op.op === 'flag' && op.alternative && choices[flagId(op)] === 'alternative' ? [op, ...op.alternative.ops] : [op]))
}

export type Corrections = {
  version: 1
  /** Applied while parsing, before note-level ops. */
  parse?: { ignoreOctaveShifts?: { measure: number; staff: number; reason?: string }[] }
  meta?: Partial<Pick<Song, 'title' | 'composer' | 'arranger' | 'keySignature' | 'sections'>>
  /** Printed measure numbers for runs of parsed measures (e.g. a cadenza split across systems). */
  measureNumbers?: { from: number; to: number; number: number }[]
  ops: CorrectionOp[]
}

export type AppliedOp = { op: CorrectionOp; ok: boolean; message?: string }

const EPS = 1e-3

export function applyCorrections(
  input: Song,
  c: Corrections,
  choices: Record<string, FlagChoice> = {},
): { song: Song; results: AppliedOp[] } {
  const song: Song = structuredClone(input)
  const results: AppliedOp[] = []
  let added = 0

  if (c.meta) Object.assign(song, c.meta)

  // Printed numbers: segments within one printed measure are numbered 0, 1, 2...
  for (const r of c.measureNumbers ?? []) {
    for (let i = r.from; i <= r.to; i++) {
      const m = song.measures[i - 1]
      if (m) Object.assign(m, { number: r.number, segment: i - r.from })
    }
  }
  // Measures after a renumbered run continue from it.
  for (let i = 1; i < song.measures.length; i++) {
    const prev = song.measures[i - 1]
    const cur = song.measures[i]
    const explicit = (c.measureNumbers ?? []).some((r) => cur.index >= r.from && cur.index <= r.to)
    if (!explicit) Object.assign(cur, { number: prev.number + 1, segment: 0 })
  }

  const absBeat = (p: Pos): number | null => {
    const m = song.measures[p.measure - 1]
    return m ? m.startBeat + (p.beat - 1) : null
  }
  const findNote = (r: NoteRef) => {
    const t = absBeat(r)
    if (t === null) return { error: `measure ${r.measure} does not exist` }
    const matches = song.notes.filter(
      (n) => Math.abs(n.startBeat - t) < EPS && n.midi === r.midi && (!r.hand || n.hand === r.hand),
    )
    if (matches.length === 0) return { error: `no note ${r.midi} at measure ${r.measure} beat ${r.beat}` }
    if (matches.length > 1) return { error: `${matches.length} notes ${r.midi} at measure ${r.measure} beat ${r.beat}; add hand` }
    return { note: matches[0] }
  }
  const measureOf = (beat: number) => {
    const m = song.measures.findLast((m) => m.startBeat <= beat + EPS)
    return m ? m.index : 1
  }

  for (const op of expandFlags(c.ops, choices)) {
    switch (op.op) {
      case 'remove': {
        const f = findNote(op)
        if (f.note) song.notes = song.notes.filter((n) => n !== f.note)
        results.push({ op, ok: !!f.note, message: f.error })
        break
      }
      case 'add': {
        const t = absBeat(op)
        if (t === null) {
          results.push({ op, ok: false, message: `measure ${op.measure} does not exist` })
          break
        }
        const n: Note = {
          id: `c${++added}`,
          midi: op.midi,
          startBeat: t,
          durationBeats: op.duration,
          hand: op.hand,
          voice: 1,
          measure: op.measure,
          staff: op.hand === 'R' ? 1 : 2,
        }
        if (op.finger) n.finger = op.finger
        song.notes.push(n)
        results.push({ op, ok: true })
        break
      }
      case 'change': {
        const f = findNote(op)
        if (f.note) {
          const { set } = op
          if (set.midi !== undefined) f.note.midi = set.midi
          if (set.duration !== undefined) f.note.durationBeats = set.duration
          if (set.hand) f.note.hand = set.hand
          if (set.finger) f.note.finger = set.finger
          if (set.beat !== undefined) {
            f.note.startBeat = absBeat({ measure: op.measure, beat: set.beat })!
            f.note.measure = measureOf(f.note.startBeat)
          }
        }
        results.push({ op, ok: !!f.note, message: f.error })
        break
      }
      case 'shift': {
        const a = absBeat(op.from)
        const b = absBeat(op.to)
        if (a === null || b === null) {
          results.push({ op, ok: false, message: 'shift range is outside the score' })
          break
        }
        const hit = song.notes.filter(
          (n) => n.startBeat >= a - EPS && n.startBeat <= b + EPS && (!op.hand || n.hand === op.hand),
        )
        for (const n of hit) n.midi += op.semitones
        results.push({ op, ok: hit.length > 0, message: hit.length ? `${hit.length} notes` : 'no notes in range' })
        break
      }
      case 'tempo': {
        const t = absBeat(op)
        if (t === null) {
          results.push({ op, ok: false, message: `measure ${op.measure} does not exist` })
          break
        }
        song.tempoMap = song.tempoMap.filter((e) => Math.abs(e.beat - t) > EPS)
        song.tempoMap.push({ beat: t, bpm: op.bpm })
        song.tempoMap.sort((x, y) => x.beat - y.beat)
        song.warnings = song.warnings.filter((w) => !w.startsWith('No tempo marking'))
        results.push({ op, ok: true })
        break
      }
      case 'clear': {
        const a = song.measures[op.from - 1]
        const b = song.measures[op.to - 1]
        if (!a || !b) {
          results.push({ op, ok: false, message: 'clear range is outside the score' })
          break
        }
        const end = b.startBeat + b.durationBeats
        const before = song.notes.length
        song.notes = song.notes.filter(
          (n) => !(n.startBeat >= a.startBeat - EPS && n.startBeat < end - EPS && (!op.hand || n.hand === op.hand)),
        )
        results.push({ op, ok: true, message: `${before - song.notes.length} notes` })
        break
      }
      case 'length': {
        const m = song.measures[op.measure - 1]
        const beats = parseFraction(op.beats)
        if (!m || beats === null || beats <= 0) {
          results.push({ op, ok: false, message: !m ? `measure ${op.measure} does not exist` : 'bad length' })
          break
        }
        const oldEnd = m.startBeat + m.durationBeats
        const delta = beats - m.durationBeats
        const move = (b: number) => (b >= oldEnd - EPS ? b + delta : b)
        m.durationBeats = beats
        for (const later of song.measures.slice(op.measure)) later.startBeat += delta
        for (const n of song.notes) n.startBeat = move(n.startBeat)
        for (const p of song.pedal) {
          p.startBeat = move(p.startBeat)
          p.endBeat = move(p.endBeat)
        }
        for (const t of song.tempoMap) t.beat = move(t.beat)
        results.push({ op, ok: true })
        break
      }
      case 'run': {
        const t0 = absBeat(op)
        const step = parseFraction(op.step)
        const dur = op.duration === undefined ? step : parseFraction(op.duration)
        if (t0 === null || step === null || dur === null) {
          results.push({ op, ok: false, message: t0 === null ? `measure ${op.measure} does not exist` : 'bad step or duration' })
          break
        }
        const pending: Note[] = []
        let t = t0
        let error: string | undefined
        for (const token of op.notes) {
          const [body, suffix] = token.split(':')
          const own = suffix === undefined ? null : parseFraction(suffix)
          if (suffix !== undefined && own === null) {
            error = `bad length in "${token}"`
            break
          }
          if (body.trim().toLowerCase() !== 'r') {
            for (const name of body.split('+')) {
              const midi = parsePitch(name)
              if (midi === null) {
                error = `cannot read pitch "${name}"`
                break
              }
              pending.push({
                id: '', midi, startBeat: t, durationBeats: own ?? dur, hand: op.hand, voice: 1,
                measure: measureOf(t), staff: op.hand === 'R' ? 1 : 2,
              })
            }
            if (error) break
          }
          t += own ?? step
        }
        if (error) {
          results.push({ op, ok: false, message: error })
          break
        }
        for (const n of pending) {
          n.id = `c${++added}`
          song.notes.push(n)
        }
        results.push({ op, ok: true, message: `${pending.length} notes` })
        break
      }
      case 'flag':
        results.push({ op, ok: true })
        break
    }
  }

  song.notes.sort((x, y) => x.startBeat - y.startBeat || x.midi - y.midi)
  return { song, results }
}
