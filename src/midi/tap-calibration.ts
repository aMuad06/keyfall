export type TapAnalysis = {
  /** Offset per beat in ms (tap - beat; negative = early), null if that beat got no tap. */
  offsets: (number | null)[]
  valid: number
  medianMs: number
  /** Median absolute deviation: how consistent the taps were. */
  spreadMs: number
  ok: boolean
}

export const MIN_VALID_TAPS = 10

const median = (xs: number[]) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Match taps to the beats they were aimed at. Each beat takes the closest tap within
 * 40% of a beat interval; a tap can only count once. The median offset is robust to
 * the odd stray tap and becomes the input offset.
 */
export function analyzeTaps(beats: number[], taps: number[], intervalMs: number): TapAnalysis {
  const window = intervalMs * 0.4
  const used = new Set<number>()
  const offsets = beats.map((b): number | null => {
    let bestIdx = -1
    for (let i = 0; i < taps.length; i++) {
      if (used.has(i)) continue
      const d = taps[i] - b
      if (Math.abs(d) <= window && (bestIdx < 0 || Math.abs(d) < Math.abs(taps[bestIdx] - b))) bestIdx = i
    }
    if (bestIdx < 0) return null
    used.add(bestIdx)
    return taps[bestIdx] - b
  })
  const valid = offsets.filter((o): o is number => o !== null)
  const med = median(valid)
  const spread = median(valid.map((o) => Math.abs(o - med)))
  return { offsets, valid: valid.length, medianMs: med, spreadMs: spread, ok: valid.length >= MIN_VALID_TAPS }
}
