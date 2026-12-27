import { afterEach, describe, expect, it } from 'vitest'
import { GRADING } from '@/grading/grading.config'
import { holdSlope, liveWindows, setJudging, timingZeroAtMs } from '@/grading/judging'

const standard = { timing: 'standard', hold: 'standard', ornaments: 'strict' } as const

describe('judging settings', () => {
  afterEach(() => setJudging(standard))
  it('standard leaves the configured windows alone', () => {
    expect(liveWindows(standard).perfectMs).toBe(GRADING.live.perfectMs)
    expect(timingZeroAtMs(standard)).toBe(GRADING.timing.zeroAtMs)
    expect(holdSlope(standard)).toBe(1)
  })
  it('tight and forgiving scale every live window and the timing zero point', () => {
    const t = liveWindows({ ...standard, timing: 'tight' })
    const f = liveWindows({ ...standard, timing: 'forgiving' })
    expect(t.goodMs).toBeCloseTo(GRADING.live.goodMs * 0.75)
    expect(f.greatMs).toBeCloseTo(GRADING.live.greatMs * 1.35)
    expect(t.perfectMs < GRADING.live.perfectMs && f.perfectMs > GRADING.live.perfectMs).toBe(true)
  })
  it('the current setting is the default argument', () => {
    setJudging({ ...standard, hold: 'relaxed', timing: 'forgiving' })
    expect(holdSlope()).toBe(0.6)
    expect(timingZeroAtMs()).toBeCloseTo(GRADING.timing.zeroAtMs * 1.35)
  })
})
