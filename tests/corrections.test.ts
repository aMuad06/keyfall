import { describe, expect, it } from 'vitest'
import { applyCorrections, type Corrections } from '@/songs/corrections'
import type { Song } from '@/songs/types'

const base = (): Song => ({
  id: 's', title: 'OMR title', composer: '', source: { kind: 'pdf', file: 'x.pdf' },
  timeSignature: [3, 4], tempoMap: [{ beat: 0, bpm: 120 }], keySignature: 'A major',
  measures: [0, 1, 2, 3].map((i) => ({ index: i + 1, startBeat: i * 3, durationBeats: 3, number: i + 1, segment: 0, timeSignature: [3, 4] as [number, number] })),
  notes: [
    { id: 'a', midi: 60, startBeat: 0, durationBeats: 1, hand: 'R', voice: 1, measure: 1, staff: 1 },
    { id: 'b', midi: 64, startBeat: 1.5, durationBeats: 0.5, hand: 'R', voice: 1, measure: 1, staff: 1 },
    { id: 'c', midi: 45, startBeat: 3, durationBeats: 3, hand: 'L', voice: 1, measure: 2, staff: 2 },
    { id: 'd', midi: 76, startBeat: 6, durationBeats: 1, hand: 'R', voice: 1, measure: 3, staff: 1 },
  ],
  pedal: [], sections: [], warnings: ['No tempo marking found; using ♩ = 120 until corrected.'],
})
const run = (ops: Corrections['ops'], extra: Partial<Corrections> = {}) => applyCorrections(base(), { version: 1, ops, ...extra })

describe('applyCorrections', () => {
  it('removes, changes and adds notes using musician beat counts', () => {
    const { song, results } = run([
      { op: 'remove', measure: 1, beat: 2.5, midi: 64 },
      { op: 'change', measure: 1, beat: 1, midi: 60, set: { midi: 61, duration: 2 } },
      { op: 'add', measure: 2, beat: 3, midi: 57, duration: 1, hand: 'L' },
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    expect(song.notes.map((n) => [n.midi, n.startBeat, n.durationBeats])).toEqual([
      [61, 0, 2], [45, 3, 3], [57, 5, 1], [76, 6, 1],
    ])
  })
  it('moves a note to a new beat and updates its measure', () => {
    const { song } = run([{ op: 'change', measure: 1, beat: 2.5, midi: 64, set: { beat: 4 } }])
    expect(song.notes.find((n) => n.id === 'b')).toMatchObject({ startBeat: 3, measure: 2 })
  })
  it('reports ops that match nothing instead of ignoring them', () => {
    const { results } = run([{ op: 'remove', measure: 1, beat: 2, midi: 64 }, { op: 'remove', measure: 9, beat: 1, midi: 1 }])
    expect(results.map((r) => r.ok)).toEqual([false, false])
    expect(results[0].message).toMatch(/no note 64/)
  })
  it('shifts a range by hand (missed 8va)', () => {
    const { song, results } = run([{ op: 'shift', from: { measure: 1, beat: 1 }, to: { measure: 3, beat: 3 }, semitones: 12, hand: 'R' }])
    expect(song.notes.map((n) => n.midi)).toEqual([72, 76, 45, 88])
    expect(results[0].message).toBe('3 notes')
  })
  it('sets tempo and clears the default-tempo warning; applies metadata', () => {
    const { song } = run([{ op: 'tempo', measure: 1, beat: 1, bpm: 80 }], { meta: { title: 'Real title' } })
    expect(song.tempoMap).toEqual([{ beat: 0, bpm: 80 }])
    expect(song.warnings).toEqual([])
    expect(song.title).toBe('Real title')
  })
  it('renumbers measure runs and continues numbering after them', () => {
    const { song } = run([], { measureNumbers: [{ from: 2, to: 3, number: 2 }] })
    expect(song.measures.map((m) => [m.number, m.segment])).toEqual([[1, 0], [2, 0], [2, 1], [3, 0]])
  })
  it('does not mutate the input', () => {
    const input = base()
    applyCorrections(input, { version: 1, ops: [{ op: 'remove', measure: 1, beat: 1, midi: 60 }] })
    expect(input.notes).toHaveLength(4)
  })
})

import { applyXmlFixes } from '@/songs/load'
describe('applyXmlFixes', () => {
  it('removes only the listed octave-shift directions', () => {
    const xml = `<part><measure number="1"><direction><direction-type><octave-shift type="down"/></direction-type><staff>1</staff></direction><note/></measure>
<measure number="2"><direction><direction-type><octave-shift type="down"/></direction-type><staff>1</staff></direction></measure></part>`
    const out = applyXmlFixes(xml, { ignoreOctaveShifts: [{ measure: 1, staff: 1 }] })
    expect(out.match(/octave-shift/g)).toHaveLength(1)
    expect(out).toContain('<note/>')
  })
})

describe('cadenza ops', () => {
  it('parses printed pitch spellings', async () => {
    const { parsePitch, parseFraction } = await import('@/songs/pitch')
    expect(['C4', 'E#4', 'Fb4', 'Bb5', 'C#7', 'G##3', 'A♭4', 'B♯3', 'A0'].map(parsePitch)).toEqual([60, 65, 64, 82, 97, 57, 68, 60, 21])
    expect(parsePitch('H4')).toBeNull()
    expect(parseFraction('16/7')).toBeCloseTo(16 / 7)
    expect(parseFraction('0.5')).toBe(0.5)
  })
  it('clears measures, then lengthens one and moves everything after it', () => {
    const s = base()
    s.pedal = [{ startBeat: 3.5, endBeat: 7 }]
    s.tempoMap.push({ beat: 6, bpm: 60 })
    const { song, results } = applyCorrections(s, {
      version: 1,
      ops: [
        { op: 'clear', from: 2, to: 2 },
        { op: 'length', measure: 2, beats: 7 },
      ],
    })
    expect(results.map((r) => r.ok)).toEqual([true, true])
    expect(results[0].message).toBe('1 notes')
    expect(song.measures.map((m) => [m.startBeat, m.durationBeats])).toEqual([[0, 3], [3, 7], [10, 3], [13, 3]])
    expect(song.notes.find((n) => n.id === 'd')!.startBeat).toBe(10)
    expect(song.pedal).toEqual([{ startBeat: 3.5, endBeat: 11 }])
    expect(song.tempoMap.at(-1)).toEqual({ beat: 10, bpm: 60 })
  })
  it('writes runs with chords, rests, per-token lengths and tuplet steps', () => {
    const { song, results } = run([
      { op: 'clear', from: 2, to: 2 },
      { op: 'run', measure: 2, beat: 1, hand: 'L', step: 0.5, notes: ['A2+C#3', 'r', 'E#3:1/4', 'A3'] },
      { op: 'run', measure: 3, beat: 1, hand: 'R', step: '2/3', duration: '1/3', notes: ['C5', 'D5', 'E5'] },
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    const pick = (h: string) => song.notes.filter((n) => n.hand === h && n.id.startsWith('c')).map((n) => [n.midi, +n.startBeat.toFixed(3), +n.durationBeats.toFixed(3)])
    expect(pick('L')).toEqual([[45, 3, 0.5], [49, 3, 0.5], [53, 4, 0.25], [57, 4.25, 0.5]])
    expect(pick('R')).toEqual([[72, 6, 0.333], [74, 6.667, 0.333], [76, 7.333, 0.333]])
  })
  it('rejects a run with an unreadable pitch and adds nothing', () => {
    const { song, results } = run([{ op: 'run', measure: 1, beat: 1, hand: 'R', step: 1, notes: ['C4', 'Q9'] }])
    expect(results[0]).toMatchObject({ ok: false, message: 'cannot read pitch "Q9"' })
    expect(song.notes).toHaveLength(4)
  })
})

describe('flags and the Review queue', () => {
  const flag = {
    op: 'flag' as const, id: 'x', measure: 3, note: 'E or F?', reading: 'E', uncertain: 'no accidental',
    alternative: { description: 'F', ops: [{ op: 'change' as const, measure: 3, beat: 1, midi: 76, set: { midi: 77 } }] },
  }
  it('a flag changes nothing until its alternative is chosen', () => {
    const c: Corrections = { version: 1, ops: [flag] }
    expect(applyCorrections(base(), c).song.notes.at(-1)!.midi).toBe(76)
    expect(applyCorrections(base(), c, { x: 'approved' }).song.notes.at(-1)!.midi).toBe(76)
    const alt = applyCorrections(base(), c, { x: 'alternative' })
    expect(alt.song.notes.at(-1)!.midi).toBe(77)
    expect(alt.results.every((r) => r.ok)).toBe(true)
  })
  it('flags without an id are keyed by measure', async () => {
    const { flagId } = await import('@/songs/corrections')
    expect(flagId({ op: 'flag', measure: 46, note: '' })).toBe('m46')
    expect(flagId(flag)).toBe('x')
  })
  it("the bundled song's alternatives each change exactly one note", async () => {
    const { readFileSync } = await import('node:fs')
    const { parseMusicXml } = await import('@/songs/musicxml')
    const dir = `${__dirname}/../assets/songs/mia-sebastian`
    const corr: Corrections = JSON.parse(readFileSync(`${dir}/corrections.json`, 'utf8'))
    const parsed = parseMusicXml(readFileSync(`${dir}/parsed.musicxml`, 'utf8'), { id: 'm', sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts })
    const flags = corr.ops.filter((o) => o.op === 'flag')
    expect(flags.map((f) => f.op === 'flag' && f.id)).toEqual(['cadenza-8va-e', 'final-chord-f'])
    const keep = applyCorrections(parsed, corr).song.notes
    for (const f of flags) {
      if (f.op !== 'flag') continue
      const alt = applyCorrections(parsed, corr, { [f.id!]: 'alternative' })
      expect(alt.results.every((r) => r.ok)).toBe(true)
      const diff = alt.song.notes.filter((n, i) => n.midi !== keep[i].midi)
      expect(diff).toHaveLength(1)
      expect(diff[0].measure).toBe(f.measure)
    }
  })
})
