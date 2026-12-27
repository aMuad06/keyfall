import type { Hand, Note, Song } from '@/songs/types'
import { bestSetting, fitsOneSetting } from '@/songs/zones'
import { measureLabel } from '@/game/chart'
import { LEARNING } from './learning.config'

/** One learnable chunk of the song. Beat bounds are song beats; most parts are whole measures. */
export type Part = {
  id: string
  name: string
  startMeasure: number
  endMeasure: number
  fromBeat: number
  toBeat: number
  /** GX49 octave setting per hand, and for both hands together. */
  octaveSetting: { L: number; R: number; both: number }
  /** Notes that don't fit the keyboard when both hands play at `both` (shown at the edge, unscored). */
  bothOutside: number
  /** Set when this part repeats (or nearly repeats) an earlier one. */
  repeatOf?: string
  cadenza?: boolean
}

export type LearningPlan = {
  version: 1
  songId: string
  chaining: 'forward' | 'backward'
  parts: Part[]
  /** Set when saved from the Parts Editor. */
  editedAt?: string
}

export type Device = { base: number; count: number }

const EPS = 1e-6
const measureEnd = (song: Song, i: number) => song.measures[i - 1].startBeat + song.measures[i - 1].durationBeats
export const notesIn = (song: Song, fromBeat: number, toBeat: number, hand?: Hand) =>
  song.notes.filter((n) => n.startBeat >= fromBeat - EPS && n.startBeat < toBeat - EPS && (!hand || n.hand === hand))

/** Measures whose printed number is shared by several parsed measures (unmeasured cadenza). */
export function cadenzaMeasures(song: Song): Set<number> {
  const byNumber = new Map<number, number[]>()
  for (const m of song.measures) (byNumber.get(m.number) ?? byNumber.set(m.number, []).get(m.number)!).push(m.index)
  const out = new Set<number>()
  for (const list of byNumber.values()) if (list.length > 1) list.forEach((i) => out.add(i))
  return out
}

/** Does each hand fit 49 keys at one octave setting? */
export function handsFit(song: Song, fromBeat: number, toBeat: number, d: Device): boolean {
  return (['L', 'R'] as const).every((h) => fitsOneSetting(notesIn(song, fromBeat, toBeat, h).map((n) => n.midi), d.base, d.count))
}

/** Octave settings for a beat range, preferring `prefer` when it fits equally well. */
export function octaveSettings(song: Song, fromBeat: number, toBeat: number, d: Device, prefer?: { L: number; R: number; both: number }) {
  const pick = (ns: Note[], p?: number) => bestSetting(ns.map((n) => n.midi), d.base, d.count, p)
  const all = notesIn(song, fromBeat, toBeat)
  const both = pick(all, prefer?.both)
  // Each hand practises at the together setting when it fits there, so going from one hand to
  // both never needs an octave change; otherwise at its own best setting.
  const hand = (h: Hand) => {
    const ns = all.filter((n) => n.hand === h)
    const lo = d.base + 12 * both.setting
    if (ns.every((n) => n.midi >= lo && n.midi <= lo + d.count - 1)) return both.setting
    return pick(ns, both.setting).setting
  }
  return { octaveSetting: { L: hand('L'), R: hand('R'), both: both.setting }, bothOutside: both.outside }
}

type Span = { startMeasure: number; endMeasure: number; fromBeat: number; toBeat: number; cadenza: boolean }

/**
 * Propose parts from the score: phrase-sized groups of measures (2–8, cut at held notes and
 * rests, on a regular 4-bar grid where the music allows), the cadenza as its own runs, and
 * every part split until each hand fits the GX49 at one octave setting.
 */
export function proposeParts(song: Song, d: Device, chaining: LearningPlan['chaining'] = 'forward'): LearningPlan {
  const cad = cadenzaMeasures(song)
  const spans: Span[] = []
  let i = 1
  while (i <= song.measures.length) {
    const isCad = cad.has(i)
    let j = i
    while (j + 1 <= song.measures.length && cad.has(j + 1) === isCad) j++
    if (isCad) spans.push(...cadenzaRuns(song, i, j, d))
    else spans.push(...phraseParts(song, i, j, d))
    i = j + 1
  }
  return finishPlan(song, spans, d, chaining)
}

/** Turn spans into named parts with octave settings and repeat marks. */
export function finishPlan(song: Song, spans: Span[], d: Device, chaining: LearningPlan['chaining'] = 'forward'): LearningPlan {
  const parts: Part[] = []
  let cadRun = 0
  let prev: Part['octaveSetting'] | undefined
  for (const s of spans) {
    const idx = parts.length + 1
    const where =
      s.startMeasure === s.endMeasure
        ? `m. ${measureLabel(song, s.startMeasure)}`
        : `mm. ${measureLabel(song, s.startMeasure)}–${measureLabel(song, s.endMeasure)}`
    const name = s.cadenza ? `Part ${idx} · Cadenza run ${++cadRun}` : `Part ${idx} · ${where}`
    const fit = octaveSettings(song, s.fromBeat, s.toBeat, d, prev)
    prev = fit.octaveSetting
    parts.push({ id: partId(s.fromBeat, s.toBeat), name, ...s, ...fit, ...(s.cadenza ? { cadenza: true } : { cadenza: undefined }) })
  }
  for (const p of parts) if (!p.cadenza) delete p.cadenza
  markRepeats(song, parts)
  return { version: 1, songId: song.id, chaining, parts }
}

export const partId = (fromBeat: number, toBeat: number) => `b${+fromBeat.toFixed(3)}-${+toBeat.toFixed(3)}`

/** Phrase segmentation of a run of ordinary measures (dynamic programming over boundaries). */
function phraseParts(song: Song, a: number, b: number, d: Device): Span[] {
  const cfg = LEARNING.parts
  const n = b - a + 1
  const start = (m: number) => song.measures[m - 1].startBeat
  const strength = (m: number) => boundaryStrength(song, m, a)
  // best[k] = best score covering measures a .. a+k-1
  const best: number[] = [0]
  const back: number[] = [0]
  for (let k = 1; k <= n; k++) {
    best[k] = -Infinity
    for (let len = cfg.minMeasures; len <= cfg.maxMeasures; len++) {
      if (k - len < 0 || best[k - len] === -Infinity) continue
      const m0 = a + k - len
      const m1 = a + k - 1
      if (!handsFit(song, start(m0), measureEnd(song, m1), d)) continue
      const score = best[k - len] + (k === n ? 0 : strength(m1)) - cfg.lengthPenalty * Math.abs(len - cfg.targetMeasures) - cfg.partCost
      if (score > best[k]) {
        best[k] = score
        back[k] = len
      }
    }
  }
  if (best[n] === -Infinity) {
    // Too short or too wide for phrase parts: fall back to single measures, split further if needed.
    const out: Span[] = []
    for (let m = a; m <= b; m++) out.push(...splitToFit(song, { startMeasure: m, endMeasure: m, fromBeat: start(m), toBeat: measureEnd(song, m), cadenza: false }, d))
    return out
  }
  const out: Span[] = []
  for (let k = n; k > 0; k -= back[k]) {
    const m0 = a + k - back[k]
    const m1 = a + k - 1
    out.unshift({ startMeasure: m0, endMeasure: m1, fromBeat: start(m0), toBeat: measureEnd(song, m1), cadenza: false })
  }
  return out
}

/** How good a place the end of measure m is to end a part. */
export function boundaryStrength(song: Song, m: number, regionStart: number): number {
  const meas = song.measures[m - 1]
  const end = meas.startBeat + meas.durationBeats
  const ns = song.notes.filter((x) => x.measure === m)
  let s = 0
  // A held note (or chord) reaching the bar line: a phrase ending.
  const lastR = ns.filter((x) => x.hand === 'R').sort((x, y) => y.startBeat - x.startBeat)[0]
  if (lastR) {
    const reaches = lastR.startBeat + lastR.durationBeats >= end - 0.01
    if (reaches && lastR.durationBeats >= 2) s += 2
    else if (reaches && lastR.durationBeats >= 1) s += 1
    // Silence in the melody before the bar line: a rest.
    if (lastR.startBeat + lastR.durationBeats < end - 0.99) s += 2
  } else s += 1.5
  // Written sections, and the regular 4-bar grid of most phrases.
  if (song.sections.some((x) => x.startMeasure === m + 1)) s += 3
  const pos = m - regionStart + 1
  if (pos % 4 === 0) s += 1.5
  else if (pos % 2 === 0) s += 0.5
  return s
}

/** Cadenza: each parsed segment is a run; long or too-wide runs are split, tiny ones merged. */
function cadenzaRuns(song: Song, a: number, b: number, d: Device): Span[] {
  const cfg = LEARNING.parts
  const pieces: Span[] = []
  for (let m = a; m <= b; m++) {
    const span: Span = { startMeasure: m, endMeasure: m, fromBeat: song.measures[m - 1].startBeat, toBeat: measureEnd(song, m), cadenza: true }
    pieces.push(...splitToFit(song, span, d, cfg.cadenzaMaxNotes))
  }
  // Merge pieces that are too small to be worth a part on their own.
  const out: Span[] = []
  for (const p of pieces) {
    const last = out.at(-1)
    const small = (s: Span) => notesIn(song, s.fromBeat, s.toBeat).length < cfg.cadenzaMinNotes
    if (last && (small(p) || small(last))) {
      const merged = { ...last, endMeasure: p.endMeasure, toBeat: p.toBeat }
      if (handsFit(song, merged.fromBeat, merged.toBeat, d) && notesIn(song, merged.fromBeat, merged.toBeat).length <= cfg.cadenzaMaxNotes + cfg.cadenzaMinNotes) {
        out[out.length - 1] = merged
        continue
      }
    }
    out.push(p)
  }
  return out
}

/**
 * Split a span at note onsets until each hand fits one octave setting and it has at most
 * `maxNotes` notes. Cuts go in the widest gap available (a rest or held note).
 */
export function splitToFit(song: Song, span: Span, d: Device, maxNotes = Infinity): Span[] {
  const ns = notesIn(song, span.fromBeat, span.toBeat)
  if (handsFit(song, span.fromBeat, span.toBeat, d) && ns.length <= maxNotes) return [span]
  const onsets = [...new Set(ns.map((n) => +n.startBeat.toFixed(6)))].sort((x, y) => x - y)
  if (onsets.length < 2) return [span]
  // Candidate cuts: before each onset except the first. Prefer the most balanced fitting cut
  // in the widest gap.
  let bestCut = -1
  let bestScore = -Infinity
  for (let k = 1; k < onsets.length; k++) {
    const cut = onsets[k]
    const leftOk = handsFit(song, span.fromBeat, cut, d)
    const rightOk = handsFit(song, cut, span.toBeat, d)
    const gap = onsets[k] - onsets[k - 1]
    const balance = 1 - Math.abs(k / onsets.length - 0.5) * 2 // 1 at the middle
    // Fitting halves matter most, then a real gap, then balance.
    const score = (leftOk ? 4 : 0) + (rightOk ? 4 : 0) + Math.min(gap, 2) * 1.5 + balance * 2
    if (score > bestScore) {
      bestScore = score
      bestCut = cut
    }
  }
  const measureOf = (beat: number) => song.measures.find((m) => beat >= m.startBeat - EPS && beat < m.startBeat + m.durationBeats - EPS)?.index ?? span.startMeasure
  const left: Span = { ...span, toBeat: bestCut, endMeasure: measureOf(bestCut - EPS * 10) }
  const right: Span = { ...span, fromBeat: bestCut, startMeasure: measureOf(bestCut) }
  return [...splitToFit(song, left, d, maxNotes), ...splitToFit(song, right, d, maxNotes)]
}

/** Mark parts that repeat (or nearly repeat) an earlier part, so the plan treats them as review. */
export function markRepeats(song: Song, parts: Part[]) {
  const sig = (p: Part) =>
    notesIn(song, p.fromBeat, p.toBeat).map((n) => `${(n.startBeat - p.fromBeat).toFixed(3)}:${n.midi}:${n.hand}`)
  const sigs = parts.map(sig)
  parts.forEach((p, i) => {
    delete p.repeatOf
    const a = sigs[i]
    if (!a.length) return
    for (let j = 0; j < i; j++) {
      if (parts[j].repeatOf) continue
      if (Math.abs(parts[j].toBeat - parts[j].fromBeat - (p.toBeat - p.fromBeat)) > EPS) continue
      if (similarity(a, sigs[j]) >= LEARNING.parts.repeatSimilarity) {
        p.repeatOf = parts[j].id
        return
      }
    }
  })
}

function similarity(a: string[], b: string[]): number {
  const counts = new Map<string, number>()
  for (const x of b) counts.set(x, (counts.get(x) ?? 0) + 1)
  let common = 0
  for (const x of a) {
    const c = counts.get(x) ?? 0
    if (c > 0) {
      common++
      counts.set(x, c - 1)
    }
  }
  return common / Math.max(a.length, b.length)
}

export type PlanProblem = { partId?: string; text: string }

/** Parts must tile the song exactly (no gaps or overlaps) and each hand must fit at its setting. */
export function validatePlan(song: Song, plan: LearningPlan, d: Device): PlanProblem[] {
  const out: PlanProblem[] = []
  const songEnd = measureEnd(song, song.measures.length)
  let at = 0
  for (const p of plan.parts) {
    if (Math.abs(p.fromBeat - at) > EPS) out.push({ partId: p.id, text: `${p.name} starts at beat ${p.fromBeat}, expected ${at} (gap or overlap)` })
    if (p.toBeat <= p.fromBeat + EPS) out.push({ partId: p.id, text: `${p.name} is empty` })
    for (const h of ['L', 'R'] as const) {
      const lo = d.base + 12 * p.octaveSetting[h]
      const bad = notesIn(song, p.fromBeat, p.toBeat, h).filter((n) => n.midi < lo || n.midi > lo + d.count - 1)
      if (bad.length) out.push({ partId: p.id, text: `${p.name}: ${bad.length} ${h === 'L' ? 'left' : 'right'}-hand notes don't fit at its octave setting` })
    }
    at = p.toBeat
  }
  if (Math.abs(at - songEnd) > EPS) out.push({ text: `Parts end at beat ${at}; the song ends at ${songEnd}` })
  return out
}

/**
 * Rebuild a plan from edited boundaries (Parts Editor): measure-level cut points, each part
 * auto-split again if a hand no longer fits. Keeps ids (and so progress) for unchanged parts.
 */
export function planFromCuts(song: Song, cuts: number[], d: Device, chaining: LearningPlan['chaining'], previous?: LearningPlan): LearningPlan {
  const cad = cadenzaMeasures(song)
  const sorted = [...new Set(cuts)].filter((c) => c > 1 && c <= song.measures.length).sort((x, y) => x - y)
  const starts = [1, ...sorted]
  const spans: Span[] = []
  starts.forEach((s, k) => {
    const e = (starts[k + 1] ?? song.measures.length + 1) - 1
    const span: Span = { startMeasure: s, endMeasure: e, fromBeat: song.measures[s - 1].startBeat, toBeat: measureEnd(song, e), cadenza: cad.has(s) && cad.has(e) }
    // Keep earlier sub-measure splits that fall inside an unchanged span.
    const prevInside = previous?.parts.filter((p) => p.fromBeat >= span.fromBeat - EPS && p.toBeat <= span.toBeat + EPS) ?? []
    const coversExactly = prevInside.length > 1 && Math.abs(prevInside[0].fromBeat - span.fromBeat) < EPS && Math.abs(prevInside.at(-1)!.toBeat - span.toBeat) < EPS
    const subMeasure = prevInside.some((p) => Math.abs(song.measures[p.startMeasure - 1].startBeat - p.fromBeat) > EPS)
    if (coversExactly && subMeasure) spans.push(...prevInside.map((p) => ({ startMeasure: p.startMeasure, endMeasure: p.endMeasure, fromBeat: p.fromBeat, toBeat: p.toBeat, cadenza: !!p.cadenza })))
    else spans.push(...splitToFit(song, span, d, span.cadenza ? LEARNING.parts.cadenzaMaxNotes : Infinity))
  })
  return finishPlan(song, spans, d, chaining)
}

/** Measure-level cut points of a plan (where a part starts at a bar line), for the editor. */
export function cutsOf(song: Song, plan: LearningPlan): number[] {
  return plan.parts
    .slice(1)
    .filter((p) => Math.abs(song.measures[p.startMeasure - 1].startBeat - p.fromBeat) < EPS)
    .map((p) => p.startMeasure)
}
