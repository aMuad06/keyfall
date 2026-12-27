import { GRADING } from './grading.config'
import type { PlayedNote, RefNote } from './types'

/** played ≈ slope · reference + intercept (ms). slope > 1 means the player was slower. */
export type Fit = { slope: number; intercept: number }

const median = (xs: number[]): number => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Theil–Sen: median of pairwise slopes, robust to a few wild points. Pairs are subsampled past ~40k. */
export function theilSen(xs: number[], ys: number[]): Fit | null {
  const n = xs.length
  if (n < 2) return null
  const slopes: number[] = []
  const stride = Math.max(1, Math.floor((n * (n - 1)) / 2 / 40000))
  let k = 0
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (k++ % stride) continue
      const dx = xs[j] - xs[i]
      if (Math.abs(dx) > 1) slopes.push((ys[j] - ys[i]) / dx)
    }
  }
  if (!slopes.length) return { slope: 1, intercept: median(ys.map((y, i) => y - xs[i])) }
  const slope = median(slopes)
  return { slope, intercept: median(ys.map((y, i) => y - slope * xs[i])) }
}

export type Match = { ref: RefNote; played: PlayedNote; rawErrorMs: number; fitErrorMs: number }
export type Alignment = {
  fit: Fit
  matches: Match[]
  wrong: { ref: RefNote; played: PlayedNote }[]
  missed: RefNote[]
  extra: PlayedNote[]
}

/**
 * Step 1 of the report: a global linear fit of played onsets against reference onsets,
 * from notes that clearly match. Walks forward so a player who drifts slower or faster
 * is followed, starting from the median offset of the first few notes.
 */
export function globalFit(ref: RefNote[], played: PlayedNote[], cfg = GRADING.align): Fit {
  const byPitch = new Map<number, PlayedNote[]>()
  for (const p of played) (byPitch.get(p.midi) ?? byPitch.set(p.midi, []).get(p.midi)!).push(p)
  const nearest = (r: RefNote, at: number, window: number, used?: Set<PlayedNote>) => {
    let best: PlayedNote | null = null
    for (const p of byPitch.get(r.midi) ?? []) {
      if (used?.has(p)) continue
      const d = Math.abs(p.onMs - at)
      if (d <= window && (!best || d < Math.abs(best.onMs - at))) best = p
    }
    return best
  }

  const anchors: number[] = []
  for (const r of ref.slice(0, cfg.anchorCount)) {
    const p = nearest(r, r.onMs, cfg.anchorWindowMs)
    if (p) anchors.push(p.onMs - r.onMs)
  }
  let fit: Fit = { slope: 1, intercept: anchors.length ? median(anchors) : 0 }

  const xs: number[] = []
  const ys: number[] = []
  const used = new Set<PlayedNote>()
  for (const r of ref) {
    const p = nearest(r, fit.slope * r.onMs + fit.intercept, cfg.fitWindowMs, used)
    if (!p) continue
    used.add(p)
    xs.push(r.onMs)
    ys.push(p.onMs)
    if (xs.length >= 4 && xs.length % 8 === 0) fit = theilSen(xs, ys) ?? fit
  }
  return theilSen(xs, ys) ?? fit
}

/**
 * Step 2: Needleman–Wunsch alignment of onset-ordered reference and played notes, after the
 * fit. Same pitch close in time = match; different pitch at the same moment = wrong note;
 * leftovers are missed (reference) or extra (played). Simultaneous notes are ordered by
 * pitch on both sides, so chords compare as sets regardless of which finger landed first.
 */
export function alignAttempt(refIn: RefNote[], playedIn: PlayedNote[], cfg = GRADING.align): Alignment {
  const ref = [...refIn].sort((a, b) => a.onMs - b.onMs || a.midi - b.midi)
  const fit = globalFit(ref, [...playedIn].sort((a, b) => a.onMs - b.onMs), cfg)
  const toRef = (p: PlayedNote) => (p.onMs - fit.intercept) / fit.slope

  // Cluster near-simultaneous played notes, then order each cluster by pitch.
  const sorted = [...playedIn].sort((a, b) => a.onMs - b.onMs)
  const keyed: { p: PlayedNote; cluster: number }[] = []
  let cluster = -1
  let clusterStart = -Infinity
  for (const p of sorted) {
    if (p.onMs - clusterStart > cfg.chordClusterMs) {
      cluster++
      clusterStart = p.onMs
    }
    keyed.push({ p, cluster })
  }
  keyed.sort((a, b) => a.cluster - b.cluster || a.p.midi - b.p.midi)
  const played = keyed.map((k) => k.p)

  const n = ref.length
  const m = played.length
  const W = m + 1
  const cost = new Float64Array((n + 1) * W)
  const dir = new Uint8Array((n + 1) * W) // 1 diag, 2 up (missed ref), 3 left (extra played)
  for (let i = 1; i <= n; i++) {
    cost[i * W] = i * cfg.gapCost
    dir[i * W] = 2
  }
  for (let j = 1; j <= m; j++) {
    cost[j] = j * cfg.gapCost
    dir[j] = 3
  }
  const pairCost = (r: RefNote, p: PlayedNote) => {
    const dt = Math.abs(toRef(p) - r.onMs)
    if (r.midi === p.midi) return dt <= cfg.matchWindowMs ? 0.5 * (dt / cfg.matchWindowMs) : Infinity
    return dt <= cfg.simultaneousMs ? cfg.substitutionCost : Infinity
  }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const diag = cost[(i - 1) * W + j - 1] + pairCost(ref[i - 1], played[j - 1])
      const up = cost[(i - 1) * W + j] + cfg.gapCost
      const left = cost[i * W + j - 1] + cfg.gapCost
      let best = diag
      let d = 1
      if (up < best) {
        best = up
        d = 2
      }
      if (left < best) {
        best = left
        d = 3
      }
      cost[i * W + j] = best
      dir[i * W + j] = d
    }
  }

  const out: Alignment = { fit, matches: [], wrong: [], missed: [], extra: [] }
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const d = dir[i * W + j]
    if (d === 1) {
      const r = ref[i - 1]
      const p = played[j - 1]
      if (r.midi === p.midi)
        out.matches.push({ ref: r, played: p, rawErrorMs: p.onMs - r.onMs, fitErrorMs: toRef(p) - r.onMs })
      else out.wrong.push({ ref: r, played: p })
      i--
      j--
    } else if (d === 2) {
      out.missed.push(ref[--i])
    } else {
      out.extra.push(played[--j])
    }
  }
  out.matches.reverse()
  out.wrong.reverse()
  out.missed.reverse()
  out.extra.reverse()
  return out
}
