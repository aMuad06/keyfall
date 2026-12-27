import { create } from 'zustand'
import { loadSetting, saveSetting } from './persist'
import { refreshPalette } from '@/theme/palette'
import { setJudging, type JudgingSettings } from '@/grading/judging'
import { setPedalInverted } from '@/midi/messages'
import { setOctaveMode, type OctaveMode } from '@/midi/octave'

export type ThemeId = 'night' | 'sakura' | 'emerald' | 'iris' | 'dragonfruit'
export const THEMES: { id: ThemeId; name: string; note: string; swatch: string[] }[] = [
  { id: 'night', name: 'Night', note: 'Deep night blue with warm amber. The default.', swatch: ['#0b0d1a', '#12152a', '#f2b544', '#56b4e9', '#e69f00'] },
  { id: 'sakura', name: 'Sakura Matcha', note: 'Soft petal pink and matcha green on warm cream. Light.', swatch: ['#fff7f1', '#ffe3ee', '#f5a7c1', '#bfe7c8', '#5e9e6f'] },
  { id: 'emerald', name: 'Emerald Ink', note: 'Emerald with champagne: rich contrast without black-and-white glare.', swatch: ['#053f31', '#064e3b', '#f8e7c9', '#9dd3f7', '#f4b860'] },
  { id: 'iris', name: 'Butter Iris', note: 'Butter yellow on royal iris.', swatch: ['#160640', '#3a0ca3', '#fff275', '#7fd6ff', '#c0b5ea'] },
  { id: 'dragonfruit', name: 'Dragonfruit Night', note: 'Dragonfruit pink on night violet.', swatch: ['#1e1033', '#28163f', '#ff4696', '#5cd0f0', '#ffb54d'] },
]

export type HandColors = 'theme' | 'colorblind' | 'swap'
export type MidiAction = 'playPause' | 'restart' | 'toggleLoop' | 'slower' | 'faster' | 'toggleWait'
export type MidiBinding = { kind: 'cc' | 'program'; channel: number; number: number }

export type Settings = {
  theme: ThemeId
  handColors: HandColors
  reduceMotion: boolean
  fingerNumbers: boolean
  judging: JudgingSettings
  pianoDb: number
  sampleQuality: 'full' | 'light'
  pedalInverted: boolean
  pitchBend: boolean
  midiLearn: Partial<Record<MidiAction, MidiBinding>>
  /** software: Keyfall shifts octaves for you (default); manual: press the GX49's octave buttons. */
  octaveMode: OctaveMode
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'night',
  handColors: 'theme',
  reduceMotion: false,
  fingerNumbers: true,
  judging: { timing: 'standard', hold: 'standard', ornaments: 'strict' },
  pianoDb: 0,
  sampleQuality: 'full',
  pedalInverted: false,
  pitchBend: false,
  midiLearn: {},
  octaveMode: 'software',
}

export const useSettings = create<Settings & { loaded: boolean }>(() => ({ ...DEFAULT_SETTINGS, loaded: false }))

/** Side effects of a setting, beyond persisting it. The runtime registers the audio ones. */
type Effects = { pianoDb?: (db: number) => void; pitchBend?: (on: boolean) => void }
const effects: Effects = {}
export function registerSettingEffects(e: Effects) {
  Object.assign(effects, e)
  const s = useSettings.getState()
  e.pianoDb?.(s.pianoDb)
  e.pitchBend?.(s.pitchBend)
}

export async function loadSettings() {
  const stored = await loadSetting<Partial<Settings>>('settings', {})
  const s: Settings = { ...DEFAULT_SETTINGS, ...stored, judging: { ...DEFAULT_SETTINGS.judging, ...stored.judging }, midiLearn: { ...stored.midiLearn } }
  useSettings.setState({ ...s, loaded: true })
  apply(s)
}

export function updateSettings(patch: Partial<Settings>) {
  const next = { ...useSettings.getState(), ...patch }
  useSettings.setState(patch)
  apply(next, patch)
  const { loaded: _loaded, ...persisted } = next
  void saveSetting('settings', persisted)
}

function apply(s: Settings, changed: Partial<Settings> = s) {
  if ('theme' in changed || 'handColors' in changed || 'reduceMotion' in changed) applyAppearance(s)
  if ('judging' in changed) setJudging(s.judging)
  if ('pedalInverted' in changed) setPedalInverted(s.pedalInverted)
  if ('octaveMode' in changed) setOctaveMode(s.octaveMode)
  if ('pianoDb' in changed) effects.pianoDb?.(s.pianoDb)
  if ('pitchBend' in changed) effects.pitchBend?.(s.pitchBend)
}

/** Theme, hand colours and motion: attributes on <html>, then the canvas palette re-reads them. */
export function applyAppearance(s: Pick<Settings, 'theme' | 'handColors' | 'reduceMotion'>) {
  const root = document.documentElement
  root.dataset.theme = s.theme
  root.dataset.hands = s.handColors === 'colorblind' ? 'colorblind' : 'theme'
  root.dataset.motion = s.reduceMotion ? 'reduce' : 'full'
  root.style.removeProperty('--hand-right')
  root.style.removeProperty('--hand-left')
  if (s.handColors === 'swap') {
    const cs = getComputedStyle(root)
    const r = cs.getPropertyValue('--hand-right').trim()
    const l = cs.getPropertyValue('--hand-left').trim()
    root.style.setProperty('--hand-right', l)
    root.style.setProperty('--hand-left', r)
  }
  refreshPalette()
}

/** Reduce motion: the setting or the system preference. Canvas animations check this. */
const systemReduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
export const motionReduced = () => useSettings.getState().reduceMotion || !!systemReduce?.matches
