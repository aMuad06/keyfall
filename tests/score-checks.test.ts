import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkSpans, checkXml, runScoreChecks } from '@/songs/score-checks'
import type { Song } from '@/songs/types'
import { realSong } from './helpers/song'

const note = (step: string, octave: number, dur: number, extra = '') =>
  `<note><pitch><step>${step}</step>${extra.match(/<alter>.*?<\/alter>/)?.[0] ?? ''}<octave>${octave}</octave></pitch><duration>${dur}</duration><voice>1</voice><staff>1</staff>${extra.replace(/<alter>.*?<\/alter>/, '')}</note>`
const score = (...measures: string[]) =>
  `<score-partwise><part id="P1">${measures
    .map((m, i) => `<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>' : ''}${m}</measure>`)
    .join('')}</part></score-partwise>`

describe('score checks', () => {
  it('passes a clean bar', () => {
    expect(checkXml(score(note('C', 4, 1) + note('D', 4, 1) + note('E', 4, 1)))).toEqual([])
  })

  it('flags a voice that does not fill the bar', () => {
    const f = checkXml(score(note('C', 4, 1) + note('D', 4, 1)))
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ kind: 'duration', measure: 1 })
  })

  it('flags a tie between different pitches', () => {
    const f = checkXml(score(note('C', 4, 1) + note('D', 4, 1) + note('E', 4, 1, '<tie type="start"/>'), note('F', 4, 3, '<tie type="stop"/>')))
    expect(f.map((x) => x.kind)).toContain('tie')
  })

  it('accepts a tie into the same pitch, even with no accidental repeated', () => {
    const sharp = '<alter>1</alter><accidental>sharp</accidental>'
    const f = checkXml(score(note('C', 4, 2) + note('F', 4, 1, sharp + '<tie type="start"/>'), note('F', 4, 3, '<alter>1</alter><tie type="stop"/>')))
    expect(f).toEqual([])
  })

  it('applies accidental carry within the bar and resets at the barline', () => {
    const sharp = '<alter>1</alter><accidental>sharp</accidental>'
    // F#4 then a plain F4 stored as F natural: the sharp should have carried.
    const bad = checkXml(score(note('F', 4, 1, sharp) + note('F', 4, 1) + note('C', 4, 1)))
    expect(bad).toHaveLength(1)
    expect(bad[0].kind).toBe('accidental')
    expect(bad[0].message).toMatch(/F#4/)
    // Carried correctly, and natural again in the next bar.
    expect(checkXml(score(note('F', 4, 1, sharp) + note('F', 4, 1, '<alter>1</alter>') + note('C', 4, 1), note('F', 4, 3)))).toEqual([])
  })

  it('flags notes that ignore the key signature', () => {
    const xml = score(note('F', 4, 3)).replace('<fifths>0</fifths>', '<fifths>3</fifths>')
    expect(checkXml(xml)[0]).toMatchObject({ kind: 'accidental' })
  })

  it('flags an ottava bracket that never stops, and reports ignored ones as corrected', () => {
    const start = '<direction><direction-type><octave-shift type="down" size="8"/></direction-type><staff>1</staff></direction>'
    const xml = score(start + note('C', 5, 3))
    expect(checkXml(xml)).toEqual([expect.objectContaining({ kind: 'ottava', message: expect.stringMatching(/never stops/) })])
    const ignored = checkXml(xml, { version: 1, ops: [], parse: { ignoreOctaveShifts: [{ measure: 1, staff: 1, reason: 'test' }] } })
    expect(ignored).toEqual([expect.objectContaining({ kind: 'ottava', corrected: true })])
  })

  it('flags one-hand chords wider than a tenth', () => {
    const song = {
      notes: [
        { midi: 48, startBeat: 0, hand: 'L', measure: 1 },
        { midi: 64, startBeat: 0, hand: 'L', measure: 1 }, // C3–E4: a tenth, fine
        { midi: 60, startBeat: 1, hand: 'R', measure: 1 },
        { midi: 77, startBeat: 1, hand: 'R', measure: 1 }, // C4–F5: an eleventh
      ],
    } as unknown as Song
    const f = checkSpans(song)
    expect(f).toHaveLength(1)
    expect(f[0].message).toMatch(/Right hand.*17 semitones/)
  })

  it("Mia & Sebastian's Theme has no open findings (the cadenza is unmetered; ignored ottavas are corrected)", () => {
    const dir = resolve(__dirname, '../assets/songs/mia-sebastian')
    const xml = readFileSync(`${dir}/parsed.musicxml`, 'utf8')
    const corr = JSON.parse(readFileSync(`${dir}/corrections.json`, 'utf8'))
    const findings = runScoreChecks(xml, corr, realSong())
    expect(findings.filter((f) => !f.corrected)).toEqual([])
    expect(findings.filter((f) => f.corrected).map((f) => f.measure)).toEqual([1, 33])
  })
})
