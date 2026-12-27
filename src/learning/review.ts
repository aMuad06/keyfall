import { LEARNING } from './learning.config'

export type ReviewState = { intervalDays: number; dueAt?: string; level?: number }

const DAY = 86_400_000
const addDays = (now: Date, days: number) => new Date(now.getTime() + days * DAY).toISOString()

/** A part that just completed stage 7 starts its review schedule at the first interval. */
export function startReview(now: Date, cfg = LEARNING.review): ReviewState {
  return { level: 0, intervalDays: cfg.intervalsDays[0], dueAt: addDays(now, cfg.intervalsDays[0]) }
}

export type ReviewOutcome = 'advance' | 'repeat' | 'reset'

/**
 * After a review run: ≥ advanceAt moves to the next interval (1, 3, 7, 14, 30 days, then stays
 * at 30); below resetBelow goes back to 1 day (and the caller drops the part to stage 7);
 * in between, the same interval again from today.
 */
export function applyReview(state: ReviewState, closeness: number, now: Date, cfg = LEARNING.review): { review: ReviewState; outcome: ReviewOutcome } {
  const ivs = cfg.intervalsDays
  const level = state.level ?? Math.max(0, ivs.indexOf(state.intervalDays as (typeof ivs)[number]))
  if (closeness >= cfg.advanceAt) {
    const next = Math.min(ivs.length - 1, level + 1)
    return { review: { level: next, intervalDays: ivs[next], dueAt: addDays(now, ivs[next]) }, outcome: 'advance' }
  }
  if (closeness < cfg.resetBelow) return { review: { level: 0, intervalDays: ivs[0], dueAt: addDays(now, ivs[0]) }, outcome: 'reset' }
  return { review: { level, intervalDays: ivs[level], dueAt: addDays(now, ivs[level]) }, outcome: 'repeat' }
}

export const isDue = (r: ReviewState, now: Date) => !!r.dueAt && new Date(r.dueAt).getTime() <= now.getTime()

/** Local calendar day, for "twice on different days". */
export const dayKey = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
