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
