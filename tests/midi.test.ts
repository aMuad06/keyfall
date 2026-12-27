import { describe, expect, it } from 'vitest'
import { Midi } from '@tonejs/midi'
import { parseMidi, midiHandSource } from '@/songs/midi'

function file(build: (m: Midi) => void): Uint8Array {
  const m = new Midi()
  m.header.setTempo(90)
  m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] })
  m.header.update()
  build(m)
  return m.toArray()
}
const q = (m: Midi, beats: number) => beats * m.header.ppq

describe('parseMidi', () => {
  it('splits a single track at the given note and keeps beats, tempo and measures', () => {
    const bytes = file((m) => {
      const t = m.addTrack()
      t.addNote({ midi: 48, ticks: 0, durationTicks: q(m, 3) })
      t.addNote({ midi: 64, ticks: 0, durationTicks: q(m, 1) })
      t.addNote({ midi: 67, ticks: q(m, 1), durationTicks: q(m, 1) })
      t.addNote({ midi: 72, ticks: q(m, 3), durationTicks: q(m, 0.5) })
    })
    const s = parseMidi(bytes, { id: 'x', sourceFile: 'source.mid', fallbackTitle: 'My Song' })
    expect(s.title).toBe('My Song')
    expect(s.tempoMap[0].bpm).toBe(90)
    expect(s.timeSignature).toEqual([3, 4])
    expect(s.measures).toHaveLength(2)
    expect(s.measures[1].startBeat).toBe(3)
    expect(s.notes.map((n) => [n.midi, n.hand, n.startBeat, n.durationBeats, n.measure])).toEqual([
      [48, 'L', 0, 3, 1],
      [64, 'R', 0, 1, 1],
      [67, 'R', 1, 1, 1],
      [72, 'R', 3, 0.5, 2],
    ])
    const lower = parseMidi(bytes, { id: 'x', sourceFile: 'source.mid', splitAt: 70 })
    expect(lower.notes.filter((n) => n.hand === 'R').map((n) => n.midi)).toEqual([72])
    expect(midiHandSource(bytes)).toEqual({ kind: 'split', at: 60 })
  })

  it('uses two tracks as the hands, the higher one as the right', () => {
    const bytes = file((m) => {
      const lo = m.addTrack()
      lo.name = 'Bass'
      lo.addNote({ midi: 40, ticks: 0, durationTicks: q(m, 1) })
      lo.addNote({ midi: 62, ticks: q(m, 1), durationTicks: q(m, 1) }) // crosses middle C, still left
      const hi = m.addTrack()
      hi.name = 'Melody'
      hi.addNote({ midi: 76, ticks: 0, durationTicks: q(m, 2) })
    })
    const s = parseMidi(bytes, { id: 'x', sourceFile: 'source.mid' })
    expect(s.notes.find((n) => n.midi === 62)!.hand).toBe('L')
    expect(s.notes.find((n) => n.midi === 76)!.hand).toBe('R')
    expect(midiHandSource(bytes)).toEqual({ kind: 'tracks', right: 'Melody', left: 'Bass' })
  })

  it('reads sustain pedal spans from CC64', () => {
    const bytes = file((m) => {
      const t = m.addTrack()
      t.addNote({ midi: 60, ticks: 0, durationTicks: q(m, 4) })
      t.addCC({ number: 64, value: 1, ticks: q(m, 1) })
      t.addCC({ number: 64, value: 0, ticks: q(m, 2.5) })
    })
    expect(parseMidi(bytes, { id: 'x', sourceFile: 'source.mid' }).pedal).toEqual([{ startBeat: 1, endBeat: 2.5 }])
  })

  it('refuses a file with no notes', () => {
    expect(() => parseMidi(file(() => {}), { id: 'x', sourceFile: 'source.mid' })).toThrow(/no notes/)
  })
})
