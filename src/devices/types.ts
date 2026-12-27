export type ControlKind = 'button' | 'knob' | 'footswitch' | 'wheel'

export type DeviceControl = {
  id: string
  label: string
  kind: ControlKind
  /** Fixed MIDI CC if the control always sends one (e.g. sustain). Otherwise learned via MIDI Learn. */
  fixedCc?: number
}

export type DeviceProfile = {
  id: string
  displayName: string
  /** Matched case-insensitively against Web MIDI port names; first matcher has priority. */
  portNameMatchers: RegExp[]
  keyCount: number
  /** Factory default lowest note. Never trusted without calibration. */
  defaultLowestNote: number
  /** If set, the physical lowest key is always this pitch class (0 = C) when transpose is 0. */
  lowestKeyPitchClass?: number
  hasSustainInput: boolean
  controls: DeviceControl[]
}
