import type { HandSel } from '@/game/chart'
import type { Song } from '@/songs/types'
import { LEARNING } from './learning.config'
import { ladderStep, type LadderMove } from './ladder'
import { applyReview, dayKey, isDue, startReview, type ReviewState } from './review'
import type { LearningPlan, Part } from './parts'

// ---------------------------------------------------------------------------------------------
// Stages and steps
// ---------------------------------------------------------------------------------------------

export type StageNum = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export type HandKey = 'R' | 'L' | 'both'

export type StepKind =
  | 'listen'
  | 'rh-notes'
  | 'rh-time'
  | 'lh-notes'
  | 'lh-time'
  | 'both-notes'
  | 'both-time'
  | 'memory'
  | 'drill-wait'
  | 'drill-flow'
  | 'drill-reinsert'
  | 'pair-link'
  | 'cumulative'
  | 'review'
  | 'full-flow'
  | 'full-blind'
  | 'blind-check'

export type StepMode = 'listen' | 'wait' | 'flow' | 'blind'

export const STAGES: { n: StageNum; kind: StepKind; label: string; mode: StepMode; hands: HandKey; group: 'Listen' | 'RH' | 'LH' | 'Together' | 'Memory' }[] = [
  { n: 1, kind: 'listen', label: 'Listen', mode: 'listen', hands: 'both', group: 'Listen' },
  { n: 2, kind: 'rh-notes', label: 'Right hand notes', mode: 'wait', hands: 'R', group: 'RH' },
  { n: 3, kind: 'rh-time', label: 'Right hand in time', mode: 'flow', hands: 'R', group: 'RH' },
  { n: 4, kind: 'lh-notes', label: 'Left hand notes', mode: 'wait', hands: 'L', group: 'LH' },
  { n: 5, kind: 'lh-time', label: 'Left hand in time', mode: 'flow', hands: 'L', group: 'LH' },
  { n: 6, kind: 'both-notes', label: 'Together notes', mode: 'wait', hands: 'both', group: 'Together' },
  { n: 7, kind: 'both-time', label: 'Together in time', mode: 'flow', hands: 'both', group: 'Together' },
  { n: 8, kind: 'memory', label: 'Memory', mode: 'blind', hands: 'both', group: 'Memory' },
]
export const stageInfo = (n: StageNum) => STAGES[n - 1]

export type StepRange = { startMeasure: number; endMeasure: number; fromBeat: number; toBeat: number }

export type Step = {
  kind: StepKind
  partId?: string
  stage?: StageNum
  mode: StepMode
  hands: HandSel
  tempoPct: number
  range: StepRange
  /** A part's stored setting for the hands played, or automatic range zones across parts. */
  octave: { kind: 'fixed'; setting: number } | { kind: 'zones' }
  title: string
  /** One line: what to do and what passes. */
  instruction: string
  /** Listen stage: play both hands, then each hand alone. */
  listenHands?: HandSel[]
  /** One-hand stages may let the app play the other hand softly. */
  accompaniment: boolean
  /** Drill loops restart on their own until they're done. */
  autoRepeat: boolean
}

// ---------------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------------

export type Spot = { measure: number; beat: number }

export type Drill = { measure: number; beat: number; hand: HandSel; phase: 'wait' | 'flow' | 'reinsert'; cleanLoops: number; startedAt: string }

export type HistoryEntry = { at: string; kind: StepKind; tempo: number; closeness?: number; passed: boolean; text: string }

export type PartProgress = {
  partId: string
  /** The recommended stage (the first one not yet passed). */
  stage: StageNum
  ladderTempoPct: { R: number; L: number; both: number }
  lowStreak: { R: number; L: number; both: number }
  waitStreak: { R: number; L: number; both: number }
  memoryTempoPct: number
  /** Best Closeness by stage (keyed "3", "5", "7", "8"; links as "pair", "cumulative"). */
  bestCloseness: Record<string, number>
  passed: Partial<Record<StageNum, string>>
  troubleSpots: { measure: number; beat: number; errorRuns: number }[]
  /** Error spots of the last few Flow runs that covered this part. */
  recentRuns: Spot[][]
  drill?: Drill
  drills: { measure: number; beat: number; hand: HandSel; startedAt: string; finishedAt?: string }[]
  link: { pairTempo: number; pairLow: number; pairPassed?: string; cumTempo: number; cumLow: number; cumPassed?: string; cumPassed100?: string }
  review: ReviewState
  /** Links to the saved Attempt records of this part's runs. */
  attemptIds: string[]
  history: HistoryEntry[]
  blindCheckedAt?: string
}

export type SessionSummary = { startedAt: string; endedAt: string; minutes: number; lines: string[] }

export type SongProgress = {
  version: 1
  songId: string
  parts: Record<string, PartProgress>
  full: { flowBest: number; flowPassed?: string; blindRuns: { at: string; closeness: number; tempo: number }[]; masteredAt?: string }
  sessions: SessionSummary[]
}

export function newPartProgress(partId: string): PartProgress {
  const L = LEARNING
  return {
    partId,
    stage: 1,
    ladderTempoPct: { R: L.ladder.start, L: L.ladder.start, both: L.ladder.start },
    lowStreak: { R: 0, L: 0, both: 0 },
    waitStreak: { R: 0, L: 0, both: 0 },
    memoryTempoPct: L.stages.memory.startTempo,
    bestCloseness: {},
    passed: {},
    troubleSpots: [],
    recentRuns: [],
    drills: [],
    link: { pairTempo: L.link.pairStartTempo, pairLow: 0, cumTempo: L.link.cumulativeStartTempo, cumLow: 0 },
    review: { intervalDays: 0 },
    attemptIds: [],
    history: [],
  }
}

export function newSongProgress(songId: string): SongProgress {
  return { version: 1, songId, parts: {}, full: { flowBest: 0, blindRuns: [] }, sessions: [] }
}

/** Progress for a part, created on first use (parts renamed in the editor start fresh). */
export function partProgress(p: SongProgress, partId: string): PartProgress {
  return (p.parts[partId] ??= newPartProgress(partId))
}

const handKey = (h: HandSel): HandKey => h

// ---------------------------------------------------------------------------------------------
// Building steps
// ---------------------------------------------------------------------------------------------

const EPS = 1e-6
const measureOfBeat = (song: Song, beat: number) =>
  song.measures.find((m) => beat >= m.startBeat - EPS && beat < m.startBeat + m.durationBeats - EPS)?.index ?? song.measures.length
const measureStart = (song: Song, m: number) => song.measures[m - 1].startBeat
const measureEnd = (song: Song, m: number) => song.measures[m - 1].startBeat + song.measures[m - 1].durationBeats
export const rangeOf = (song: Song, fromBeat: number, toBeat: number): StepRange => ({
  startMeasure: measureOfBeat(song, fromBeat),
  endMeasure: measureOfBeat(song, toBeat - EPS * 10),
  fromBeat,
  toBeat,
})
const partRange = (p: Part): StepRange => ({ startMeasure: p.startMeasure, endMeasure: p.endMeasure, fromBeat: p.fromBeat, toBeat: p.toBeat })

const HAND_WORDS: Record<HandKey, string> = { R: 'Right hand only', L: 'Left hand only', both: 'Both hands' }
const short = (p: Part) => p.name.split(' · ')[0]

export const repeatSource = (plan: LearningPlan, part: Part) => (part.repeatOf ? plan.parts.find((x) => x.id === part.repeatOf) : undefined)

/** A part's step for one stage, at its current ladder tempo. */
export function stageStep(plan: LearningPlan, prog: SongProgress, part: Part, n: StageNum): Step {
  const pp = partProgress(prog, part.id)
  const info = stageInfo(n)
  const C = LEARNING
  const hands = info.hands as HandSel
  const base = {
    kind: info.kind,
    partId: part.id,
    stage: n,
    mode: info.mode,
    hands,
    range: partRange(part),
    octave: { kind: 'fixed' as const, setting: part.octaveSetting[info.hands] },
    title: `${short(part)} · ${info.label}`,
    accompaniment: hands !== 'both' && info.mode !== 'listen',
    autoRepeat: false,
  }
  switch (n) {
    case 1:
      return { ...base, tempoPct: 100, listenHands: ['both', 'R', 'L'], instruction: 'Listen: both hands, then each hand alone. Watch the keys; nothing to play yet.' }
    case 2:
    case 4:
    case 6:
      return {
        ...base,
        tempoPct: 100,
        instruction: `${HAND_WORDS[info.hands]}, Wait mode. Play every note correctly ${C.waitCleanRuns === 2 ? 'twice' : `${C.waitCleanRuns} times`} in a row.`,
      }
    case 3:
    case 5: {
      const t = pp.ladderTempoPct[info.hands]
      return { ...base, tempoPct: t, instruction: `${HAND_WORDS[info.hands]}, in time at ${t}%. Closeness ${C.stages.oneHand.closeness}+ at ${C.stages.oneHand.tempo}% passes.` }
    }
    case 7: {
      const src = repeatSource(plan, part)
      const asReview = !!src && !!prog.parts[src.id]?.passed[7]
      // A repeat of a learned part skips the early stages and starts the ladder at 80%.
      const t = asReview && !pp.passed[7] ? Math.max(pp.ladderTempoPct.both, C.stages.repeatStartTempo) : pp.ladderTempoPct.both
      const rep = asReview ? ` This repeats ${short(src)}, so it starts here as review.` : ''
      return { ...base, tempoPct: t, instruction: `Both hands in time at ${t}%. Closeness ${C.stages.together.closeness}+ at ${C.stages.together.tempo}% passes.${rep}` }
    }
    case 8: {
      const t = pp.memoryTempoPct
      return { ...base, tempoPct: t, instruction: `Both hands from memory: tiles hidden, at ${t}%. Closeness ${C.stages.memory.closeness}+ at ${C.stages.memory.tempo}% passes.` }
    }
  }
}

/** The part immediately before (forward) or after (backward) in song order. */
function linkNeighbour(plan: LearningPlan, part: Part): Part | undefined {
  const i = plan.parts.findIndex((p) => p.id === part.id)
  return plan.chaining === 'forward' ? plan.parts[i - 1] : plan.parts[i + 1]
}

/** Pair link: the last 2 measures of the previous part + the new part (backward: new part + first 2 of the next). */
export function pairLinkStep(song: Song, plan: LearningPlan, prog: SongProgress, part: Part): Step | null {
  const pp = partProgress(prog, part.id)
  const nb = linkNeighbour(plan, part)
  if (!pp.passed[7] || !nb) return null
  const k = LEARNING.link.pairMeasures
  const fromBeat = plan.chaining === 'forward' ? Math.max(nb.fromBeat, measureStart(song, Math.max(1, nb.endMeasure - k + 1))) : part.fromBeat
  const toBeat = plan.chaining === 'forward' ? part.toBeat : Math.min(nb.toBeat, measureEnd(song, Math.min(song.measures.length, nb.startMeasure + k - 1)))
  const t = pp.link.pairTempo
  return {
    kind: 'pair-link',
    partId: part.id,
    mode: 'flow',
    hands: 'both',
    tempoPct: t,
    range: rangeOf(song, fromBeat, toBeat),
    octave: { kind: 'zones' },
    title: `${short(part)} · Link with ${short(nb)}`,
    instruction: `Both hands in time at ${t}%, joining ${plan.chaining === 'forward' ? `the end of ${short(nb)} into ${short(part)}` : `${short(part)} into the start of ${short(nb)}`}. Closeness ${LEARNING.link.passCloseness}+ at 100% passes.`,
    accompaniment: false,
    autoRepeat: false,
  }
}

/** The parts a cumulative run covers: from the chain's start through this part. */
export function cumulativeParts(plan: LearningPlan, part: Part): Part[] {
  const i = plan.parts.findIndex((p) => p.id === part.id)
  return plan.chaining === 'forward' ? plan.parts.slice(0, i + 1) : plan.parts.slice(i)
}

export function cumulativeStep(song: Song, plan: LearningPlan, prog: SongProgress, part: Part, tempo?: number): Step | null {
  const pp = partProgress(prog, part.id)
  if (!pp.passed[7]) return null
  const ps = cumulativeParts(plan, part)
  const t = tempo ?? pp.link.cumTempo
  const C = LEARNING.link
  const whole = ps.length === plan.parts.length
  return {
    kind: 'cumulative',
    partId: part.id,
    mode: 'flow',
    hands: 'both',
    tempoPct: t,
    range: rangeOf(song, ps[0].fromBeat, ps.at(-1)!.toBeat),
    octave: { kind: 'zones' },
    title: whole
      ? 'Whole song · Cumulative run'
      : ps.length === 1
        ? `${short(ps[0])} · Cumulative run`
        : `${short(ps[0])}–${short(ps.at(-1)!).replace('Part ', '')} · Cumulative run`,
    instruction: `Both hands, ${short(ps[0])} through ${short(ps.at(-1)!)}, at ${t}%. Closeness ${C.passCloseness}+ at ${C.cumulativeGateTempo}% moves the plan on; 100% is the goal.`,
    accompaniment: false,
    autoRepeat: false,
  }
}

export function reviewStep(plan: LearningPlan, prog: SongProgress, part: Part): Step {
  return {
    ...stageStep(plan, prog, part, 7),
    kind: 'review',
    stage: undefined,
    tempoPct: 100,
    title: `${short(part)} · Review`,
    instruction: `Review: both hands in time at 100%. Closeness ${LEARNING.review.advanceAt}+ pushes the next review further out.`,
  }
}

export function blindCheckStep(plan: LearningPlan, prog: SongProgress, part: Part): Step {
  return {
    ...stageStep(plan, prog, part, 8),
    kind: 'blind-check',
    stage: undefined,
    tempoPct: 100,
    title: `${short(part)} · Memory check`,
    instruction: `Quick memory check: both hands, tiles hidden, at 100%. Closeness ${LEARNING.stages.memory.closeness}+ is a pass.`,
  }
}

export function drillStep(song: Song, _plan: LearningPlan, prog: SongProgress, part: Part): Step | null {
  const d = partProgress(prog, part.id).drill
  if (!d) return null
  const pp = partProgress(prog, part.id)
  const C = LEARNING.drill
  // The problem measure, kept inside the part (cadenza runs can be shorter than a measure).
  const from = Math.max(part.fromBeat, measureStart(song, d.measure))
  const to = Math.min(part.toBeat, measureEnd(song, d.measure))
  const hk = handKey(d.hand)
  const ladder = pp.ladderTempoPct[hk]
  const label = `m. ${song.measures[d.measure - 1] ? (song.measures[d.measure - 1].segment ? `${song.measures[d.measure - 1].number}·${song.measures[d.measure - 1].segment + 1}` : song.measures[d.measure - 1].number) : d.measure}`
  const common = { partId: part.id, hands: d.hand, accompaniment: false }
  if (d.phase === 'wait')
    return {
      ...common,
      kind: 'drill-wait',
      mode: 'wait',
      tempoPct: 100,
      range: rangeOf(song, from, to),
      octave: { kind: 'fixed', setting: part.octaveSetting[hk] },
      title: `${short(part)} · Spot drill, ${label}`,
      instruction: `${HAND_WORDS[hk]}, just ${label}, Wait mode. One clean pass, then it loops in time.`,
      autoRepeat: false,
    }
  if (d.phase === 'flow') {
    const t = Math.max(C.minTempo, ladder - C.tempoDrop)
    return {
      ...common,
      kind: 'drill-flow',
      mode: 'flow',
      tempoPct: t,
      range: rangeOf(song, from, to),
      octave: { kind: 'fixed', setting: part.octaveSetting[hk] },
      title: `${short(part)} · Spot drill, ${label}`,
      instruction: `${HAND_WORDS[hk]}, ${label} on a loop at ${t}%. ${C.cleanLoops} clean loops (${d.cleanLoops} so far), then it goes back in context.`,
      autoRepeat: true,
    }
  }
  const m0 = Math.max(1, d.measure - 1)
  const m1 = Math.min(song.measures.length, d.measure + 1)
  return {
    ...common,
    kind: 'drill-reinsert',
    mode: 'flow',
    tempoPct: ladder,
    range: rangeOf(song, measureStart(song, m0), measureEnd(song, m1)),
    octave: { kind: 'zones' },
    title: `${short(part)} · Spot drill, back in context`,
    instruction: `${HAND_WORDS[hk]}, one measure before ${label} through one after, at ${ladder}%. Closeness ${C.reinsertCloseness}+ and it's fixed.`,
    autoRepeat: false,
  }
}

export function fullSteps(song: Song, plan: LearningPlan, prog: SongProgress): { flow: Step; blind: Step } | null {
  if (!fullUnlocked(plan, prog)) return null
  const range = rangeOf(song, plan.parts[0].fromBeat, plan.parts.at(-1)!.toBeat)
  const base = { hands: 'both' as const, tempoPct: 100, range, octave: { kind: 'zones' as const }, accompaniment: false, autoRepeat: false }
  return {
    flow: { ...base, kind: 'full-flow', mode: 'flow', title: 'Full performance · In time', instruction: 'The whole song, both hands, at 100%. Closeness 90+ passes.' },
    blind: {
      ...base,
      kind: 'full-blind',
      mode: 'blind',
      title: 'Full performance · From memory',
      instruction: `The whole song from memory (tiles hidden) at 100%. Closeness ${LEARNING.mastery.closeness}+ on ${LEARNING.mastery.distinctDays} different days is mastery.`,
    },
  }
}

// ---------------------------------------------------------------------------------------------
// What's next
// ---------------------------------------------------------------------------------------------

const allStagesTo = (pp: PartProgress, n: StageNum) => (STAGES.slice(0, n) as { n: StageNum }[]).every((s) => pp.passed[s.n])

/** The stages a part still recommends, in order (a repeat of a learned part skips to 7). */
/** A repeat of a part already learned through Together in time starts at stage 7. */
export function skipsToTogether(plan: LearningPlan, prog: SongProgress, part: Part): boolean {
  const src = repeatSource(plan, part)
  return !!src && !!prog.parts[src.id]?.passed[7]
}

export function remainingStages(plan: LearningPlan, prog: SongProgress, part: Part): StageNum[] {
  const pp = partProgress(prog, part.id)
  const order: StageNum[] = skipsToTogether(plan, prog, part) ? [7, 8] : [1, 2, 3, 4, 5, 6, 7, 8]
  return order.filter((n) => !pp.passed[n])
}

export const chainOrder = (plan: LearningPlan) => (plan.chaining === 'forward' ? plan.parts : [...plan.parts].reverse())

/** Has this part finished its own ladder through stage 7? (Links unlock then.) */
export const togetherDone = (prog: SongProgress, part: Part) => !!prog.parts[part.id]?.passed[7]

export function fullUnlocked(plan: LearningPlan, prog: SongProgress): boolean {
  if (!plan.parts.every((p) => togetherDone(prog, p))) return false
  const last = chainOrder(plan).at(-1)!
  return !!prog.parts[last.id]?.link.cumPassed100
}

export const mastered = (prog: SongProgress) => !!prog.full.masteredAt

/** The next step for one part in the recommended order, or null when its learning is done. */
export function nextStepForPart(song: Song, plan: LearningPlan, prog: SongProgress, part: Part): Step | null {
  const pp = partProgress(prog, part.id)
  if (pp.drill) return drillStep(song, plan, prog, part)
  const rem = remainingStages(plan, prog, part)
  const first = rem[0]
  if (first !== undefined && first <= 7) return stageStep(plan, prog, part, first)
  if (rem.includes(8)) return stageStep(plan, prog, part, 8)
  const isFirst = chainOrder(plan)[0].id === part.id
  if (!isFirst && !pp.link.pairPassed) return pairLinkStep(song, plan, prog, part)
  if (!pp.link.cumPassed) return cumulativeStep(song, plan, prog, part)
  return null
}

/** The part the plan is currently teaching (first in chain order whose learning isn't done). */
export function currentPart(song: Song, plan: LearningPlan, prog: SongProgress): Part | null {
  for (const p of chainOrder(plan)) if (nextStepForPart(song, plan, prog, p)) return p
  return null
}

/** What Continue runs: an open drill, a due review, the current part's next step, then the finale. */
export function nextStep(song: Song, plan: LearningPlan, prog: SongProgress, now: Date): Step | null {
  const drilling = plan.parts
    .filter((p) => prog.parts[p.id]?.drill)
    .sort((a, b) => prog.parts[b.id].drill!.startedAt.localeCompare(prog.parts[a.id].drill!.startedAt))[0]
  if (drilling) return drillStep(song, plan, prog, drilling)
  const due = dueReviews(plan, prog, now)[0]
  if (due) return reviewStep(plan, prog, due)
  const cur = currentPart(song, plan, prog)
  if (cur) return nextStepForPart(song, plan, prog, cur)
  return finaleStep(song, plan, prog)
}

/** After every part is linked: the whole cumulative run at 100%, then Full Performance. */
export function finaleStep(song: Song, plan: LearningPlan, prog: SongProgress): Step | null {
  const last = chainOrder(plan).at(-1)!
  if (!fullUnlocked(plan, prog)) return cumulativeStep(song, plan, prog, last, 100)
  const full = fullSteps(song, plan, prog)!
  if (!prog.full.flowPassed) return full.flow
  if (!prog.full.masteredAt) return full.blind
  return null
}

export function dueReviews(plan: LearningPlan, prog: SongProgress, now: Date): Part[] {
  return plan.parts
    .filter((p) => prog.parts[p.id]?.passed[7] && isDue(prog.parts[p.id].review, now))
    .sort((a, b) => prog.parts[a.id].review.dueAt!.localeCompare(prog.parts[b.id].review.dueAt!))
}

/** How much of the song is connected: the longest cumulative run that passes from the chain's start. */
export function connected(song: Song, plan: LearningPlan, prog: SongProgress): { parts: number; fromMeasure: number; toMeasure: number; fraction: number } {
  const chain = chainOrder(plan)
  let k = 0
  for (let i = 0; i < chain.length; i++) if (prog.parts[chain[i].id]?.link.cumPassed) k = i + 1
  const total = plan.parts.at(-1)!.toBeat - plan.parts[0].fromBeat
  if (!k) return { parts: 0, fromMeasure: 0, toMeasure: 0, fraction: 0 }
  const ps = chain.slice(0, k)
  const from = Math.min(...ps.map((p) => p.fromBeat))
  const to = Math.max(...ps.map((p) => p.toBeat))
  return { parts: k, fromMeasure: measureOfBeat(song, from), toMeasure: measureOfBeat(song, to - EPS * 10), fraction: (to - from) / total }
}

// ---------------------------------------------------------------------------------------------
// Applying a run
// ---------------------------------------------------------------------------------------------

export type RunOutcome =
  | { type: 'listen' }
  | { type: 'wait'; clean: boolean; wrong: number }
  | { type: 'graded'; closeness: number; notes: number; tempoPct: number; errorSpots: Spot[]; attemptId?: string }

export type StepResult = {
  tone: 'pass' | 'up' | 'stay' | 'down' | 'retry'
  headline: string
  detail?: string
  stagePassed?: StageNum
  /** A trouble spot worth drilling (offered in a non-blocking banner). */
  drillOffer?: { partId: string; measure: number; beat: number; hand: HandSel; errorRuns: number }
  /** Drill loops: run the same step again straight away. */
  repeat?: boolean
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

function ladderText(move: LadderMove, tempo: number): Pick<StepResult, 'tone' | 'headline'> {
  if (move === 'up') return { tone: 'up', headline: `Passed: moving to ${tempo}%` }
  if (move === 'down') return { tone: 'down', headline: `Slowing to ${tempo}% to get it clean` }
  return { tone: 'retry', headline: `Try again at ${tempo}%` }
}

function passStage(pp: PartProgress, n: StageNum, now: Date) {
  if (!pp.passed[n]) pp.passed[n] = now.toISOString()
  if (n === 7 && !pp.review.dueAt) pp.review = startReview(now)
}

function recomputeStage(plan: LearningPlan, prog: SongProgress, part: Part) {
  const pp = partProgress(prog, part.id)
  pp.stage = remainingStages(plan, prog, part)[0] ?? 8
}

/**
 * Record a finished run of a step: stage passes, ladder moves, wait streaks, drills, links,
 * reviews, trouble spots, history. Pure: returns a new progress object and the result banner.
 */
export function applyRun(_song: Song, plan: LearningPlan, progress: SongProgress, step: Step, out: RunOutcome, now: Date): { progress: SongProgress; result: StepResult } {
  const prog = clone(progress)
  const C = LEARNING
  const part = step.partId ? plan.parts.find((p) => p.id === step.partId) : undefined
  const pp = part ? partProgress(prog, part.id) : undefined
  let result: StepResult = { tone: 'stay', headline: 'Run recorded' }
  const graded = out.type === 'graded' ? out : null
  if (pp && graded?.attemptId) pp.attemptIds.push(graded.attemptId)

  switch (step.kind) {
    case 'listen':
      passStage(pp!, 1, now)
      result = { tone: 'pass', headline: 'Listened', stagePassed: 1 }
      break

    case 'rh-notes':
    case 'lh-notes':
    case 'both-notes': {
      if (out.type !== 'wait') break
      const hk = handKey(step.hands)
      const n = step.stage!
      if (out.clean) {
        pp!.waitStreak[hk]++
        if (pp!.waitStreak[hk] >= C.waitCleanRuns) {
          passStage(pp!, n, now)
          result = { tone: 'pass', headline: `Passed: ${stageInfo(n).label.toLowerCase()}`, stagePassed: n }
        } else result = { tone: 'up', headline: `Clean run ${pp!.waitStreak[hk]} of ${C.waitCleanRuns}. Once more.` }
      } else {
        pp!.waitStreak[hk] = 0
        result = { tone: 'retry', headline: `${out.wrong} wrong key${out.wrong === 1 ? '' : 's'}: the streak starts again`, detail: 'Take it slowly; Wait mode never rushes you.' }
      }
      break
    }

    case 'rh-time':
    case 'lh-time':
    case 'both-time': {
      if (!graded) break
      const hk = handKey(step.hands)
      const n = step.stage!
      const key = String(n)
      pp!.bestCloseness[key] = Math.max(pp!.bestCloseness[key] ?? 0, graded.closeness)
      // The ladder moves from the tempo actually played (a repeat part starts above its stored rung).
      const lad = ladderStep({ tempo: step.tempoPct, lowStreak: pp!.lowStreak[hk] }, graded)
      pp!.ladderTempoPct[hk] = lad.tempo
      pp!.lowStreak[hk] = lad.lowStreak
      const gate = n === 7 ? C.stages.together : C.stages.oneHand
      result = ladderText(lad.move, lad.tempo)
      if (graded.closeness >= gate.closeness && graded.tempoPct >= gate.tempo) {
        passStage(pp!, n, now)
        result = { tone: 'pass', headline: `Passed: ${stageInfo(n).label.toLowerCase()}`, detail: `Closeness ${graded.closeness.toFixed(1)} at ${graded.tempoPct}%.`, stagePassed: n }
      }
      break
    }

    case 'memory': {
      if (!graded) break
      pp!.bestCloseness['8'] = Math.max(pp!.bestCloseness['8'] ?? 0, graded.closeness)
      const M = C.stages.memory
      if (graded.closeness >= M.closeness && graded.tempoPct >= M.tempo) {
        passStage(pp!, 8, now)
        result = { tone: 'pass', headline: 'Passed: memory', detail: 'You played it with the tiles hidden.', stagePassed: 8 }
      } else if (graded.closeness >= M.closeness) {
        pp!.memoryTempoPct = M.tempo
        result = { tone: 'up', headline: `Passed: moving to ${M.tempo}%` }
      } else result = { tone: 'retry', headline: `Try again at ${pp!.memoryTempoPct}%`, detail: 'If it slips, look back at the Together stage once, then try again.' }
      break
    }

    case 'drill-wait': {
      if (out.type !== 'wait' || !pp!.drill) break
      if (out.clean) {
        pp!.drill.phase = 'flow'
        result = { tone: 'up', headline: 'Clean. Now the same spot in time, on a loop.' }
      } else result = { tone: 'retry', headline: 'Once more, slowly' }
      break
    }

    case 'drill-flow': {
      if (!graded || !pp!.drill) break
      const clean = graded.notes >= 100 - 1e-6 && graded.closeness >= C.drill.cleanCloseness
      if (clean) pp!.drill.cleanLoops++
      if (pp!.drill.cleanLoops >= C.drill.cleanLoops) {
        pp!.drill.phase = 'reinsert'
        result = { tone: 'pass', headline: `${C.drill.cleanLoops} clean loops. Now back in context, with a measure either side.` }
      } else
        result = {
          tone: clean ? 'up' : 'retry',
          headline: clean ? `Clean loop ${pp!.drill.cleanLoops} of ${C.drill.cleanLoops}` : `Not clean yet (${pp!.drill.cleanLoops} of ${C.drill.cleanLoops})`,
          repeat: true,
        }
      break
    }

    case 'drill-reinsert': {
      if (!graded || !pp!.drill) break
      if (graded.closeness >= C.drill.reinsertCloseness) {
        const d = pp!.drill
        const rec = pp!.drills.find((x) => x.startedAt === d.startedAt)
        if (rec) rec.finishedAt = now.toISOString()
        pp!.recentRuns = pp!.recentRuns.map((r) => r.filter((s) => s.measure !== d.measure))
        pp!.troubleSpots = pp!.troubleSpots.filter((s) => s.measure !== d.measure)
        delete pp!.drill
        result = { tone: 'pass', headline: 'Spot fixed. Back to the full part.' }
      } else result = { tone: 'retry', headline: 'Again, in context' }
      break
    }

    case 'pair-link': {
      if (!graded) break
      pp!.bestCloseness.pair = Math.max(pp!.bestCloseness.pair ?? 0, graded.closeness)
      const lad = ladderStep({ tempo: pp!.link.pairTempo, lowStreak: pp!.link.pairLow }, graded)
      pp!.link.pairTempo = lad.tempo
      pp!.link.pairLow = lad.lowStreak
      result = ladderText(lad.move, lad.tempo)
      if (graded.closeness >= C.link.passCloseness && graded.tempoPct >= 100) {
        pp!.link.pairPassed ??= now.toISOString()
        result = { tone: 'pass', headline: 'Passed: the link is solid', detail: 'Next, a cumulative run from the start.' }
      }
      break
    }

    case 'cumulative': {
      if (!graded) break
      pp!.bestCloseness.cumulative = Math.max(pp!.bestCloseness.cumulative ?? 0, graded.closeness)
      const lad = ladderStep({ tempo: pp!.link.cumTempo, lowStreak: pp!.link.cumLow }, graded)
      pp!.link.cumTempo = lad.tempo
      pp!.link.cumLow = lad.lowStreak
      result = ladderText(lad.move, lad.tempo)
      if (graded.closeness >= C.link.passCloseness && graded.tempoPct >= C.link.cumulativeGateTempo) {
        const first = !pp!.link.cumPassed
        pp!.link.cumPassed ??= now.toISOString()
        if (graded.tempoPct >= 100) pp!.link.cumPassed100 ??= now.toISOString()
        result = {
          tone: 'pass',
          headline: graded.tempoPct >= 100 ? 'Passed at full tempo' : first ? `Passed at ${graded.tempoPct}%: on to the next part` : `Passed again at ${graded.tempoPct}%`,
          detail: graded.tempoPct < 100 ? '100% is the goal; it comes back in sessions.' : undefined,
        }
      }
      break
    }

    case 'review': {
      if (!graded) break
      const r = applyReview(pp!.review, graded.closeness, now)
      pp!.review = r.review
      if (r.outcome === 'advance') result = { tone: 'pass', headline: `Review passed: next in ${r.review.intervalDays} day${r.review.intervalDays === 1 ? '' : 's'}` }
      else if (r.outcome === 'repeat') result = { tone: 'stay', headline: `Review again in ${r.review.intervalDays} day${r.review.intervalDays === 1 ? '' : 's'}` }
      else {
        delete pp!.passed[7]
        delete pp!.passed[8]
        pp!.ladderTempoPct.both = C.review.resetTempo
        pp!.lowStreak.both = 0
        result = { tone: 'down', headline: `This part slipped: back to Together in time at ${C.review.resetTempo}%`, detail: 'Review again tomorrow.' }
      }
      break
    }

    case 'blind-check': {
      if (!graded) break
      pp!.blindCheckedAt = now.toISOString()
      pp!.bestCloseness['8'] = Math.max(pp!.bestCloseness['8'] ?? 0, graded.closeness)
      if (graded.closeness >= C.stages.memory.closeness) {
        passStage(pp!, 8, now)
        result = { tone: 'pass', headline: 'Memory check passed' }
      } else result = { tone: 'retry', headline: 'Memory check: not yet', detail: 'Try the Memory stage on this part soon.' }
      break
    }

    case 'full-flow': {
      if (!graded) break
      prog.full.flowBest = Math.max(prog.full.flowBest, graded.closeness)
      if (graded.closeness >= C.mastery.closeness && graded.tempoPct >= 100) {
        prog.full.flowPassed ??= now.toISOString()
        result = { tone: 'pass', headline: 'Passed: the whole song in time', detail: 'Last stage: the whole song from memory.' }
      } else result = { tone: 'retry', headline: 'Try again at 100%' }
      break
    }

    case 'full-blind': {
      if (!graded) break
      prog.full.blindRuns.push({ at: now.toISOString(), closeness: graded.closeness, tempo: graded.tempoPct })
      const days = new Set(prog.full.blindRuns.filter((r) => r.closeness >= C.mastery.closeness && r.tempo >= C.mastery.tempo).map((r) => dayKey(r.at)))
      if (days.size >= C.mastery.distinctDays) {
        prog.full.masteredAt ??= now.toISOString()
        result = { tone: 'pass', headline: 'Mastered', detail: 'From memory at full tempo, on two different days.' }
      } else if (graded.closeness >= C.mastery.closeness) result = { tone: 'up', headline: 'From memory, 1 of 2 days', detail: 'Do it again on another day.' }
      else result = { tone: 'retry', headline: 'Try again from memory' }
      break
    }
  }

  // Trouble spots: every Flow run records where errors happened, per part it covered.
  if (graded && step.mode === 'flow' && !step.kind.startsWith('drill')) {
    const offer = recordErrors(plan, prog, step, graded.errorSpots)
    const busy = plan.parts.some((p) => prog.parts[p.id]?.drill)
    if (offer && !busy) result.drillOffer = offer
  }

  if (part) {
    recomputeStage(plan, prog, part)
    pp!.history.push({
      at: now.toISOString(),
      kind: step.kind,
      tempo: step.tempoPct,
      ...(graded ? { closeness: graded.closeness } : {}),
      passed: result.tone === 'pass',
      text: result.headline,
    })
    if (pp!.history.length > 200) pp!.history.splice(0, pp!.history.length - 200)
  }
  return { progress: prog, result }
}

/** Add one run's error spots to every part it covered; return the worst new trouble spot. */
function recordErrors(plan: LearningPlan, prog: SongProgress, step: Step, spots: Spot[]): StepResult['drillOffer'] {
  const C = LEARNING.drill
  let offer: StepResult['drillOffer']
  const covered = plan.parts.filter((p) => p.fromBeat < step.range.toBeat - EPS && p.toBeat > step.range.fromBeat + EPS)
  for (const p of covered) {
    const pp = partProgress(prog, p.id)
    const mine = spots.filter((s) => s.measure >= p.startMeasure && s.measure <= p.endMeasure)
    pp.recentRuns.push(dedupe(mine))
    if (pp.recentRuns.length > C.window) pp.recentRuns.splice(0, pp.recentRuns.length - C.window)
    const counts = new Map<number, { n: number; beats: number[] }>()
    for (const run of pp.recentRuns)
      for (const s of run) {
        const c = counts.get(s.measure) ?? { n: 0, beats: [] }
        c.n++
        c.beats.push(s.beat)
        counts.set(s.measure, c)
      }
    pp.troubleSpots = [...counts.entries()]
      .filter(([, c]) => c.n >= C.threshold)
      .map(([measure, c]) => ({ measure, beat: mode(c.beats), errorRuns: c.n }))
      .sort((a, b) => b.errorRuns - a.errorRuns)
    const worst = pp.troubleSpots.find((s) => mine.some((m) => m.measure === s.measure))
    if (worst && (!offer || worst.errorRuns > offer.errorRuns)) offer = { partId: p.id, ...worst, hand: step.hands }
  }
  return offer
}

const dedupe = (spots: Spot[]) => {
  const seen = new Map<number, Spot>()
  for (const s of spots) if (!seen.has(s.measure)) seen.set(s.measure, s)
  return [...seen.values()]
}
const mode = (xs: number[]) => {
  const c = new Map<number, number>()
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
}

/** Start a Spot Drill on a trouble spot. */
export function startDrill(progress: SongProgress, partId: string, spot: { measure: number; beat: number; hand: HandSel }, now: Date): SongProgress {
  const prog = clone(progress)
  const pp = partProgress(prog, partId)
  pp.drill = { measure: spot.measure, beat: spot.beat, hand: spot.hand, phase: 'wait', cleanLoops: 0, startedAt: now.toISOString() }
  pp.drills.push({ measure: spot.measure, beat: spot.beat, hand: spot.hand, startedAt: now.toISOString() })
  return prog
}

export function cancelDrill(progress: SongProgress, partId: string): SongProgress {
  const prog = clone(progress)
  delete partProgress(prog, partId).drill
  return prog
}

/** The status of a stage dot on the Learning Path. */
export type StageStatus = 'passed' | 'skipped' | 'current' | 'todo'

/** With the plan, stages a repeat part skips (its source is learned) read 'skipped'. */
export function stageStatus(prog: SongProgress, part: Part, n: StageNum, plan?: LearningPlan): StageStatus {
  const pp = prog.parts[part.id]
  if (pp?.passed[n]) return 'passed'
  if (plan && n < 7 && skipsToTogether(plan, prog, part)) return 'skipped'
  const current = plan ? remainingStages(plan, prog, part)[0] : (pp?.stage ?? 1)
  return current === n ? 'current' : 'todo'
}

/** Group status for the five dots: Listen, RH, LH, Together, Memory. */
export function groupStatus(
  prog: SongProgress,
  part: Part,
  group: (typeof STAGES)[number]['group'],
  plan?: LearningPlan,
): 'passed' | 'skipped' | 'partial' | 'current' | 'todo' {
  const ns = STAGES.filter((s) => s.group === group).map((s) => s.n)
  const st = ns.map((n) => stageStatus(prog, part, n, plan))
  if (st.every((s) => s === 'skipped')) return 'skipped'
  if (st.every((s) => s === 'passed' || s === 'skipped')) return 'passed'
  if (st.includes('current')) return 'current'
  if (st.includes('passed')) return 'partial'
  return 'todo'
}

export { allStagesTo }
