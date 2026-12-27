import { toast } from 'sonner'
import { Piano } from '@/audio/piano'
import { resumeAudio } from '@/audio/context'
import { CC_SUSTAIN, isPedalDown } from '@/midi/messages'
import { inputBus } from '@/midi/bus'
import { MidiManager } from '@/midi/manager'
import { RangeTracker } from '@/midi/range'
import { noteName } from '@/game/keyboard-layout'
import { resetLiveInput } from '@/game/live-input'
import { useDevice } from '@/store/device'
import { loadSetting, saveSetting } from '@/store/persist'

type DeviceSettings = { manualPortName: string | null; lowestNote: number | null }
type AudioSettings = { masterDb: number }

export const piano = new Piano()
let range: RangeTracker
let midi: MidiManager
let started = false

const sampleBase = new URL('samples/salamander', document.baseURI).toString()

/** Boots audio, MIDI and calibration once, outside React's lifecycle. */
export async function startRuntime() {
  if (started) return
  started = true

  const { profile } = useDevice.getState()
  const device = await loadSetting<DeviceSettings>('device', { manualPortName: null, lowestNote: null })
  const audio = await loadSetting<AudioSettings>('audio', { masterDb: -6 })
  range = new RangeTracker(profile.keyCount, device.lowestNote, profile.lowestKeyPitchClass)
  useDevice.setState({
    manualPortName: device.manualPortName,
    lowestNote: device.lowestNote,
    calibrating: range.awaiting,
    masterDb: audio.masterDb,
  })
  applyVolume(audio.masterDb)

  // 1. Sound comes first: every note reaches the piano before any other logic runs.
  inputBus.setAudioHandler((e) => {
    if (e.type === 'noteon') piano.noteOn(e.note, e.velocity)
    else if (e.type === 'noteoff') piano.noteOff(e.note)
    else if (e.type === 'cc' && e.controller === CC_SUSTAIN) piano.setPedal(isPedalDown(e.value))
    // Pitch bend and mod wheel are ignored: a real piano has neither.
  })

  // 2. Calibration and the "press any key" indicator.
  inputBus.subscribe((e) => {
    if (e.type === 'cc' && e.controller === CC_SUSTAIN) {
      useDevice.setState({ pedal: isPedalDown(e.value) })
      return
    }
    if (e.type !== 'noteon') return
    useDevice.setState({ lastNote: { note: e.note, velocity: e.velocity } })
    const r = range.onNote(e.note)
    if (r.kind === 'calibrated') {
      useDevice.setState({ lowestNote: r.lowest, calibrating: false, calibrationMessage: null })
      persistDevice()
      toast.success(`Keyboard synced: ${noteName(r.lowest)} to ${noteName(r.lowest + profile.keyCount - 1)}`)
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
      toast.error(`${port.name} disconnected`, { id: 'midi-status' })
    },
  })

  await Promise.all([midi.start(), loadPiano()])
}

async function loadPiano() {
  try {
    await resumeAudio()
    await piano.load(sampleBase, ({ loaded, total }) => useDevice.setState({ audioProgress: loaded / total }))
    useDevice.setState({ audioStatus: 'ready', audioProgress: 1 })
  } catch (err) {
    console.error('Piano failed to load', err)
    useDevice.setState({ audioStatus: 'error' })
  }
}

/** -40 dB on the slider means muted. */
function applyVolume(db: number) {
  piano.setVolumeDb(db <= -40 ? -Infinity : db)
}

function silence() {
  piano.panic()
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
  if (persist) saveSetting('audio', { masterDb: db } satisfies AudioSettings)
}
