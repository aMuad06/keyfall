import type { Song } from '@/songs/types'
import { measureLabel } from '@/songs/measures'
import { beatToSeconds } from '@/songs/tempo'
import { LEARNING } from './learning.config'
import type { LearningPlan, Part } from './parts'
import {
  blindCheckStep,
  chainOrder,
  connected,
  cumulativeStep,
  currentPart,
  drillStep,
  dueReviews,
  finaleStep,
  nextStepForPart,
  reviewStep,
  STAGES,
  togetherDone,
  type SongProgress,
  type Step,
} from './engine'

export type SessionBlock = { kind: 'review' | 'new' | 'cumulative' | 'blind-check'; partId: string; minutes: number; label: string }

export type DailySession = {
  startedAt: string
  minutes: number
  blocks: SessionBlock[]
  index: number
  blockStartedAt: string
  runsInBlock: number
  /** Progress when the session started, for the end-of-session summary. */
  snapshot: SongProgress
}

const short = (p: Part) => p.name.split(' · ')[0]

/** Estimated seconds for one run of a step, including the pre-run card and report. */
export function runSeconds(song: Song, step: Step): number {
  const music = (beatToSeconds(song, step.range.toBeat) - beatToSeconds(song, step.range.fromBeat)) * (100 / step.tempoPct)
  const slow = step.mode === 'wait' ? LEARNING.session.waitSlowdown : step.mode === 'listen' ? 3 : 1
  return music * slow + LEARNING.session.overheadSec
}

/**
 * Today's plan for a session of `minutes`: warm-up review of 1–2 due parts, new work on the
 * current part (with a second review mixed in for longer sessions), a cumulative run, and one
 * quick memory check on something already learned.
 */
export function buildSession(song: Song, plan: LearningPlan, prog: SongProgress, now: Date, minutes: number): SessionBlock[] {
  const S = LEARNING.session
  const blocks: SessionBlock[] = []
  const cur = currentPart(song, plan, prog)
  const reviews = dueReviews(plan, prog, now)
    .filter((p) => p.id !== cur?.id)
    .slice(0, minutes >= 30 ? S.warmupReviews : 1)
  const reviewBlocks = reviews.map((p) => ({ kind: 'review' as const, partId: p.id, minutes: Math.max(1, Math.ceil((runSeconds(song, reviewStep(plan, prog, p)) * 1.5) / 60)), label: `Review ${short(p)}` }))

  // Cumulative run: the furthest part in the chain that has reached stage 7.
  const linked = chainOrder(plan).filter((p) => togetherDone(prog, p))
  const cumPart = linked.at(-1)
  const cumStep = cumPart ? cumulativeStep(song, plan, prog, cumPart) : null
  const cumBlock = cumStep && cumPart ? { kind: 'cumulative' as const, partId: cumPart.id, minutes: Math.max(1, Math.ceil(runSeconds(song, cumStep) / 60)), label: cumStep.title } : null

  // Memory check: a learned part other than the current one, least recently checked.
  const learned = plan.parts
    .filter((p) => p.id !== cur?.id && togetherDone(prog, p))
    .sort((a, b) => (prog.parts[a.id].blindCheckedAt ?? '').localeCompare(prog.parts[b.id].blindCheckedAt ?? ''))
  const check = learned[0]
  const checkBlock = check ? { kind: 'blind-check' as const, partId: check.id, minutes: Math.max(1, Math.ceil(runSeconds(song, blindCheckStep(plan, prog, check)) / 60)), label: `Memory check ${short(check)}` } : null

  const fixed = reviewBlocks.reduce((a, b) => a + b.minutes, 0) + (cumBlock?.minutes ?? 0) + (checkBlock?.minutes ?? 0)
  const newMinutes = Math.max(Math.round(minutes * 0.35), minutes - fixed)
  const newLabel = cur ? `New work: ${cur.name}` : 'Full performance'
  const newBlock = (m: number): SessionBlock => ({ kind: 'new', partId: cur?.id ?? '', minutes: m, label: newLabel })

  if (reviewBlocks[0]) blocks.push(reviewBlocks[0])
  if (reviewBlocks[1]) {
    // Mix: review, new, review, new, instead of stacking one part.
    const half = Math.round(newMinutes / 2)
    blocks.push(newBlock(half), reviewBlocks[1], newBlock(newMinutes - half))
  } else blocks.push(newBlock(newMinutes))
  if (cumBlock) blocks.push(cumBlock)
  if (checkBlock) blocks.push(checkBlock)
  return blocks
}

export function startSession(song: Song, plan: LearningPlan, prog: SongProgress, now: Date, minutes: number): DailySession {
  return {
    startedAt: now.toISOString(),
    minutes,
    blocks: buildSession(song, plan, prog, now, minutes),
    index: 0,
    blockStartedAt: now.toISOString(),
    runsInBlock: 0,
    snapshot: JSON.parse(JSON.stringify(prog)),
  }
}

/**
 * The step the session wants now, advancing past finished blocks (time used up for new work,
 * one run for the others). Returns the updated session; step null means the session is done.
 */
export function sessionStep(song: Song, plan: LearningPlan, prog: SongProgress, session: DailySession, now: Date): { session: DailySession; step: Step | null; block: SessionBlock | null } {
  const s = { ...session }
  const advance = () => {
    s.index++
    s.blockStartedAt = now.toISOString()
    s.runsInBlock = 0
  }
  while (s.index < s.blocks.length) {
    const b = s.blocks[s.index]
    const part = plan.parts.find((p) => p.id === b.partId)
    let step: Step | null = null
    if (b.kind === 'new') {
      const elapsed = (now.getTime() - new Date(s.blockStartedAt).getTime()) / 60000
      if (elapsed >= b.minutes && s.runsInBlock > 0) {
        advance()
        continue
      }
      // The current part can move on during the block (a cumulative pass): follow it.
      const drilling = plan.parts.find((p) => prog.parts[p.id]?.drill)
      const cur = currentPart(song, plan, prog)
      step = drilling ? drillStep(song, plan, prog, drilling) : cur ? nextStepForPart(song, plan, prog, cur) : finaleStep(song, plan, prog)
    } else if (s.runsInBlock === 0 && part) {
      if (b.kind === 'review') step = reviewStep(plan, prog, part)
      else if (b.kind === 'cumulative') step = cumulativeStep(song, plan, prog, part)
      else step = blindCheckStep(plan, prog, part)
    }
    if (step) return { session: s, step, block: b }
    advance()
  }
  return { session: s, step: null, block: null }
}

export const recordSessionRun = (s: DailySession): DailySession => ({ ...s, runsInBlock: s.runsInBlock + 1 })

/** End-of-session summary: what moved up a stage, tempo gains, spots drilled, what's due tomorrow. */
export function sessionSummary(song: Song, plan: LearningPlan, before: SongProgress, after: SongProgress, startedAt: string, now: Date): string[] {
  const lines: string[] = []
  for (const p of plan.parts) {
    const a = before.parts[p.id]
    const b = after.parts[p.id]
    if (!b) continue
    const newly = STAGES.filter((s) => b.passed[s.n] && !a?.passed[s.n])
    if (newly.length) lines.push(`${short(p)}: passed ${newly.map((s) => s.label.toLowerCase()).join(', ')}`)
    for (const h of ['R', 'L', 'both'] as const) {
      const t0 = a?.ladderTempoPct[h] ?? LEARNING.ladder.start
      const t1 = b.ladderTempoPct[h]
      // The ladder holds the tempo of the next run, so say so: a pass at 80% leaves it at 90%.
      if (t1 > t0) lines.push(`${short(p)} ${h === 'both' ? 'together' : h === 'R' ? 'right hand' : 'left hand'}: started at ${t0}%, next run at ${t1}%`)
    }
    const drilled = b.drills.filter((d) => d.finishedAt && d.finishedAt >= startedAt)
    for (const d of drilled) lines.push(`${short(p)}: fixed the spot in measure ${measureLabel(song, d.measure)}`)
  }
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(23, 59, 59, 999)
  const dueBy = (t: Date) => plan.parts.filter((p) => {
    const r = after.parts[p.id]?.review
    return r?.dueAt && new Date(r.dueAt) <= t
  })
  const dueNow = dueBy(now)
  const due = dueBy(tomorrow).filter((p) => !dueNow.includes(p))
  if (!lines.length) lines.push('No stage changes this time. That is normal: steady runs are what move the ladder next time.')
  const c = connected(song, plan, after)
  if (c.parts) lines.push(`Connected: measures ${song.measures[c.fromMeasure - 1]?.number}–${song.measures[c.toMeasure - 1]?.number} (${Math.round(c.fraction * 100)}% of the song)`)
  if (dueNow.length) lines.push(`Still due for review: ${dueNow.map(short).join(', ')}`)
  lines.push(due.length ? `Due tomorrow: ${due.map(short).join(', ')}` : 'Nothing else due for review tomorrow.')
  return lines
}
