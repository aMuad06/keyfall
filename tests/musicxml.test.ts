import { describe, expect, it } from 'vitest'
import { parseXml } from '@/songs/xml'
import { parseMusicXml } from '@/songs/musicxml'

const score = (measures: string, staves = 2) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Test &amp; Piece</work-title></work>
  <identification><creator type="composer">Someone</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${measures.replace('<!--ATTR-->', `<attributes><divisions>2</divisions><key><fifths>3</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><staves>${staves}</staves></attributes>`)}</part>
</score-partwise>`

const note = (step: string, octave: number, dur: number, extra = '', staff = 1, voice = 1, alter = 0) =>
  `<note>${extra.includes('<chord/>') ? '<chord/>' : ''}${extra.includes('<grace/>') ? '<grace/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>${extra.includes('<grace/>') ? '' : `<duration>${dur}</duration>`}${extra.replace('<chord/>', '').replace('<grace/>', '')}<voice>${voice}</voice><staff>${staff}</staff></note>`
const rest = (dur: number, staff = 1, voice = 1) => `<note><rest/><duration>${dur}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`
const parse = (xml: string) => parseMusicXml(xml, { id: 't', sourceFile: 't.musicxml' })

describe('parseXml', () => {
  it('handles attributes, entities, CDATA, comments and self-closing tags', () => {
    const r = parseXml(`<?xml version="1.0"?><!-- c --><a x="1 &lt; 2" y='q'><b/>t&#65;<![CDATA[<raw>]]></a>`)
    const a = r.children[0]
    expect(a.attrs).toEqual({ x: '1 < 2', y: 'q' })
    expect(a.children[0].name).toBe('b')
    expect(a.text).toBe('tA<raw>')
  })
  it('rejects mismatched tags', () => {
    expect(() => parseXml('<a><b></a>')).toThrow('XML: unexpected </a>')
  })
})

describe('parseMusicXml', () => {
  it('reads metadata, meter, key, and default tempo with a warning', () => {
    const s = parse(score(`<measure number="1"><!--ATTR-->${note('A', 4, 6)}</measure>`))
    expect(s.title).toBe('Test & Piece')
    expect(s.composer).toBe('Someone')
    expect(s.timeSignature).toEqual([3, 4])
    expect(s.keySignature).toBe('A major')
    expect(s.tempoMap).toEqual([{ beat: 0, bpm: 120 }])
    expect(s.warnings[0]).toMatch(/No tempo/)
  })

  it('places notes, chords and a second staff via backup; staff 1 = right hand', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR-->
        <direction><sound tempo="80"/></direction>
        ${note('C', 5, 2)}${note('E', 5, 2, '<chord/>')}${note('D', 5, 4)}
        <backup><duration>6</duration></backup>
        ${note('A', 2, 6, '', 2, 5)}
      </measure>`),
    )
    expect(s.tempoMap).toEqual([{ beat: 0, bpm: 80 }])
    expect(s.notes.map((n) => [n.midi, n.startBeat, n.durationBeats, n.hand])).toEqual([
      [45, 0, 3, 'L'],
      [72, 0, 1, 'R'],
      [76, 0, 1, 'R'],
      [74, 1, 2, 'R'],
    ])
    expect(s.measures[0]).toMatchObject({ startBeat: 0, durationBeats: 3, number: 1 })
  })

  it('merges ties across a barline into one held note', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR-->${rest(4)}${note('F', 4, 2, '<tie type="start"/>', 1, 1, 1)}</measure>
             <measure number="2">${note('F', 4, 6, '<tie type="stop"/>', 1, 1, 1)}</measure>`),
    )
    expect(s.notes).toHaveLength(1)
    expect(s.notes[0]).toMatchObject({ midi: 66, startBeat: 2, durationBeats: 4 })
    expect(s.notes[0].tiedFrom).toBeDefined()
    expect(s.measures[1].startBeat).toBe(3)
  })

  it('applies an 8va so midi is the sounding pitch, and stops it', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR-->
        <direction><direction-type><octave-shift type="down" size="8"/></direction-type><staff>1</staff></direction>
        ${note('C', 5, 2)}
        <direction><direction-type><octave-shift type="stop" size="8"/></direction-type><staff>1</staff></direction>
        ${note('C', 5, 4)}</measure>`),
    )
    expect(s.notes.map((n) => n.midi)).toEqual([84, 72])
  })

  it('places grace notes just before their main note', () => {
    const s = parse(score(`<measure number="1"><!--ATTR-->${rest(2)}${note('B', 4, 0, '<grace/>')}${note('C', 5, 4)}</measure>`))
    const g = s.notes.find((n) => n.ornament === 'grace')!
    expect(g).toMatchObject({ midi: 71, startBeat: 0.875, durationBeats: 0.125 })
  })

  it('reads pedal spans, fingering, ornaments and dynamics', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR-->
        <direction><direction-type><pedal type="start"/></direction-type><staff>2</staff></direction>
        <direction><direction-type><dynamics><mp/></dynamics></direction-type><staff>1</staff></direction>
        ${note('E', 5, 2, '<notations><technical><fingering>3</fingering></technical><ornaments><trill-mark/></ornaments></notations>')}
        ${note('D', 5, 2)}
        <direction><direction-type><pedal type="change"/></direction-type><staff>2</staff></direction>
        ${note('C', 5, 2)}
        <direction><direction-type><pedal type="stop"/></direction-type><staff>2</staff></direction>
      </measure>`),
    )
    expect(s.pedal).toEqual([
      { startBeat: 0, endBeat: 2 },
      { startBeat: 2, endBeat: 3 },
    ])
    expect(s.notes[0]).toMatchObject({ finger: 3, ornament: 'trill', velocityHint: 64 })
  })

  it('splits a single-staff score by pitch', () => {
    const s = parse(score(`<measure number="1"><!--ATTR-->${note('C', 3, 2)}${note('C', 5, 4)}</measure>`, 1))
    expect(s.notes.map((n) => n.hand)).toEqual(['L', 'R'])
  })

  it('reads metronome marks with dotted units', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR--><direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute></metronome></direction-type></direction>${note('C', 5, 6)}</measure>`),
    )
    expect(s.tempoMap).toEqual([{ beat: 0, bpm: 90 }])
  })
})

describe('ignoreOctaveShifts', () => {
  it('drops a falsely recognised 8va bracket', () => {
    const xml = score(`<measure number="1"><!--ATTR-->
      <direction><direction-type><octave-shift type="down" size="8"/></direction-type><staff>1</staff></direction>
      ${note('C', 5, 6)}</measure>`)
    expect(parseMusicXml(xml, { id: 't', sourceFile: 'x', ignoreOctaveShifts: [{ measure: 1, staff: 1 }] }).notes[0].midi).toBe(72)
  })
})

describe('unisons', () => {
  it('merges a pitch shared by two voices of one hand, keeping the longer note', () => {
    const s = parse(
      score(`<measure number="1"><!--ATTR-->${note('F', 4, 4, '', 1, 1, 1)}${note('G', 4, 2, '', 1, 1, 1)}
        <backup><duration>6</duration></backup>${note('F', 4, 6, '', 1, 2, 1)}</measure>`),
    )
    expect(s.notes.filter((n) => n.midi === 66)).toEqual([expect.objectContaining({ durationBeats: 3 })])
    expect(s.warnings.some((w) => /unison/.test(w))).toBe(true)
  })
})

import { resolveKeyOverlaps } from '@/songs/musicxml'
describe('resolveKeyOverlaps', () => {
  const n = (midi: number, start: number, dur: number, hand: 'L' | 'R') =>
    ({ id: `${midi}${start}${hand}`, midi, startBeat: start, durationBeats: dur, hand, voice: 1, measure: 1, staff: 1 })
  it('ends a held note when the same key is struck again (other hand)', () => {
    const r = resolveKeyOverlaps([n(62, 0, 3, 'R'), n(62, 1, 2, 'L')])
    expect(r.notes.map((x) => [x.hand, x.startBeat, x.durationBeats])).toEqual([['R', 0, 1], ['L', 1, 2]])
    expect(r.shortened).toBe(1)
  })
  it('merges two hands striking the same key together', () => {
    expect(resolveKeyOverlaps([n(60, 0, 1, 'R'), n(60, 0, 2, 'L')]).notes).toEqual([expect.objectContaining({ hand: 'R', durationBeats: 2 })])
  })
  it('leaves separate notes alone', () => {
    expect(resolveKeyOverlaps([n(60, 0, 1, 'R'), n(60, 1, 1, 'R')]).shortened).toBe(0)
  })
})
