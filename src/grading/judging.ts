import { GRADING } from './grading.config'

/**
 * Player-chosen strictness (Settings → Judging), applied on top of GRADING:
 * - timing scales the live hit windows and the onset error at which timing credit reaches 0;
 * - hold sets how steeply Duration falls off for holding too short or too long;
 * - ornaments: lenient leaves grace notes, trills, mordents and turns ungraded (drawn, not judged).
 */
export type JudgingSettings = {
  timing: 'tight' | 'standard' | 'forgiving'
  hold: 'strict' | 'standard' | 'relaxed'
  ornaments: 'strict' | 'lenient'
}

export const TIMING_SCALE = { tight: 0.75, standard: 1, forgiving: 1.35 } as const
export const HOLD_SLOPE = { strict: 1.5, standard: 1, relaxed: 0.6 } as const

let current: JudgingSettings = { timing: 'standard', hold: 'standard', ornaments: 'strict' }

export function setJudging(j: JudgingSettings) {
  current = { ...j }
}
export const judging = (): Readonly<JudgingSettings> => current

/** Live judge windows for the current timing setting. */
export function liveWindows(j: JudgingSettings = current) {
  const k = TIMING_SCALE[j.timing]
  const w = GRADING.live
  return { ...w, perfectMs: w.perfectMs * k, greatMs: w.greatMs * k, goodMs: w.goodMs * k, lateMissMs: w.lateMissMs * k, earlyMs: w.earlyMs * k }
}

export const timingZeroAtMs = (j: JudgingSettings = current) => GRADING.timing.zeroAtMs * TIMING_SCALE[j.timing]
export const holdSlope = (j: JudgingSettings = current) => HOLD_SLOPE[j.hold]
