import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMusicXml } from '@/songs/musicxml'
import { applyCorrections } from '@/songs/corrections'
import type { Song } from '@/songs/types'
import { buildChart, chartReference } from '@/game/chart'
import { LEARNING } from '@/learning/learning.config'
import { ladderStep } from '@/learning/ladder'
import { applyReview, startReview } from '@/learning/review'
import { notesIn, planFromCuts, proposeParts, validatePlan, cutsOf, type LearningPlan } from '@/learning/parts'
import {
  applyRun,
  connected,
  cumulativeStep,
  fullSteps,
  fullUnlocked,
  newSongProgress,
  nextStep,
  pairLinkStep,
  partProgress,
  stageStep,
  startDrill,
  STAGES,
  groupStatus,
  type RunOutcome,
  type SongProgress,
  type Step,
} from '@/learning/engine'
import { buildSession, sessionStep, startSession, sessionSummary } from '@/learning/session-plan'
import { coachingCard } from '@/learning/coaching'

const DEVICE = { base: 36, count: 49 }

function realSong(): Song {
  const dir = resolve(__dirname, '../assets/songs/mia-sebastian')
  const corr = JSON.parse(readFileSync(`${dir}/corrections.json`, 'utf8'))
  const parsed = parseMusicXml(readFileSync(`${dir}/parsed.musicxml`, 'utf8'), {
    id: 'mia-sebastian',
    sourceFile: 'source.pdf',
    sourceKind: 'pdf',
    ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts,
  })
  return applyCorrections(parsed, corr).song
}

const song = realSong()
const plan = proposeParts(song, DEVICE)
const T0 = new Date('2026-12-27T10:00:00Z')
const at = (days: number, h = 0) => new Date(T0.getTime() + days * 86_400_000 + h * 3_600_000)
const graded = (closeness: number, tempoPct: number, notes = 100, errorSpots: { measure: number; beat: number }[] = []): RunOutcome => ({
  type: 'graded',
  closeness,
  notes,
  tempoPct,
  errorSpots,
})
const run = (prog: SongProgress, step: Step, out: RunOutcome, now = T0) => applyRun(song, plan, prog, step, out, now)

/** Walk a part through stages 1–7 with passing runs. */
function learnTogether(prog: SongProgress, partIdx: number, now = T0): SongProgress {
  const part = plan.parts[partIdx]
  let p = prog
  for (const s of STAGES) {
    if (s.n > 7) break
    let guard = 0
    while (!partProgress(p, part.id).passed[s.n] && guard++ < 20) {
      const step = stageStep(plan, p, part, s.n)
      const out: RunOutcome = s.mode === 'listen' ? { type: 'listen' } : s.mode === 'wait' ? { type: 'wait', clean: true, wrong: 0 } : graded(96, step.tempoPct)
      p = run(p, step, out, now).progress
    }
  }
  return p
}

describe('splitting the song into parts', () => {
  it('covers every measure, and every note exactly once, with no gaps or overlaps', () => {
    expect(validatePlan(song, plan, DEVICE)).toEqual([])
    const covered = new Map<number, number>()
    for (const p of plan.parts) for (let m = p.startMeasure; m <= p.endMeasure; m++) covered.set(m, (covered.get(m) ?? 0) + 1)
    for (const m of song.measures) expect(covered.get(m.index)).toBeGreaterThanOrEqual(1)
    // Whole-measure parts never share a measure; only cadenza runs split a measure.
    const whole = plan.parts.filter((p) => !p.cadenza)
    for (let i = 1; i < whole.length; i++) expect(whole[i].startMeasure).toBe(whole[i - 1].endMeasure + 1)
    const counts = new Map<string, number>()
    for (const p of plan.parts) for (const n of notesIn(song, p.fromBeat, p.toBeat)) counts.set(n.id, (counts.get(n.id) ?? 0) + 1)
    expect(counts.size).toBe(song.notes.length)
    expect([...counts.values()].every((c) => c === 1)).toBe(true)
  })

  it('fits each hand on 49 keys at its stored octave setting', () => {
    for (const p of plan.parts)
      for (const h of ['L', 'R'] as const) {
        const lo = DEVICE.base + 12 * p.octaveSetting[h]
        for (const n of notesIn(song, p.fromBeat, p.toBeat, h)) {
          expect(n.midi, `${p.name} ${h}`).toBeGreaterThanOrEqual(lo)
          expect(n.midi, `${p.name} ${h}`).toBeLessThanOrEqual(lo + 48)
        }
      }
  })

  it('proposes phrase-sized parts, names them plainly, and gives the cadenza its own runs', () => {
    expect(plan.parts[0].name).toBe('Part 1 · mm. 1–4')
    for (const p of plan.parts.filter((x) => !x.cadenza)) expect(p.endMeasure - p.startMeasure + 1).toBeLessThanOrEqual(8)
    const cad = plan.parts.filter((p) => p.cadenza)
    expect(cad.length).toBeGreaterThan(1)
    expect(cad[0].name).toMatch(/Cadenza run 1$/)
    expect(cad[0].startMeasure).toBe(36)
  })

  it('marks near-identical parts as repeats', () => {
    expect(plan.parts[1].repeatOf).toBe(plan.parts[0].id)
  })

  it('rebuilds from edited boundaries and still fits', () => {
    const cuts = cutsOf(song, plan).filter((c) => c !== 5) // merge parts 1 and 2
    const edited = planFromCuts(song, cuts, DEVICE, 'forward', plan)
    expect(edited.parts[0].endMeasure).toBe(8)
    expect(validatePlan(song, edited, DEVICE)).toEqual([])
    // Unchanged parts keep their ids, so their progress survives.
    expect(edited.parts.at(-1)!.id).toBe(plan.parts.at(-1)!.id)
  })
})

describe('tempo ladder', () => {
  const L = LEARNING.ladder
  it('goes up 10% after a close, accurate run', () => {
    expect(ladderStep({ tempo: 50, lowStreak: 0 }, { closeness: 92, notes: 96 })).toMatchObject({ tempo: 60, move: 'up' })
  })
  it('stays when Closeness is high but notes are below 95', () => {
    expect(ladderStep({ tempo: 50, lowStreak: 0 }, { closeness: 91, notes: 94 })).toMatchObject({ tempo: 50, move: 'stay' })
  })
  it('goes down only after two runs in a row below 75', () => {
    const a = ladderStep({ tempo: 60, lowStreak: 0 }, { closeness: 70, notes: 80 })
    expect(a).toMatchObject({ tempo: 60, lowStreak: 1, move: 'stay' })
    expect(ladderStep(a, { closeness: 70, notes: 80 })).toMatchObject({ tempo: 50, lowStreak: 0, move: 'down' })
    // A middling run in between resets the streak.
    const mid = ladderStep(a, { closeness: 80, notes: 90 })
    expect(ladderStep(mid, { closeness: 70, notes: 80 })).toMatchObject({ tempo: 60, lowStreak: 1 })
  })
  it('never goes below the floor or above 100%', () => {
    const low = ladderStep({ tempo: L.floor, lowStreak: 1 }, { closeness: 10, notes: 10 })
    expect(low.tempo).toBe(40)
    expect(ladderStep({ tempo: 100, lowStreak: 0 }, { closeness: 99, notes: 100 }).tempo).toBe(100)
  })
  it('drives stage 3: passes at 90 Closeness at 80%, not before', () => {
    let p = newSongProgress(song.id)
    const part = plan.parts[0]
    let res
    for (const t of [50, 60, 70]) {
      const step = stageStep(plan, p, part, 3)
      expect(step.tempoPct).toBe(t)
      ;({ progress: p, result: res } = run(p, step, graded(95, step.tempoPct)))
      expect(res.tone).toBe('up')
      expect(res.headline).toBe(`Passed: moving to ${t + 10}%`)
    }
    const step = stageStep(plan, p, part, 3)
    ;({ progress: p, result: res } = run(p, step, graded(91, 80)))
    expect(res.stagePassed).toBe(3)
    expect(partProgress(p, part.id).passed[3]).toBeTruthy()
  })
})

describe('wait stages', () => {
  it('pass after two clean runs in a row; a wrong key restarts the streak', () => {
    let p = newSongProgress(song.id)
    const part = plan.parts[0]
    const step = stageStep(plan, p, part, 2)
    expect(step.instruction).toBe('Right hand only, Wait mode. Play every note correctly twice in a row.')
    p = run(p, step, { type: 'wait', clean: true, wrong: 0 }).progress
    p = run(p, step, { type: 'wait', clean: false, wrong: 1 }).progress
    p = run(p, step, { type: 'wait', clean: true, wrong: 0 }).progress
    expect(partProgress(p, part.id).passed[2]).toBeUndefined()
    const r = run(p, step, { type: 'wait', clean: true, wrong: 0 })
    expect(r.result.stagePassed).toBe(2)
  })
})

describe('trouble-spot drill', () => {
  it('offers a Spot Drill when one measure fails in 3 of the last 4 runs, then walks wait → 3 clean loops → overlap reinsertion', () => {
    let p = newSongProgress(song.id)
    const part = plan.parts[0]
    const step = stageStep(plan, p, part, 3)
    const spot = { measure: 3, beat: 2 }
    let offer
    const outs = [
      graded(80, 50, 90, [spot]),
      graded(85, 50, 95, []),
      graded(80, 50, 90, [spot]),
      graded(80, 50, 90, [spot, { measure: 1, beat: 1 }]),
    ]
    const offers: unknown[] = []
    for (const o of outs) {
      const r = run(p, step, o)
      p = r.progress
      offer = r.result.drillOffer
      offers.push(offer)
    }
    expect(offers.slice(0, 3)).toEqual([undefined, undefined, undefined])
    expect(offer).toMatchObject({ partId: part.id, measure: 3, beat: 2, errorRuns: 3, hand: 'R' })

    p = startDrill(p, part.id, offer!, T0)
    let s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('drill-wait')
    expect(s.range.startMeasure).toBe(3)
    expect(s.range.endMeasure).toBe(3)
    p = run(p, s, { type: 'wait', clean: true, wrong: 0 }).progress

    s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('drill-flow')
    expect(s.tempoPct).toBe(40) // 20% below the ladder (50), floored at 40
    expect(s.autoRepeat).toBe(true)
    p = run(p, s, graded(70, 40, 90)).progress // not clean
    const repeats: unknown[] = []
    for (let i = 0; i < 3; i++) {
      const r = run(p, nextStep(song, plan, p, T0)!, graded(95, 40, 100))
      p = r.progress
      repeats.push(r.result.repeat)
    }
    expect(repeats.slice(0, 2)).toEqual([true, true])
    s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('drill-reinsert')
    expect([s.range.startMeasure, s.range.endMeasure]).toEqual([2, 4]) // one measure before through one after
    const done = run(p, s, graded(90, 50))
    expect(done.result.headline).toBe('Spot fixed. Back to the full part.')
    p = done.progress
    expect(partProgress(p, part.id).drill).toBeUndefined()
    expect(partProgress(p, part.id).drills[0].finishedAt).toBeTruthy()
    expect(nextStep(song, plan, p, T0)!.kind).toBe('listen') // back to the part's own ladder
  })
})

describe('linking parts', () => {
  it('pair link and cumulative steps appear only after stage 7', () => {
    let p = newSongProgress(song.id)
    const part2 = plan.parts[2]
    expect(pairLinkStep(song, plan, p, part2)).toBeNull()
    expect(cumulativeStep(song, plan, p, part2)).toBeNull()
    p = learnTogether(p, 2)
    const pair = pairLinkStep(song, plan, p, part2)!
    expect(pair.range.startMeasure).toBe(plan.parts[1].endMeasure - 1) // last 2 measures of the previous part
    expect(pair.range.toBeat).toBe(part2.toBeat)
    const cum = cumulativeStep(song, plan, p, part2)!
    expect(cum.range.fromBeat).toBe(0)
    expect(cum.range.toBeat).toBe(part2.toBeat)
  })

  it('moves to the next part only after the cumulative run passes at 90%', () => {
    let p = learnTogether(newSongProgress(song.id), 0)
    // Part 1 has no previous part: after memory comes its cumulative run (itself).
    let s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('memory')
    p = run(p, s, graded(90, 80)).progress
    p = run(p, nextStep(song, plan, p, T0)!, graded(90, 100)).progress
    s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('cumulative')
    expect(s.title).toBe('Part 1 · Cumulative run')
    p = run(p, s, graded(95, s.tempoPct)).progress // 70 -> 80
    s = nextStep(song, plan, p, T0)!
    expect(s.kind).toBe('cumulative')
    p = run(p, s, graded(95, s.tempoPct)).progress // 80 -> 90
    s = nextStep(song, plan, p, T0)!
    expect(s.tempoPct).toBe(90)
    p = run(p, s, graded(92, 90)).progress
    s = nextStep(song, plan, p, T0)!
    expect(s.partId).toBe(plan.parts[1].id)
    expect(connected(song, plan, p)).toMatchObject({ parts: 1, fromMeasure: 1, toMeasure: 4 })
  })

  it('a repeat of a learned part starts at Together in time, at 80%... after its listen is skipped', () => {
    let p = learnTogether(newSongProgress(song.id), 0)
    p = run(p, stageStep(plan, p, plan.parts[0], 8), graded(90, 100)).progress
    p = run(p, cumulativeStep(song, plan, p, plan.parts[0], 90)!, graded(95, 90)).progress
    const s = nextStep(song, plan, p, T0)!
    expect(s.partId).toBe(plan.parts[1].id)
    expect(s.kind).toBe('both-time')
    expect(s.instruction).toMatch(/repeats Part 1/)
    expect(s.tempoPct).toBe(80)
    // The ladder moves on from the 80% actually played.
    const r = run(p, s, graded(95, 80))
    expect(r.result.headline).toBe('Passed: moving to 90%')
    expect(stageStep(plan, r.progress, plan.parts[1], 7).tempoPct).toBe(90)
    // Its earlier stages read as not needed, and the Together dot as passed once stage 7 is.
    expect(groupStatus(r.progress, plan.parts[1], 'RH', plan)).toBe('skipped')
    expect(groupStatus(p, plan.parts[1], 'Together', plan)).toBe('current')
  })

  it('backward chaining starts from the last part and links into the following part', () => {
    const back: LearningPlan = { ...plan, chaining: 'backward' }
    let p = newSongProgress(song.id)
    const s = nextStep(song, back, p, T0)!
    expect(s.partId).toBe(back.parts.at(-1)!.id)
    const i = back.parts.length - 2
    for (const st of STAGES.slice(0, 7)) {
      const part = back.parts[i]
      while (!partProgress(p, part.id).passed[st.n]) {
        const step = stageStep(back, p, part, st.n)
        p = applyRun(song, back, p, step, st.mode === 'listen' ? { type: 'listen' } : st.mode === 'wait' ? { type: 'wait', clean: true, wrong: 0 } : graded(96, step.tempoPct), T0).progress
      }
    }
    const pair = pairLinkStep(song, back, p, back.parts[i])!
    expect(pair.range.fromBeat).toBe(back.parts[i].fromBeat)
    expect(pair.range.toBeat).toBeGreaterThan(back.parts[i + 1].fromBeat)
    expect(cumulativeStep(song, back, p, back.parts[i])!.range.toBeat).toBe(back.parts.at(-1)!.toBeat)
  })

  it('unlocks Full Performance only when every part passed stage 7 and the whole cumulative run passed at 100%', () => {
    let p = newSongProgress(song.id)
    for (let i = 0; i < plan.parts.length; i++) p = learnTogether(p, i)
    expect(fullUnlocked(plan, p)).toBe(false)
    expect(fullSteps(song, plan, p)).toBeNull()
    const last = plan.parts.at(-1)!
    p = run(p, cumulativeStep(song, plan, p, last, 90)!, graded(95, 90)).progress
    expect(fullUnlocked(plan, p)).toBe(false)
    p = run(p, cumulativeStep(song, plan, p, last, 100)!, graded(93, 100)).progress
    expect(fullUnlocked(plan, p)).toBe(true)
    const full = fullSteps(song, plan, p)!
    expect(full.flow.range.fromBeat).toBe(0)
    expect(full.flow.range.toBeat).toBe(last.toBeat)
    // Mastery: Blind ≥ 90 at 100%, twice, on different days.
    p = run(p, full.flow, graded(92, 100)).progress
    p = run(p, full.blind, graded(91, 100), at(0, 1)).progress
    p = run(p, full.blind, graded(95, 100), at(0, 2)).progress
    expect(p.full.masteredAt).toBeUndefined()
    p = run(p, full.blind, graded(90, 100), at(1)).progress
    expect(p.full.masteredAt).toBeTruthy()
  })
})

describe('spaced review', () => {
  it('moves intervals forward 1 → 3 → 7 → 14 → 30 and stays at 30', () => {
    let r = startReview(T0)
    expect(r.intervalDays).toBe(1)
    expect(r.dueAt).toBe(at(1).toISOString())
    const seen: number[] = []
    for (let d = 1; d <= 6; d++) {
      r = applyReview(r, 95, at(d)).review
      seen.push(r.intervalDays)
    }
    expect(seen).toEqual([3, 7, 14, 30, 30, 30])
  })
  it('repeats the interval between 75 and 90, resets below 75', () => {
    const r = applyReview({ level: 2, intervalDays: 7 }, 80, T0)
    expect(r).toMatchObject({ outcome: 'repeat', review: { intervalDays: 7 } })
    const x = applyReview({ level: 3, intervalDays: 14 }, 70, T0)
    expect(x).toMatchObject({ outcome: 'reset', review: { intervalDays: 1, dueAt: at(1).toISOString() } })
  })
  it('a part due for review comes first; a failed review drops it to stage 7 at 80%', () => {
    let p = learnTogether(newSongProgress(song.id), 0)
    expect(nextStep(song, plan, p, at(0.5))!.kind).not.toBe('review')
    const s = nextStep(song, plan, p, at(1))!
    expect(s.kind).toBe('review')
    expect(s.tempoPct).toBe(100)
    p = run(p, s, graded(60, 100), at(1)).progress
    const pp = partProgress(p, plan.parts[0].id)
    expect(pp.passed[7]).toBeUndefined()
    expect(pp.ladderTempoPct.both).toBe(80)
    expect(pp.review.intervalDays).toBe(1)
    expect(nextStep(song, plan, p, at(1.1))!.kind).toBe('both-time')
  })
})

describe('direct access', () => {
  it('any part and stage can be opened regardless of the recommended order', () => {
    const p = newSongProgress(song.id)
    for (const part of [plan.parts[5], plan.parts.at(-1)!])
      for (const s of STAGES) {
        const step = stageStep(plan, p, part, s.n)
        expect(step.partId).toBe(part.id)
        expect(step.mode).toBe(s.mode)
      }
  })
})

describe('accompaniment', () => {
  it('is offered only in one-hand stages, and the other hand is never graded', () => {
    const p = newSongProgress(song.id)
    const part = plan.parts[0]
    const offered = STAGES.filter((s) => stageStep(plan, p, part, s.n).accompaniment).map((s) => s.kind)
    expect(offered).toEqual(['rh-notes', 'rh-time', 'lh-notes', 'lh-time'])
    const chart = buildChart(song, { tempoPct: 100, startMeasure: 1, endMeasure: 4, hands: 'R', octave: { kind: 'fixed', lowest: 36 }, count: 49 })
    const ref = chartReference(chart)
    expect(ref.length).toBeGreaterThan(0)
    expect(ref.every((r) => r.hand === 'R')).toBe(true)
    expect(chart.chords.flat().every((n) => n.hand === 'R')).toBe(true)
    expect(chart.notes.some((n) => n.hand === 'L' && !n.judged)).toBe(true)
  })
})

describe('daily session', () => {
  it('orders warm-up review, new work, cumulative run, memory check, and fits the time', () => {
    let p = newSongProgress(song.id)
    p = learnTogether(p, 0)
    p = learnTogether(p, 2)
    p = learnTogether(p, 4)
    const now = at(1.2) // part reviews are due
    const blocks = buildSession(song, plan, p, now, 30)
    expect(blocks.map((b) => b.kind)).toEqual(['review', 'new', 'review', 'new', 'cumulative', 'blind-check'])
    expect(blocks.reduce((a, b) => a + b.minutes, 0)).toBeLessThanOrEqual(31)
    const short = buildSession(song, plan, p, now, 15)
    expect(short.filter((b) => b.kind === 'review')).toHaveLength(1)
    // Walking the session: first a review step.
    let sess = startSession(song, plan, p, now, 30)
    const first = sessionStep(song, plan, p, sess, now)
    expect(first.step!.kind).toBe('review')
    sess = { ...first.session, runsInBlock: 1 }
    expect(sessionStep(song, plan, p, sess, now).block!.kind).toBe('new')
    const lines = sessionSummary(song, plan, newSongProgress(song.id), p, T0.toISOString(), now)
    expect(lines.some((l) => l.includes('Part 1: passed'))).toBe(true)
    // Parts already due at the end of the session are not "due tomorrow".
    const dueNow = lines.find((l) => l.startsWith('Still due for review'))
    const tomorrow = lines.find((l) => l.startsWith('Due tomorrow'))
    const overlap = dueNow && tomorrow ? dueNow.split(': ')[1].split(', ').filter((name) => tomorrow.includes(name)) : []
    expect(overlap).toEqual([])
    expect(lines.some((l) => /started at \d+%, next run at \d+%/.test(l))).toBe(true)
  })
})

describe('coaching card', () => {
  it('states score facts only', () => {
    const card = coachingCard(song, plan, plan.parts[0], DEVICE)
    const text = card.lines.map((l) => `${l.label}: ${l.text}`).join('\n')
    expect(text).toMatch(/mm\. 1–4/)
    expect(text).toMatch(/Octave 0/)
    expect(text).toMatch(/Fingering: None printed/)
  })
})
