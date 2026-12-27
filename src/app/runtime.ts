import { toast } from 'sonner'
import { Piano } from '@/audio/piano'
import { initAudioContext, resumeAudio, type BufferMode } from '@/audio/context'
import { latencyMonitor } from '@/audio/latency-monitor'
import { Metronome } from '@/audio/metronome'
import { Accompaniment } from '@/audio/accompaniment'
import { CC_SUSTAIN, isPedalDown } from '@/midi/messages'
import { inputBus } from '@/midi/bus'
import { MidiManager } from '@/midi/manager'
import { RangeTracker } from '@/midi/range'
import { noteName } from '@/game/keyboard-layout'
import { resetLiveInput } from '@/game/live-input'
import { useDevice, type Route } from '@/store/device'
import { ERRORS } from '@/lib/errors'
import { loadSetting, saveSetting } from '@/store/persist'
import { loadGamePrefs } from '@/store/game'
import { loadSettings, registerSettingEffects, useSettings } from '@/store/settings'
import * as Tone from 'tone'
import { installControls } from '@/midi/controls'
import { octaveMode, resetHeld, setSoftOffset } from '@/midi/octave'

type DeviceSettings = { manualPortName: string | null; lowestNote: number | null }
type AudioSettings = { masterDb: number; metronomeDb: number; bufferMode: BufferMode }
type LatencySettings = { inputOffsetMs: number | null; audioOffsetMs: number }
const AUDIO_DEFAULTS: AudioSettings = { masterDb: -6, metronomeDb: -8, bufferMode: 'lowest' }

export let piano: Piano
export let metronome: Metronome
let range: RangeTracker
let midi: MidiManager
let started = false
let bendOn = false

const sampleBase = new URL('samples/salamander', document.baseURI).toString()

/** Boots audio, MIDI and calibration once, outside React's lifecycle. */
export async function startRuntime() {
  if (started) return
  started = true

  const { profile } = useDevice.getState()
  const device = await loadSetting<DeviceSettings>('device', { manualPortName: null, lowestNote: null })
  const audio = { ...AUDIO_DEFAULTS, ...(await loadSetting<Partial<AudioSettings>>('audio', {})) }
  const latency = await loadSetting<LatencySettings>('latency', { inputOffsetMs: null, audioOffsetMs: 0 })
  const setupSeen = await loadSetting<boolean>('setupSeen', false)
  await loadGamePrefs()
  await loadSettings()
  installControls()
  // Save files that couldn't be read were set aside (never overwritten): say so plainly.
  void window.keyfall?.data?.problems().then((ps) => {
    for (const p of ps)
    {
      const err = ERRORS.corruptSave(p.file, p.movedTo)
      toast.error(err.title, { description: `${err.next} (${p.reason})`, duration: 20000 })
    }
  })
  if (!setupSeen) useDevice.setState({ route: 'setup' })

  // The buffer size is fixed when the context is created, so it applies from launch.
  initAudioContext(audio.bufferMode)
  piano = new Piano()
  metronome = new Metronome()
  metronome.setVolumeDb(audio.metronomeDb)

  range = new RangeTracker(profile.keyCount, device.lowestNote, profile.lowestKeyPitchClass)
  useDevice.setState({
    manualPortName: device.manualPortName,
    lowestNote: device.lowestNote,
    calibrating: range.awaiting,
    masterDb: audio.masterDb,
    metronomeDb: audio.metronomeDb,
    bufferMode: audio.bufferMode,
    inputOffsetMs: latency.inputOffsetMs,
    audioOffsetMs: latency.audioOffsetMs,
  })
  applyVolume(audio.masterDb)
  registerSettingEffects({
    pianoDb: (db) => piano.setVolumeDb(db <= -40 ? -Infinity : db),
    pitchBend: (on) => {
      bendOn = on
      if (!on) piano.setBend(0)
    },
  })

  // 1. Sound comes first: every note reaches the piano before any other logic runs.
  inputBus.setAudioHandler((e) => {
    if (e.type === 'noteon') {
      const handlerTime = performance.now()
      const scheduledAt = piano.noteOn(e.note, e.velocity)
      if (scheduledAt !== null) latencyMonitor.record(e.time, handlerTime, scheduledAt)
    } else if (e.type === 'noteoff') piano.noteOff(e.note)
    else if (e.type === 'cc' && e.controller === CC_SUSTAIN) piano.setPedal(isPedalDown(e.value))
    // Pitch bend only when switched on in Settings (±2 semitones). The mod wheel is always ignored.
    else if (e.type === 'pitchbend' && bendOn) piano.setBend(e.value * 2)
  })

  // 2. Calibration and the "press any key" indicator.
  inputBus.subscribe((e) => {
    if (e.type === 'cc' && e.controller === CC_SUSTAIN) {
      useDevice.setState({ pedal: isPedalDown(e.value) })
      return
    }
    if (e.type !== 'noteon') return
    useDevice.setState({ lastNote: { note: e.note, velocity: e.velocity } })
    // Software octave mode: in-app replays are already at song pitch and say nothing about where the keys are.
    if (e.source === 'replay' && octaveMode() === 'software') return
    const r = range.onNote(e.raw ?? e.note)
    if (r.kind === 'calibrated') {
      useDevice.setState({ lowestNote: r.lowest, calibrating: false, calibrationMessage: null })
      persistDevice()
      toast.success(`Keyboard synced: ${noteName(r.lowest)} to ${noteName(r.lowest + profile.keyCount - 1)}`)
    } else if (r.kind === 'shifted') {
      useDevice.setState({ lowestNote: r.lowest, calibrating: false, calibrationMessage: null })
      persistDevice()
      toast.success(`Octave change detected: ${noteName(r.lowest)} to ${noteName(r.lowest + profile.keyCount - 1)}`, { id: 'range-shift' })
    } else if (r.kind === 'rejected') {
      useDevice.setState({ calibrationMessage: r.reason })
    } else if (r.kind === 'out-of-range') {
      useDevice.setState({ calibrating: true, calibrationMessage: null })
      toast('Keyboard range changed. Press your lowest key to re-sync.', { id: 'range-changed' })
    }
  })

  midi = new MidiManager({
    onConnect: (port) => toast.success(`${port.name} connected`, { id: 'midi-status' }),
    onDisconnect: (port) => {
      silence()
      const err = ERRORS.disconnected(port.name)
      toast.error(err.title, { id: 'midi-status', description: err.next })
    },
  })

  await Promise.all([midi.start(), loadPiano()])
}

/** Settings → Sound: load the samples again (after changing sample quality). */
export async function reloadPiano() {
  useDevice.setState({ audioStatus: 'loading', audioProgress: 0 })
  await loadPiano()
}

async function loadPiano() {
  try {
    await resumeAudio()
    await piano.load(sampleBase, ({ loaded, total }) => useDevice.setState({ audioProgress: loaded / total }), useSettings.getState().sampleQuality)
    useDevice.setState({ audioStatus: 'ready', audioProgress: 1 })
  } catch (err) {
    console.error('Piano failed to load', err)
    useDevice.setState({ audioStatus: 'error' })
    toast.error(ERRORS.samples.title, {
      id: 'samples',
      description: ERRORS.samples.next,
      duration: Infinity,
      action: { label: 'Try again', onClick: () => void reloadPiano() },
    })
  }
}

/** Master volume: everything the app plays (piano, playback, metronome). -40 dB on the slider means muted. */
function applyVolume(db: number) {
  Tone.getDestination().volume.value = db <= -40 ? -Infinity : db
}

function silence() {
  piano.panic()
  resetHeld()
  resetLiveInput()
  useDevice.setState({ pedal: false })
}

function persistDevice() {
  const s = useDevice.getState()
  saveSetting('device', { manualPortName: s.manualPortName, lowestNote: s.lowestNote } satisfies DeviceSettings)
}

// --- actions for the UI ---

export function recalibrate() {
  range.startCalibration()
  useDevice.setState({ calibrating: true, calibrationMessage: null })
}

export function selectPort(name: string | null) {
  silence()
  midi.selectPort(name)
  persistDevice()
}

/** Live while dragging; pass persist=true on release. */
export function setMasterVolume(db: number, persist = false) {
  applyVolume(db)
  useDevice.setState({ masterDb: db })
  if (persist) persistAudio()
}

function persistAudio() {
  const s = useDevice.getState()
  saveSetting('audio', { masterDb: s.masterDb, metronomeDb: s.metronomeDb, bufferMode: s.bufferMode } satisfies AudioSettings)
}

function persistLatency() {
  const s = useDevice.getState()
  saveSetting('latency', { inputOffsetMs: s.inputOffsetMs, audioOffsetMs: s.audioOffsetMs } satisfies LatencySettings)
}

export function setMetronomeVolume(db: number, persist = false) {
  metronome.setVolumeDb(db)
  useDevice.setState({ metronomeDb: db })
  if (persist) persistAudio()
}

/** Takes effect on next launch (the audio context's buffer is fixed at creation). */
export function setBufferMode(mode: BufferMode) {
  useDevice.setState({ bufferMode: mode })
  persistAudio()
}

export function setInputOffset(ms: number | null) {
  useDevice.setState({ inputOffsetMs: ms })
  persistLatency()
}

export function setAudioOffset(ms: number, persist = false) {
  useDevice.setState({ audioOffsetMs: ms })
  if (persist) persistLatency()
}

/** The game's range zones right now (current and next); empty when not playing. */
export function expectRanges(lowests: number[]) {
  if (range) range.expected = octaveMode() === 'software' ? [] : lowests
}

/**
 * Software octave mode: shift the keys so the calibrated keyboard plays the zone starting at
 * `zoneLowest`. null = no zone (outside a song): no shift.
 */
export function shiftKeysTo(zoneLowest: number | null) {
  const d = useDevice.getState()
  if (zoneLowest === null || d.lowestNote === null || d.calibrating) setSoftOffset(0)
  else setSoftOffset(zoneLowest - d.lowestNote)
}

/** A correct hit on a note only reachable at `lowest`: the keyboard must be there. */
export function confirmRange(lowest: number) {
  const s = useDevice.getState()
  if (s.lowestNote === lowest) return
  range.lowest = lowest
  range.awaiting = false
  useDevice.setState({ lowestNote: lowest, calibrating: false, calibrationMessage: null })
  persistDevice()
}

export let accompaniment: Accompaniment | null = null
/** Created on first use (one-hand stages with accompaniment switched on). */
export function getAccompaniment(): Accompaniment {
  accompaniment ??= new Accompaniment()
  return accompaniment
}

export function navigate(route: Route) {
  useDevice.setState({ route })
}

export function toggleOverlay() {
  useDevice.setState((s) => ({ overlay: !s.overlay }))
}
