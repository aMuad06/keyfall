import { afterEach, describe, expect, it } from 'vitest'
import { onOffsetChange, resetHeld, setOctaveMode, setSoftOffset, shiftOff, shiftOn, softOffset } from '@/midi/octave'
import { inputBus, type BusEvent } from '@/midi/bus'
import { buildChart, zoneAt } from '@/game/chart'
import { proposeParts, notesIn } from '@/learning/parts'
import { realSong } from './helpers/song'

afterEach(() => {
  setOctaveMode('software')
  setSoftOffset(0)
  resetHeld()
})

describe('software octave shifting', () => {
  it('adds whole octaves to incoming keys and rounds anything else', () => {
    setSoftOffset(12)
    expect(shiftOn(48)).toBe(60)
    setSoftOffset(13)
    expect(softOffset()).toBe(12)
    setSoftOffset(-24)
    expect(shiftOn(60)).toBe(36)
  })
  it('releases a held key at the pitch it started on, even across an offset change', () => {
    setSoftOffset(12)
    expect(shiftOn(50)).toBe(62)
    setSoftOffset(24)
    expect(shiftOff(50)).toBe(62)
    expect(shiftOn(50)).toBe(74)
  })
  it('manual mode never shifts', () => {
    setOctaveMode('manual')
    setSoftOffset(24)
    expect(softOffset()).toBe(0)
    expect(shiftOn(40)).toBe(40)
  })
  it('notifies listeners only when the offset changes', () => {
    const seen: number[] = []
    const off = onOffsetChange((o) => seen.push(o))
    setSoftOffset(12)
    setSoftOffset(12)
    setSoftOffset(0)
    off()
    expect(seen).toEqual([12, 0])
  })
  it('applies on the input bus for real ports, but not for in-app replays already at song pitch', () => {
    const got: BusEvent[] = []
    const unsub = inputBus.subscribe((e) => got.push(e))
    setSoftOffset(24)
    inputBus.receive([0x90, 40, 80], 0, 'midi')
    inputBus.receive([0x90, 64, 80], 0, 'replay')
    inputBus.receive([0x80, 40, 0], 0, 'midi')
    unsub()
    expect(got.map((e) => (e.type === 'noteon' || e.type === 'noteoff' ? [e.type, e.note, e.raw] : null))).toEqual([
      ['noteon', 64, 40],
      ['noteon', 64, undefined],
      ['noteoff', 64, 40],
    ])
  })
})

describe('songs on a GX49 at one fixed octave', () => {
  const song = realSong()
  const base = 36
  const count = 49
  it('every Learning Path part fits 49 keys per hand with the software offset (keyboard synced at C1)', () => {
    const synced = 24 // the owner's GX49 is synced C1–C5
    for (const p of proposeParts(song, { base, count }).parts)
      for (const h of ['L', 'R'] as const) {
        const offset = base + 12 * p.octaveSetting[h] - synced
        for (const n of notesIn(song, p.fromBeat, p.toBeat, h)) {
          const raw = n.midi - offset
          expect(raw, `${p.name} ${h}`).toBeGreaterThanOrEqual(synced)
          expect(raw, `${p.name} ${h}`).toBeLessThanOrEqual(synced + count - 1)
        }
      }
  })
  it('the offset changes exactly at zone boundaries in the cadenza', () => {
    const chart = buildChart(song, { tempoPct: 100, startMeasure: 36, endMeasure: 46, hands: 'both', octave: { kind: 'zones' }, base, count })
    expect(chart.zones.length).toBeGreaterThan(1)
    for (const z of chart.zones.slice(1)) {
      expect(zoneAt(chart, z.start - 1).lowest).not.toBe(z.lowest)
      expect(zoneAt(chart, z.start).lowest).toBe(z.lowest)
      // The change sits before the zone's first note, never on it.
      expect(z.start).toBeLessThanOrEqual(z.firstOnset)
    }
  })
})
