import { holdSlope, timingZeroAtMs } from './judging'
import { alignAttempt, type Alignment, type Match } from './align'
import { GRADING, gradeFor, type Grade } from './grading.config'
import type { PlayedNote, RefNote } from './types'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
const std = (xs: number[]) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}
const round1 = (x: number) => Math.round(x * 10) / 10

export type SubScores = { notes: number; timing: number; duration: number; tempo: number }

export type Mistake = { cost: number; measure: number; text: string }

export type GradeInput = {
  reference: RefNote[]
  events: PlayedNote[]
  pedal: { downAt: number; upAt: number }[]
  /** BPM of the run (song tempo × practice %), and the real tempo of the piece. */
  targetBpm: number
  realBpm: number
}

export type Report = {
  closeness: number
  grade: Grade
  sub: SubScores
  detail: {
    tempoAccuracy: number
    steadiness: number
    playedBpm: number
    residualStdMs: number
    meanRawErrorMs: number
    meanHeldRatio: number
    extraPenalty: number
    chordsSpread: number
    pedalCovered: number
  }
  explanations: Record<keyof SubScores, string>
  tempoVerdict: string
  alignment: Alignment
  perMeasure: Map<number, number>
  mistakes: Mistake[]
  /** Local tempo through the run: [played ms, bpm]. */
  tempoCurve: [number, number][]
  rawErrors: number[]
}

function heldScore(m: Match) {
  const written = m.ref.offMs - m.ref.onMs
  const held = Math.max(1, m.played.offMs - m.played.onMs)
  return clamp01(1 - holdSlope() * Math.abs(Math.log2(held / written)))
}

const pedalDownAt = (pedal: GradeInput['pedal'], t: number) => pedal.some((p) => p.downAt <= t && t <= p.upAt)

/** Sub-scores for a subset of reference notes (whole run, or one measure). 0..1 each. */
function subScores(refs: RefNote[], a: Alignment, extras: number) {
  const cfg = GRADING
  const set = new Set(refs.map((r) => r.id))
  const matches = a.matches.filter((m) => set.has(m.ref.id))
  const notes = refs.length ? matches.length / refs.length : 1

  let timing = matches.length ? mean(matches.map((m) => clamp01(1 - Math.abs(m.rawErrorMs) / timingZeroAtMs()))) : 0
  // Chords: matched notes sharing a reference onset should start together.
  const chords = new Map<number, number[]>()
  for (const m of matches) (chords.get(m.ref.onMs) ?? chords.set(m.ref.onMs, []).get(m.ref.onMs)!).push(m.played.onMs)
  const multi = [...chords.values()].filter((c) => c.length > 1)
  const spread = multi.filter((c) => Math.max(...c) - Math.min(...c) > cfg.timing.chordSpreadMs).length
  if (multi.length) timing = Math.max(0, timing - cfg.timing.chordPenalty * (spread / multi.length))

  const holds = matches.filter((m) => !m.ref.tap)
  const duration = holds.length ? mean(holds.map(heldScore)) : matches.length ? 1 : 0
  return { notes, timing, duration, matches, holds, spread, multi: multi.length, extras }
}

export function gradeAttempt(input: GradeInput): Report {
  const cfg = GRADING
  const a = alignAttempt(input.reference, input.events)
  const N = input.reference.length
  const s = subScores(input.reference, a, a.extra.length)

  // Tempo: fitted slope -> played BPM; residuals from the fitted line -> steadiness.
  const playedBpm = input.targetBpm / a.fit.slope
  const tempoAccuracy = clamp01(1 - Math.abs(playedBpm - input.targetBpm) / (cfg.tempo.accuracyTolerance * input.targetBpm))
  const residuals = s.matches.map((m) => m.played.onMs - (a.fit.slope * m.ref.onMs + a.fit.intercept))
  const residualStdMs = std(residuals)
  const steadiness = s.matches.length >= 2 ? clamp01(1 - residualStdMs / cfg.tempo.steadinessZeroAtMs) : 0
  const tempo = 0.5 * tempoAccuracy + 0.5 * steadiness

  const sub: SubScores = {
    notes: s.notes * 100,
    timing: s.timing * 100,
    duration: s.duration * 100,
    tempo: tempo * 100,
  }
  const extraPenalty = N ? Math.min(cfg.extraNote.cap, (a.extra.length * cfg.extraNote.pointsPerRef) / N) : 0
  const w = cfg.weights
  const raw = w.notes * sub.notes + w.timing * sub.timing + w.duration * sub.duration + w.tempo * sub.tempo - extraPenalty
  const closeness = round1(Math.max(0, Math.min(100, raw)))

  // Plain-language explanations
  const meanRawErrorMs = mean(s.matches.map((m) => m.rawErrorMs)) || 0
  const ratios = s.holds.map((m) => (m.played.offMs - m.played.onMs) / (m.ref.offMs - m.ref.onMs))
  const meanHeldRatio = ratios.length ? Math.exp(mean(ratios.map((r) => Math.log(Math.max(r, 0.01))))) : 1
  const pedalCovered = s.holds.filter(
    (m) =>
      m.played.offMs - m.played.onMs < cfg.pedalCoveredRatio * (m.ref.offMs - m.ref.onMs) &&
      pedalDownAt(input.pedal, m.ref.offMs - 1),
  ).length

  const missedCount = a.missed.length
  const wrongCount = a.wrong.length
  const explanations: Report['explanations'] = {
    notes:
      missedCount + wrongCount === 0
        ? `Every written note was played${a.extra.length ? `, plus ${a.extra.length} extra` : ''}.`
        : `${s.matches.length} of ${N} notes right: ${wrongCount} wrong, ${missedCount} missed${a.extra.length ? `, ${a.extra.length} extra` : ''}.`,
    timing: s.matches.length
      ? Math.abs(meanRawErrorMs) < 10
        ? `On the beat: notes landed ${Math.round(Math.abs(meanRawErrorMs))} ms from the line on average.`
        : `Notes landed ${Math.round(Math.abs(meanRawErrorMs))} ms ${meanRawErrorMs > 0 ? 'late' : 'early'} on average.`
      : 'No notes to time.',
    duration: s.holds.length
      ? Math.abs(meanHeldRatio - 1) < 0.08
        ? 'You held notes for their written length.'
        : `You held notes ${Math.round(Math.abs(1 - meanHeldRatio) * 100)}% ${meanHeldRatio < 1 ? 'shorter' : 'longer'} than written on average${pedalCovered ? ` (${pedalCovered} covered by the pedal)` : ''}.`
      : 'No held notes in this section.',
    tempo: `${Math.round(playedBpm)} BPM against a target of ${Math.round(input.targetBpm)} (the piece is ${input.realBpm}).`,
  }
  const slow = playedBpm < input.targetBpm
  const tempoVerdict =
    steadiness >= 0.8
      ? tempoAccuracy >= 0.8
        ? 'Steady and on tempo.'
        : `Steady but ${slow ? 'slow' : 'fast'}.`
      : steadiness >= 0.5
        ? `Mostly steady, ${tempoAccuracy >= 0.8 ? 'on tempo' : slow ? 'a little slow' : 'a little fast'}.`
        : 'You rushed and dragged: the beat moved around.'

  // Per-measure closeness (tempo from the whole run; extras attributed by time).
  const perMeasure = new Map<number, number>()
  const byMeasure = new Map<number, RefNote[]>()
  for (const r of input.reference) (byMeasure.get(r.measure) ?? byMeasure.set(r.measure, []).get(r.measure)!).push(r)
  for (const [measure, refs] of byMeasure) {
    const lo = Math.min(...refs.map((r) => r.onMs)) - 100
    const hi = Math.max(...refs.map((r) => r.offMs))
    const extras = a.extra.filter((p) => {
      const t = (p.onMs - a.fit.intercept) / a.fit.slope
      return t >= lo && t < hi
    }).length
    const ms = subScores(refs, a, extras)
    const pen = Math.min(cfg.extraNote.cap, (extras * cfg.extraNote.pointsPerRef) / refs.length)
    const v = 100 * (w.notes * ms.notes + w.timing * ms.timing + w.duration * ms.duration + w.tempo * tempo) - pen
    perMeasure.set(measure, round1(Math.max(0, Math.min(100, v))))
  }

  // Costliest mistakes, in words, by the points they cost.
  const hold = s.holds.length || 1
  const mistakes: Mistake[] = []
  const name = (m: number) => pitchLabel(m)
  for (const { ref, played } of a.wrong)
    mistakes.push({ cost: (100 * w.notes) / N, measure: ref.measure, text: `${ref.label}: played ${name(played.midi)}, written ${name(ref.midi)}` })
  for (const ref of a.missed)
    mistakes.push({ cost: (100 * w.notes) / N, measure: ref.measure, text: `${ref.label}: missed ${name(ref.midi)}` })
  for (const m of s.matches) {
    const tl = (100 * w.timing * (1 - clamp01(1 - Math.abs(m.rawErrorMs) / timingZeroAtMs()))) / Math.max(1, s.matches.length)
    if (Math.abs(m.rawErrorMs) >= 50)
      mistakes.push({
        cost: tl,
        measure: m.ref.measure,
        text: `${m.ref.label}: ${name(m.ref.midi)} was ${Math.round(Math.abs(m.rawErrorMs))} ms ${m.rawErrorMs > 0 ? 'late' : 'early'}`,
      })
    if (!m.ref.tap) {
      const dl = (100 * w.duration * (1 - heldScore(m))) / hold
      if (dl > 0.05)
        mistakes.push({
          cost: dl,
          measure: m.ref.measure,
          text: `${m.ref.label}: held ${name(m.ref.midi)} for ${((m.played.offMs - m.played.onMs) / 1000).toFixed(1)} s, written ${((m.ref.offMs - m.ref.onMs) / 1000).toFixed(1)} s`,
        })
    }
  }
  if (a.extra.length) {
    const first = a.extra[0]
    mistakes.push({ cost: extraPenalty, measure: -1, text: `${a.extra.length} extra note${a.extra.length > 1 ? 's' : ''} (first: ${name(first.midi)} at ${(first.onMs / 1000).toFixed(1)} s)` })
  }
  mistakes.sort((x, y) => y.cost - x.cost)

  return {
    closeness,
    grade: gradeFor(closeness),
    sub: { notes: round1(sub.notes), timing: round1(sub.timing), duration: round1(sub.duration), tempo: round1(sub.tempo) },
    detail: {
      tempoAccuracy: tempoAccuracy * 100,
      steadiness: steadiness * 100,
      playedBpm,
      residualStdMs,
      meanRawErrorMs,
      meanHeldRatio,
      extraPenalty,
      chordsSpread: s.spread,
      pedalCovered,
    },
    explanations,
    tempoVerdict,
    alignment: a,
    perMeasure,
    mistakes: mistakes.slice(0, 5),
    tempoCurve: localTempo(s.matches, input.targetBpm),
    rawErrors: s.matches.map((m) => m.rawErrorMs),
  }
}

/** Local tempo from inter-onset intervals between successive reference onsets, median-smoothed. */
function localTempo(matches: Match[], targetBpm: number): [number, number][] {
  const firsts = new Map<number, Match>()
  for (const m of matches) {
    const cur = firsts.get(m.ref.onMs)
    if (!cur || m.played.onMs < cur.played.onMs) firsts.set(m.ref.onMs, m)
  }
  const seq = [...firsts.values()].sort((a, b) => a.ref.onMs - b.ref.onMs)
  const raw: [number, number][] = []
  for (let i = 1; i < seq.length; i++) {
    const dr = seq[i].ref.onMs - seq[i - 1].ref.onMs
    const dp = seq[i].played.onMs - seq[i - 1].played.onMs
    if (dr > 20 && dp > 20) raw.push([seq[i].played.onMs, (targetBpm * dr) / dp])
  }
  const k = 4
  return raw.map(([t], i) => {
    const win = raw.slice(Math.max(0, i - k), i + k + 1).map(([, b]) => b).sort((a, b) => a - b)
    return [t, win[win.length >> 1]]
  })
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const pitchLabel = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`
