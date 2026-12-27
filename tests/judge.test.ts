import { describe, expect, it } from 'vitest'
import { buildChart, chartReference } from '@/game/chart'
import { LiveJudge } from '@/game/judge'
import { attemptToMidi, PPQ } from '@/game/midi-file'
import type { Song } from '@/songs/types'

const song = (): Song => ({
  id: 's', title: 'T', composer: '', source: { kind: 'pdf', file: 'x' }, timeSignature: [3, 4],
  tempoMap: [{ beat: 0, bpm: 60 }], keySignature: 'C',
  measures: [0, 1, 2].map((i) => ({ index: i + 1, startBeat: i * 3, durationBeats: 3, number: i + 1, segment: 0, timeSignature: [3, 4] as [number, number] })),
  notes: [
    { id: 'a', midi: 60, startBeat: 0, durationBeats: 1, hand: 'R', voice: 1, measure: 1, staff: 1 },
    { id: 'b', midi: 64, startBeat: 0, durationBeats: 1, hand: 'R', voice: 1, measure: 1, staff: 1 },
    { id: 'c', midi: 67, startBeat: 1, durationBeats: 0.25, hand: 'R', voice: 1, measure: 1, staff: 1 },
    { id: 'd', midi: 48, startBeat: 3, durationBeats: 2, hand: 'L', voice: 1, measure: 2, staff: 2 },
    { id: 'e', midi: 100, startBeat: 4, durationBeats: 1, hand: 'R', voice: 1, measure: 2, staff: 1 },
    { id: 'f', midi: 62, startBeat: 6, durationBeats: 1, hand: 'R', voice: 1, measure: 3, staff: 1 },
  ],
  pedal: [{ startBeat: 0, endBeat: 2 }], sections: [], warnings: [],
})

describe('chart', () => {
  it('converts beats to ms at the practice tempo, groups chords, marks taps and range', () => {
    const c = buildChart(song(), { tempoPct: 50, startMeasure: 1, endMeasure: 2, lowest: 36, count: 49 })
    expect(c.notes.map((n) => [n.midi, n.start, n.end, n.tap, n.chord, n.inRange])).toEqual([
      [60, 0, 2000, false, 0, true], [64, 0, 2000, false, 0, true], [67, 2000, 2500, true, 1, true],
      [48, 6000, 10000, false, 2, true], [100, 8000, 10000, false, 3, false],
    ])
    expect(c.chords.map((ch) => ch.map((n) => n.midi))).toEqual([[60, 64], [67], [48]])
    expect(c.outOfRange).toBe(1)
    expect(c.targetBpm).toBe(30)
    expect(c.bars.map((b) => b.t)).toEqual([0, 6000])
    expect(chartReference(c)).toHaveLength(4)
    expect(c.notes[0].label).toBe('Measure 1, beat 1')
  })
})

describe('live judge', () => {
  const chart = () => buildChart(song(), { tempoPct: 100, startMeasure: 1, endMeasure: 3, lowest: 36, count: 49 })
  it('grades presses by distance from the strike line; wrong keys are wrong', () => {
    const j = new LiveJudge(chart())
    expect(j.noteOn(60, 10).kind).toBe('perfect')
    expect(j.noteOn(64, 70).kind).toBe('great')
    expect(j.noteOn(61, 80).kind).toBe('wrong')
    expect(j.noteOn(67, 1110).kind).toBe('good')
    expect(j.combo).toBe(1)
    expect(j.counts).toMatchObject({ perfect: 1, great: 1, good: 1, wrong: 1 })
  })
  it('misses tiles whose window closed, resets combo, tracks holds', () => {
    const j = new LiveJudge(chart())
    j.noteOn(60, 0)
    j.noteOn(64, 0)
    expect(j.tick(1500).map((m) => m.midi)).toEqual([67])
    expect(j.combo).toBe(0)
    const n = j.chart.notes[0]
    expect(j.holdProgress(n, 500)).toBeCloseTo(0.5)
    j.noteOff(60, 800)
    expect(j.holdProgress(n, 5000)).toBeCloseTo(0.8)
  })
  it('wait mode ignores timing and waits on the next chord', () => {
    const j = new LiveJudge(chart(), true)
    expect(j.nextChord()!.map((n) => n.midi)).toEqual([60, 64])
    expect(j.noteOn(60, 99999).kind).toBe('perfect')
    expect(j.noteOn(64, 99999).kind).toBe('perfect')
    expect(j.nextChord()!.map((n) => n.midi)).toEqual([67])
    expect(j.tick(1e9)).toEqual([])
  })
})

describe('MIDI export', () => {
  it('writes a format-0 file whose events convert back to the same ms', () => {
    const attempt = {
      id: 'x', songId: 's', createdAt: '', mode: 'flow' as const, practiceTempoPct: 70,
      section: { startMeasure: 1, endMeasure: 2 }, inputOffsetMs: 0,
      events: [{ midi: 60, onMs: 0, offMs: 512.3, velocity: 90 }, { midi: 64, onMs: 1001, offMs: 1400, velocity: 70 }],
      pedal: [{ downAt: 100, upAt: 900 }],
    }
    const bytes = attemptToMidi(attempt, 56)
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd')
    // Minimal reader
    let p = 22
    const usPerBeat = (bytes[p + 4] << 16) | (bytes[p + 5] << 8) | bytes[p + 6]
    p += 7
    let ticks = 0
    const out: [number, number, number][] = []
    while (p < bytes.length) {
      let d = 0
      let b
      do { b = bytes[p++]; d = (d << 7) | (b & 0x7f) } while (b & 0x80)
      ticks += d
      if (bytes[p] === 0xff) break
      out.push([bytes[p], bytes[p + 1], (ticks * usPerBeat) / PPQ / 1000])
      p += 3
    }
    const ons = out.filter((e) => e[0] === 0x90).map((e) => [e[1], e[2]])
    expect(ons[0][1]).toBeCloseTo(0, 0)
    expect(ons[1][1]).toBeCloseTo(1001, 0)
    const off60 = out.find((e) => e[0] === 0x80 && e[1] === 60)!
    expect(Math.abs(off60[2] - 512.3)).toBeLessThan(1)
    expect(out.filter((e) => e[0] === 0xb0)).toHaveLength(2)
  })
})
