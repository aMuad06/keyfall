import { LEARNING } from './learning.config'

export type LadderState = { tempo: number; lowStreak: number }
export type LadderMove = 'up' | 'down' | 'stay'

/**
 * Tempo ladder: up one step after a clean, close run; down one step after two weak runs in a
 * row; never below the floor or above 100%. Accuracy before speed.
 */
export function ladderStep(state: LadderState, run: { closeness: number; notes: number }, cfg = LEARNING.ladder): LadderState & { move: LadderMove } {
  if (run.closeness >= cfg.upCloseness && run.notes >= cfg.upNotes) {
    const tempo = Math.min(cfg.ceiling, state.tempo + cfg.step)
    return { tempo, lowStreak: 0, move: tempo > state.tempo ? 'up' : 'stay' }
  }
  if (run.closeness < cfg.downBelow) {
    const lowStreak = state.lowStreak + 1
    if (lowStreak >= cfg.downAfter) {
      const tempo = Math.max(cfg.floor, state.tempo - cfg.step)
      return { tempo, lowStreak: 0, move: tempo < state.tempo ? 'down' : 'stay' }
    }
    return { tempo: state.tempo, lowStreak, move: 'stay' }
  }
  return { tempo: state.tempo, lowStreak: 0, move: 'stay' }
}

/** The ladder's steps, for display: 40 … 100. */
export function ladderSteps(cfg = LEARNING.ladder): number[] {
  const out: number[] = []
  for (let t = cfg.floor; t <= cfg.ceiling; t += cfg.step) out.push(t)
  return out
}
