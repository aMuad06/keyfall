import type { DeviceProfile } from './types'

/**
 * Nektar Impact GX49: 49 velocity-sensitive semi-weighted keys, C to C.
 * Octave buttons shift -3..+4 octaves; transpose shifts up to ±12 semitones
 * (on MkIII, transpose is a secondary function of the octave buttons). Either one
 * changes which MIDI notes the keys send, so the range is always calibrated.
 * Transport buttons and the knob send different messages in Nektar DAW mode versus
 * generic mode, so they are mapped with MIDI Learn and never hardcoded.
 */
export const GX49: DeviceProfile = {
  id: 'nektar-impact-gx49',
  displayName: 'Nektar Impact GX49',
  portNameMatchers: [/impact\s*gx\s*49/i, /nektar/i],
  keyCount: 49,
  // Assumed C2 (MIDI 36) at octave 0. Unverified, and calibration always overrides it.
  defaultLowestNote: 36,
  lowestKeyPitchClass: 0,
  hasSustainInput: true,
  controls: [
    { id: 'sustain', label: 'Footswitch (sustain)', kind: 'footswitch', fixedCc: 64 },
    { id: 'pitch-bend', label: 'Pitch bend wheel', kind: 'wheel' },
    { id: 'mod-wheel', label: 'Modulation wheel', kind: 'wheel', fixedCc: 1 },
    { id: 'knob', label: 'Assignable knob', kind: 'knob' },
    { id: 'transport-rewind', label: 'Rewind button', kind: 'button' },
    { id: 'transport-forward', label: 'Forward button', kind: 'button' },
    { id: 'transport-stop', label: 'Stop button', kind: 'button' },
    { id: 'transport-play', label: 'Play button', kind: 'button' },
    { id: 'transport-record', label: 'Record button', kind: 'button' },
    { id: 'transport-loop', label: 'Loop button', kind: 'button' },
  ],
}
