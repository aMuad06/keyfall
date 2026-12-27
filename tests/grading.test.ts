import { describe, expect, it } from 'vitest'
import { gradeAttempt, type GradeInput } from '@/grading/score'
import { alignAttempt, theilSen } from '@/grading/align'
import { gradeFor } from '@/grading/grading.config'
import type { PlayedNote, RefNote } from '@/grading/types'

const BEAT = 750 // ms at ♩ = 80
/** A small hand-built reference: melody with quarters, eighths, a few sixteenths (taps) and chords. */
function reference(): RefNote[] {
  const refs: RefNote[] = []
  let t = 0
  let id = 0
  const pattern = [
    { midis: [60, 64], beats: 1 },
    { midis: [67], beats: 0.5 },
    { midis: [65], beats: 0.5 },
    { midis: [64], beats: 0.25 },
    { midis: [62], beats: 0.25 },
    { midis: [60], beats: 0.5 },
    { midis: [57, 60, 64], beats: 2 },
    { midis: [69], beats: 1 },
  ]
  for (let rep = 0; rep < 6; rep++) {
    for (const p of pattern) {
      for (const midi of p.midis) {
        const measure = 1 + Math.floor(t / (3 * BEAT))
        refs.push({
          id: `r${id++}`, midi, onMs: t, offMs: t + p.beats * BEAT, tap: p.beats < 0.5, hand: midi < 60 ? 'L' : 'R',
          measure, label: `Measure ${measure}, beat ${1 + ((t / BEAT) % 3)}`,
        })
      }
      t += p.beats * BEAT
    }
  }
  return refs
}

const perform = (refs: RefNote[], f: (r: RefNote) => PlayedNote | null) => refs.map(f).filter((x): x is PlayedNote => !!x)
const exact = (r: RefNote): PlayedNote => ({ midi: r.midi, onMs: r.onMs, offMs: r.offMs, velocity: 80 })
const input = (events: PlayedNote[], refs = reference()): GradeInput => ({ reference: refs, events, pedal: [], targetBpm: 80, realBpm: 80 })

describe('grading formulas', () => {
  it('perfect performance scores 100.0, grade S', () => {
    const r = gradeAttempt(input(perform(reference(), exact)))
    expect(r.closeness).toBe(100)
    expect(r.grade).toBe('S')
    expect(r.sub).toEqual({ notes: 100, timing: 100, duration: 100, tempo: 100 })
  })

  it('every note 100 ms late: Timing ≈ 33, steadiness ≈ 100', () => {
    const r = gradeAttempt(input(perform(reference(), (n) => ({ ...exact(n), onMs: n.onMs + 100, offMs: n.offMs + 100 }))))
    expect(r.sub.timing).toBeCloseTo(33.3, 0)
    expect(r.detail.steadiness).toBeCloseTo(100, 0)
    expect(r.sub.notes).toBe(100)
    expect(r.explanations.timing).toMatch(/100 ms late/)
  })

  it('every note half a beat late: matched, Timing 0, still steady', () => {
    const refs = reference()
    const r = gradeAttempt(input(perform(refs, (n) => ({ ...exact(n), onMs: n.onMs + BEAT / 2, offMs: n.offMs + BEAT / 2 })), refs))
    expect(r.sub.notes).toBe(100)
    expect(r.sub.timing).toBe(0)
    expect(r.sub.tempo).toBeCloseTo(100, 0)
    expect(r.closeness).toBeCloseTo(75, 0)
  })

  it('steady but 10% slow: tempo accuracy ≈ 33, steadiness ≈ 100, says "steady but slow"', () => {
    const k = 1 / 0.9
    const r = gradeAttempt(input(perform(reference(), (n) => ({ ...exact(n), onMs: n.onMs * k, offMs: n.offMs * k }))))
    expect(r.detail.playedBpm).toBeCloseTo(72, 1)
    expect(r.detail.tempoAccuracy).toBeCloseTo(33.3, 0)
    expect(r.detail.steadiness).toBeCloseTo(100, 0)
    expect(r.tempoVerdict).toBe('Steady but slow.')
    expect(r.sub.notes).toBe(100)
  })

  it('one wrong note: Notes loses exactly one note, reported in words', () => {
    const refs = reference()
    const target = refs[10]
    const r = gradeAttempt(input(perform(refs, (n) => (n === target ? { ...exact(n), midi: n.midi + 1 } : exact(n))), refs))
    expect(r.alignment.wrong).toHaveLength(1)
    expect(r.sub.notes).toBeCloseTo((100 * (refs.length - 1)) / refs.length, 1)
    expect(r.mistakes[0].text).toContain(`played`)
    expect(r.mistakes[0].text).toContain(target.label)
  })

  it('all notes held half length: Duration 0 (taps excluded)', () => {
    const r = gradeAttempt(input(perform(reference(), (n) => ({ ...exact(n), offMs: n.onMs + (n.offMs - n.onMs) / 2 }))))
    expect(r.sub.duration).toBe(0)
    expect(r.sub.timing).toBe(100)
    expect(r.closeness).toBe(80)
    expect(r.explanations.duration).toMatch(/50% shorter/)
  })

  it('random extra notes cost 50/N points each, capped at 15', () => {
    const refs = reference()
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const extras: PlayedNote[] = Array.from({ length: 5 }, () => {
      const t = rand() * refs.at(-1)!.offMs
      return { midi: 90 + Math.floor(rand() * 5), onMs: t, offMs: t + 100, velocity: 60 }
    })
    const r = gradeAttempt(input([...perform(refs, exact), ...extras], refs))
    expect(r.alignment.extra).toHaveLength(5)
    expect(r.closeness).toBeCloseTo(100 - (5 * 50) / refs.length, 1)
    const many = Array.from({ length: 100 }, (_, i) => ({ midi: 100, onMs: i * 50, offMs: i * 50 + 20, velocity: 60 }))
    expect(gradeAttempt(input([...perform(refs, exact), ...many], refs)).detail.extraPenalty).toBe(15)
  })

  it('missing notes are missed, not wrong', () => {
    const refs = reference()
    const r = gradeAttempt(input(perform(refs, (n, ) => (n.midi === 69 ? null : exact(n))), refs))
    expect(r.alignment.missed.every((m) => m.midi === 69)).toBe(true)
    expect(r.alignment.wrong).toHaveLength(0)
  })

  it('chords played with a spread over 40 ms get a small timing penalty', () => {
    const refs = reference()
    const r = gradeAttempt(input(perform(refs, (n) => (n.midi === 64 && refs.some((o) => o !== n && o.onMs === n.onMs) ? { ...exact(n), onMs: n.onMs + 60 } : exact(n))), refs))
    expect(r.detail.chordsSpread).toBeGreaterThan(0)
    expect(r.sub.timing).toBeLessThan(100)
    expect(r.sub.timing).toBeGreaterThan(80)
  })

  it('grade bands', () => {
    expect([95, 94.9, 88, 78, 65, 64.9].map(gradeFor)).toEqual(['S', 'A', 'A', 'B', 'C', 'D'])
  })
})

describe('alignment helpers', () => {
  it('Theil–Sen ignores outliers', () => {
    const xs = Array.from({ length: 20 }, (_, i) => i * 100)
    const ys = xs.map((x) => 1.1 * x + 50)
    ys[3] = 9999
    const f = theilSen(xs, ys)!
    expect(f.slope).toBeCloseTo(1.1, 3)
    expect(f.intercept).toBeCloseTo(50, 0)
  })
  it('chord notes played in any finger order still match as a set', () => {
    const refs = reference()
    const played = perform(refs, exact).map((p) => ({ ...p, onMs: p.onMs + (p.midi % 3) * 8 }))
    const a = alignAttempt(refs, played)
    expect(a.matches).toHaveLength(refs.length)
  })
})
