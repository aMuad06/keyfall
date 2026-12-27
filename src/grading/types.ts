import type { Hand } from '@/songs/types'

/** One played key, as recorded. Times are ms from the start tile, latency-corrected. */
export type PlayedNote = { midi: number; onMs: number; offMs: number; velocity: number }

export type AttemptMode = 'flow' | 'classic' | 'blind'

export type Attempt = {
  id: string
  songId: string
  createdAt: string
  mode: AttemptMode
  practiceTempoPct: number
  section: { startMeasure: number; endMeasure: number; fromBeat?: number; toBeat?: number }
  /** Hands played (one-hand practice is graded on that hand only). Absent = both. */
  hands?: 'both' | 'R' | 'L'
  /** Set when the run was a Learning Path step. */
  step?: { kind: string; partId?: string; stage?: number }
  inputOffsetMs: number
  events: PlayedNote[]
  pedal: { downAt: number; upAt: number }[]
  /** Cached result so the progress chart doesn't need to regrade every attempt. */
  summary?: { closeness: number; grade: string; completed: boolean }
}

/** "Perfect playing": one reference note at the practice tempo. */
export type RefNote = {
  id: string
  midi: number
  onMs: number
  offMs: number
  /** Tap tiles have no hold requirement and no Duration score. */
  tap: boolean
  hand: Hand
  /** Parsed measure index (for heatmap and loops) and a human label. */
  measure: number
  label: string
}
