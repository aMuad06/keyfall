import { expect, test, type Page } from '@playwright/test'
import { gradeAttempt, type GradeInput } from '@/grading/score'
import type { PlayedNote } from '@/grading/types'
import { planReplay, type ReplayOptions } from '../../scripts/lib/replay-plan'
import { freePractice, kf, launch, readyToPlay, result, type Launched, type RunResult } from './app'
import { calibrate, chartData, playChart, sleep, VirtualKeyboard, type ChartData } from './midi'

/**
 * Real MIDI into the real app: a virtual CoreMIDI source (or the IAC bus with KEYFALL_IAC=1)
 * plays the chart on screen with controlled errors, and the app's own report is checked
 * against the grading formulas applied to exactly what was meant to be played.
 */
let L: Launched
const kb = new VirtualKeyboard()

test.beforeAll(async () => {
  L = await launch()
  await readyToPlay(L.page)
  kb.open()
  await kb.connect(L.page)
  await calibrate(L.page, kb)
})
test.afterAll(async () => {
  kb.close()
  await L?.close()
})

type Full = RunResult & { completed?: boolean; counts: { matched: number; wrong: number; missed: number; extra: number }; input: GradeInput; explanations: Record<string, string> }

/** The performance the plan describes, as the app would record it (song pitch, chart ms). */
function intended(data: ChartData, opts: ReplayOptions): PlayedNote[] {
  const { events } = planReplay(data.notes.map((n) => ({ ...n, shift: 0 })), opts)
  const t0 = Math.min(...data.notes.map((n) => n.start))
  const open = new Map<number, PlayedNote>()
  const out: PlayedNote[] = []
  for (const e of events) {
    const [st, key, vel] = e.msg
    if (st === 0x90) {
      const n = { midi: key, onMs: t0 + e.at, offMs: t0 + e.at, velocity: vel }
      open.set(key, n)
      out.push(n)
    } else {
      const n = open.get(key)
      if (n) n.offMs = t0 + e.at
      open.delete(key)
    }
  }
  return out
}

async function run(page: Page, prefs: Parameters<typeof freePractice>[1], opts: ReplayOptions = {}) {
  await freePractice(page, prefs)
  const { data, summary } = await playChart(page, kb, opts)
  const r = (await result(page)) as Full
  const expected = gradeAttempt({ ...r.input, events: intended(data, opts) })
  return { r, expected, data, summary }
}

const PART1 = { startMeasure: 1, endMeasure: 4, tempoPct: 70 }

test('a perfect run scores 100.0 and grade S', async () => {
  const { r } = await run(L.page, { mode: 'flow', ...PART1 })
  expect(r.closeness).toBe(100)
  expect(r.grade).toBe('S')
  expect(r.counts).toMatchObject({ wrong: 0, missed: 0, extra: 0 })
})

test('100 ms late gives the expected Timing score', async () => {
  const { r, expected } = await run(L.page, { mode: 'flow', ...PART1 }, { offsetMs: 100 })
  expect(r.detail.meanRawErrorMs).toBeGreaterThan(85)
  expect(r.detail.meanRawErrorMs).toBeLessThan(115)
  expect(r.sub.timing).toBeCloseTo(expected.sub.timing, 0)
  expect(Math.abs(r.sub.timing - expected.sub.timing)).toBeLessThan(2)
  expect(r.explanations.timing).toMatch(/late/)
  expect(r.counts.missed).toBe(0)
})

test('90% speed reads "steady but slow"', async () => {
  const { r, expected } = await run(L.page, { mode: 'flow', ...PART1 }, { speed: 0.9 })
  expect(r.verdict).toBe('Steady but slow.')
  expect(expected.tempoVerdict).toBe('Steady but slow.')
  expect(Math.abs(r.sub.tempo - expected.sub.tempo)).toBeLessThan(3)
  expect(r.detail.playedBpm).toBeLessThan(0.93 * r.input.targetBpm)
})

test('wrong, extra and dropped notes are counted correctly', async () => {
  const opts = { dropEvery: 7, wrongEvery: 5, extraEvery: 6, seed: 3 }
  const { r, expected, summary } = await run(L.page, { mode: 'flow', startMeasure: 1, endMeasure: 8, tempoPct: 70 }, opts)
  expect(summary.dropped).toBeGreaterThan(0)
  expect(summary.wrong).toBeGreaterThan(0)
  expect(summary.extra).toBeGreaterThan(0)
  expect(r.counts.missed).toBe(summary.dropped)
  expect(r.counts.wrong).toBe(summary.wrong)
  expect(r.counts.extra).toBe(summary.extra)
  expect(r.counts).toEqual({ matched: expected.alignment.matches.length, wrong: expected.alignment.wrong.length, missed: expected.alignment.missed.length, extra: expected.alignment.extra.length })
  expect(Math.abs(r.sub.notes - expected.sub.notes)).toBeLessThan(0.5)
})

test('half-length holds give the expected Duration', async () => {
  const { r, expected } = await run(L.page, { mode: 'flow', ...PART1 }, { hold: 0.5 })
  expect(r.sub.duration).toBeLessThan(90)
  expect(Math.abs(r.sub.duration - expected.sub.duration)).toBeLessThan(3)
  expect(r.detail.meanHeldRatio).toBeGreaterThan(0.4)
  expect(r.detail.meanHeldRatio).toBeLessThan(0.6)
  expect(r.sub.notes).toBe(100)
})

test('Classic mode stops on the first error', async () => {
  await freePractice(L.page, { mode: 'classic', ...PART1 })
  const data = (await chartData(L.page))!
  const { events } = planReplay(data.notes, { wrongEvery: 6 })
  await kb.play(events)
  const r = (await result(L.page)) as Full
  expect(r.mode).toBe('classic')
  expect(r.completed).toBe(false)
  // Stopped at the 6th note: nothing after it was judged.
  expect(r.counts.matched).toBeLessThanOrEqual(5)
})

test('Wait mode waits for the right keys', async () => {
  await freePractice(L.page, { mode: 'wait', ...PART1 })
  const data = (await chartData(L.page))!
  const chords = [...new Set(data.notes.map((n) => n.start))].sort((a, b) => a - b)
  const notesAt = (t: number) => data.notes.filter((n) => n.start === t)
  const press = async (t: number) => {
    for (const n of notesAt(t)) kb.on(n.midi - n.shift)
    await sleep(80)
    for (const n of notesAt(t)) kb.off(n.midi - n.shift)
  }
  await press(chords[0])
  await sleep(150)
  const held = (await kf<number>(L.page, 'k.game.now()'))!
  await sleep(1500)
  // Time is held at the second chord: no misses, the clock hasn't passed it (it is pulled
  // back once per frame, so it can be up to a frame past the chord between frames).
  const FRAME = 25
  expect((await kf<number>(L.page, 'k.game.now()'))!).toBeLessThanOrEqual(Math.max(held, chords[1]) + FRAME)
  expect((await kf<{ miss: number }>(L.page, 'k.game.counts()')).miss).toBe(0)
  // A wrong key doesn't move it on.
  const wrong = notesAt(chords[1])[0]
  await kb.tap(wrong.midi - wrong.shift + 1, 80)
  await sleep(400)
  expect((await kf<number>(L.page, 'k.game.now()'))!).toBeLessThanOrEqual(chords[1] + FRAME)
  // The right keys do; then play the rest.
  for (const t of chords.slice(1)) {
    await press(t)
    await sleep(60)
  }
  await L.page.waitForFunction(() => (window as unknown as { __keyfall: { game: { panel: () => string } } }).__keyfall.game.panel() === 'summary', null, { timeout: 30_000 })
  const summary = await kf<string>(L.page, 'k.game.summary()')
  expect(summary).toMatch(/Pitch accuracy/)
})

test('software octave offsets change at zone boundaries', async () => {
  // Measures 33–38·1 cross from octave 0 into the cadenza's +2 zone.
  await freePractice(L.page, { mode: 'flow', startMeasure: 33, endMeasure: 37, tempoPct: 70 })
  const data = (await chartData(L.page))!
  expect(data.octaveMode).toBe('software')
  const shifts = [...new Set(data.notes.map((n) => n.shift))]
  expect(shifts.length).toBeGreaterThan(1)
  // The app's live offset follows the zones as the run passes them.
  const seen = new Set<number>()
  const poll = setInterval(() => void kf<number>(L.page, 'k.octave.offset()').then((o) => seen.add(o)), 50)
  const { events } = planReplay(data.notes, {})
  await kb.play(events)
  clearInterval(poll)
  const r = (await result(L.page, 120_000)) as Full
  for (const s of shifts) expect(seen.has(s)).toBe(true)
  // Raw keys at the synced octave + the app's offset = every note right.
  expect(r.counts).toMatchObject({ wrong: 0, missed: 0 })
  expect(r.closeness).toBeGreaterThanOrEqual(99)
})

test('the cadenza plays and scores correctly', async () => {
  test.setTimeout(400_000)
  await freePractice(L.page, { mode: 'flow', startMeasure: 36, endMeasure: 46, tempoPct: 70 })
  const data = (await chartData(L.page))!
  expect(data.notes.length).toBeGreaterThan(200)
  const { events } = planReplay(data.notes, {})
  await kb.play(events)
  const r = (await result(L.page, 120_000)) as Full
  expect(r.counts).toMatchObject({ wrong: 0, missed: 0, extra: 0 })
  expect(r.closeness).toBeGreaterThanOrEqual(99)
  expect(r.grade).toBe('S')
})
