import { create } from 'zustand'
import { buildSong, loadSongSource, type SongSource } from '@/songs/load'
import type { Song } from '@/songs/types'
import { proposeParts, validatePlan, type Device, type LearningPlan } from '@/learning/parts'
import {
  applyRun,
  cancelDrill,
  newSongProgress,
  nextStep,
  startDrill,
  type RunOutcome,
  type SongProgress,
  type Step,
  type StepResult,
} from '@/learning/engine'
import { recordSessionRun, sessionStep, sessionSummary, startSession, type DailySession, type SessionBlock } from '@/learning/session-plan'
import type { HandSel } from '@/game/chart'
import { useDevice } from './device'
import { loadSetting, saveSetting } from './persist'

export type LearningPrefs = {
  /** One-hand stages: the app plays the other hand softly (off by default; never graded). */
  accompaniment: boolean
  /** One-hand stages: hide the other hand's outlines. */
  hideOther: boolean
}

type Stored = { version: 1; progress: SongProgress; plan?: LearningPlan; session?: DailySession | null }

type LearningState = {
  songId: string | null
  song: Song | null
  source: SongSource | null
  plan: LearningPlan | null
  progress: SongProgress | null
  /** The step the game screen runs (null = Free Practice). */
  active: Step | null
  /** Result banner for the last finished step (report screen, Wait overlay). */
  lastResult: { step: Step; result: StepResult; at: string; attemptId?: string } | null
  session: DailySession | null
  sessionBlock: SessionBlock | null
  /** Shown when a session ends. */
  summary: string[] | null
  prefs: LearningPrefs
  selectedPart: string | null
}

export const useLearning = create<LearningState>(() => ({
  songId: null,
  song: null,
  source: null,
  plan: null,
  progress: null,
  active: null,
  lastResult: null,
  session: null,
  sessionBlock: null,
  summary: null,
  prefs: { accompaniment: false, hideOther: false },
  selectedPart: null,
}))

export const device = (): Device => {
  const p = useDevice.getState().profile
  return { base: p.defaultLowestNote, count: p.keyCount }
}

const memory = new Map<string, Stored>()
async function readStored(songId: string): Promise<Stored | null> {
  if (!window.keyfall) return memory.get(songId) ?? null
  return ((await window.keyfall.learning.get(songId)) as Stored | null) ?? null
}
async function writeStored(songId: string, s: Stored) {
  if (!window.keyfall) memory.set(songId, s)
  else await window.keyfall.learning.set(songId, s)
}

let loading: Promise<void> | null = null

/** Load the song, its parts plan and the player's progress (once per song). */
/** The song changed on disk (Score Check: title, hand split, approval): load it afresh next time. */
export function invalidateLearning(songId: string) {
  if (useLearning.getState().songId === songId) useLearning.setState({ songId: null, song: null })
}

export function loadLearning(songId: string): Promise<void> {
  if (useLearning.getState().songId === songId && useLearning.getState().song) return Promise.resolve()
  loading ??= (async () => {
    const prefs = await loadSetting<LearningPrefs>('learningPrefs', { accompaniment: false, hideOther: false })
    const source = await loadSongSource(songId)
    const song = buildSong(source).song
    const stored = await readStored(songId)
    const d = device()
    // Plan: the player's edited plan, else the bundled parts.json, else a fresh proposal.
    const candidates = [stored?.plan, source.parts as LearningPlan | null].filter(Boolean) as LearningPlan[]
    let plan = candidates.find((p) => p.version === 1 && p.songId === songId && validatePlan(song, p, d).length === 0) ?? null
    plan ??= proposeParts(song, d)
    useLearning.setState({
      songId,
      song,
      source,
      plan,
      // Nothing from another song's screen carries over.
      selectedPart: null,
      active: null,
      sessionBlock: null,
      summary: null,
      lastResult: null,
      progress: stored?.progress ?? newSongProgress(songId),
      session: stored?.session ?? null,
      prefs,
    })
  })().finally(() => (loading = null))
  return loading
}

async function persist() {
  const s = useLearning.getState()
  if (!s.songId || !s.progress) return
  // The plan is stored only once edited; otherwise the bundled parts.json stays the source.
  await writeStored(s.songId, { version: 1, progress: s.progress, plan: s.plan?.editedAt ? s.plan : undefined, session: s.session })
}

export function setLearningPrefs(p: Partial<LearningPrefs>) {
  const prefs = { ...useLearning.getState().prefs, ...p }
  useLearning.setState({ prefs })
  saveSetting('learningPrefs', prefs)
}

/** Save an edited plan: to the player's store, and in development to assets/songs/<id>/parts.json. */
export async function savePlan(plan: LearningPlan) {
  const p = { ...plan, editedAt: new Date().toISOString() }
  useLearning.setState({ plan: p })
  await persist()
  if (import.meta.env.DEV && window.keyfall) await window.keyfall.songs.write(p.songId, 'parts.json', JSON.stringify(p, null, 2) + '\n')
}

export function setChaining(chaining: LearningPlan['chaining']) {
  const plan = useLearning.getState().plan
  if (plan) savePlan({ ...plan, chaining })
}

/** The step Continue runs: the session's, when a session is on, else the plan's recommendation. Null when a session just ended. */
export function continueStep(now = new Date()): Step | null {
  const s = useLearning.getState()
  if (!s.song || !s.plan || !s.progress) return null
  if (s.session) {
    const r = sessionStep(s.song, s.plan, s.progress, s.session, now)
    useLearning.setState({ session: r.session, sessionBlock: r.block })
    if (r.step) return r.step
    // The plan is done: end the session; callers show the summary on the Learning Path.
    endSession(now)
    return null
  }
  return nextStep(s.song, s.plan, s.progress, now)
}

/** What Continue would run, without advancing the session (safe to call while rendering). */
export function peekStep(now = new Date()): Step | null {
  const s = useLearning.getState()
  if (!s.song || !s.plan || !s.progress) return null
  if (s.session) {
    const r = sessionStep(s.song, s.plan, s.progress, s.session, now)
    if (r.step) return r.step
  }
  return nextStep(s.song, s.plan, s.progress, now)
}

/** Record a finished run of the active step; returns the banner. */
export async function recordOutcome(step: Step, out: RunOutcome, now = new Date()): Promise<StepResult | null> {
  const s = useLearning.getState()
  if (!s.song || !s.plan || !s.progress) return null
  const { progress, result } = applyRun(s.song, s.plan, s.progress, step, out, now)
  const session = s.session ? recordSessionRun(s.session) : null
  const attemptId = out.type === 'graded' ? out.attemptId : undefined
  useLearning.setState({ progress, session, lastResult: { step, result, at: now.toISOString(), attemptId } })
  await persist()
  return result
}

export async function beginDrill(offer: { partId: string; measure: number; beat: number; hand: HandSel }) {
  const s = useLearning.getState()
  if (!s.progress) return
  useLearning.setState({ progress: startDrill(s.progress, offer.partId, offer, new Date()) })
  await persist()
}

export async function stopDrill(partId: string) {
  const s = useLearning.getState()
  if (!s.progress) return
  useLearning.setState({ progress: cancelDrill(s.progress, partId) })
  await persist()
}

export async function beginSession(minutes: number, now = new Date()) {
  const s = useLearning.getState()
  if (!s.song || !s.plan || !s.progress) return
  useLearning.setState({ session: startSession(s.song, s.plan, s.progress, now, minutes), summary: null })
  await persist()
}

export async function endSession(now = new Date()) {
  const s = useLearning.getState()
  if (!s.session || !s.song || !s.plan || !s.progress) return
  const lines = sessionSummary(s.song, s.plan, s.session.snapshot, s.progress, s.session.startedAt, now)
  const minutes = Math.round((now.getTime() - new Date(s.session.startedAt).getTime()) / 60000)
  const progress = { ...s.progress, sessions: [...s.progress.sessions, { startedAt: s.session.startedAt, endedAt: now.toISOString(), minutes, lines }].slice(-60) }
  useLearning.setState({ session: null, sessionBlock: null, summary: lines, progress })
  await persist()
}

/** Run a step in the game screen. */
export function setActiveStep(step: Step | null) {
  useLearning.setState({ active: step })
}
