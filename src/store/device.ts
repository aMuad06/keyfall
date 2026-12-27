import { create } from 'zustand'
import { GX49, type DeviceProfile } from '@/devices'
import type { PortInfo } from '@/midi/match'
import type { BufferMode } from '@/audio/context'

export type MidiStatus = 'initializing' | 'unsupported' | 'denied' | 'searching' | 'connected'
export type AudioStatus = 'loading' | 'ready' | 'error'

export type Route = 'setup' | 'connect' | 'latency' | 'score-check' | 'play' | 'report' | 'learn' | 'parts' | 'library' | 'settings' | 'help'

type DeviceState = {
  midiStatus: MidiStatus
  ports: PortInfo[]
  /** Port the app picked automatically, if any. */
  autoPortId: string | null
  /** Port name the player chose by hand (persisted). null = automatic. */
  manualPortName: string | null
  /** Port currently delivering notes. */
  activePort: PortInfo | null
  /** A matching port another app holds open (Web MIDI couldn't open it). */
  busyPort: string | null
  profile: DeviceProfile

  lowestNote: number | null
  calibrating: boolean
  calibrationMessage: string | null

  lastNote: { note: number; velocity: number } | null
  pedal: boolean

  audioStatus: AudioStatus
  audioProgress: number // 0..1
  masterDb: number
  metronomeDb: number
  bufferMode: BufferMode

  /** Median tap offset from timing calibration (ms, + = player's events arrive late). */
  inputOffsetMs: number | null
  /** Manual correction for output devices that misreport their latency (ms). */
  audioOffsetMs: number

  route: Route
  overlay: boolean
}

export const useDevice = create<DeviceState>(() => ({
  midiStatus: 'initializing',
  ports: [],
  autoPortId: null,
  manualPortName: null,
  activePort: null,
  busyPort: null,
  profile: GX49,
  lowestNote: null,
  calibrating: false,
  calibrationMessage: null,
  lastNote: null,
  pedal: false,
  audioStatus: 'loading',
  audioProgress: 0,
  masterDb: -6,
  metronomeDb: -8,
  bufferMode: 'lowest',
  inputOffsetMs: null,
  audioOffsetMs: 0,
  route: 'connect',
  overlay: false,
}))

/** Range shown on the keyboard mirror: calibrated range, or the profile default until then. */
export const displayRange = (s: DeviceState) => ({
  lowest: s.lowestNote ?? s.profile.defaultLowestNote,
  count: s.profile.keyCount,
})
