import { create } from 'zustand'
import type { LabelMode } from '@/game/keyboard-renderer'
import type { GameMode } from '@/game/session'
import type { Chart, HandSel } from '@/game/chart'
import type { Attempt } from '@/grading/types'
import type { Report } from '@/grading/score'
import { loadSetting, saveSetting } from './persist'

export type GamePrefs = {
  mode: GameMode
  tempoPct: number
  startMeasure: number
  endMeasure: number
  /** Seconds of music visible on the highway (sets the constant scroll speed). */
  visibleSec: number
  labels: LabelMode
  countIn: boolean
  loop: boolean
  hands: HandSel
}

export const DEFAULT_PREFS: GamePrefs = {
  mode: 'flow',
  tempoPct: 70,
  startMeasure: 1,
  endMeasure: 46,
  visibleSec: 3,
  labels: 'c-only',
  countIn: false,
  loop: false,
  hands: 'both',
}

type GameState = {
  prefs: GamePrefs
  /** The last graded run, shown on the report screen. */
  result: { attempt: Attempt; report: Report; chart: Chart } | null
  attempts: Attempt[]
}

export const useGame = create<GameState>(() => ({ prefs: DEFAULT_PREFS, result: null, attempts: [] }))

export async function loadGamePrefs() {
  const p = await loadSetting<Partial<GamePrefs>>('game', {})
  useGame.setState({ prefs: { ...DEFAULT_PREFS, ...p } })
}

export function setPrefs(p: Partial<GamePrefs>) {
  const prefs = { ...useGame.getState().prefs, ...p }
  useGame.setState({ prefs })
  saveSetting('game', prefs)
}

export async function loadAttempts(songId: string) {
  const list = ((await window.keyfall?.attempts.list(songId)) ?? []) as Attempt[]
  useGame.setState({ attempts: list })
  return list
}

export async function saveAttempt(a: Attempt) {
  await window.keyfall?.attempts.save(a.songId, a)
  useGame.setState((s) => ({ attempts: [...s.attempts, a] }))
}
