import type { DeviceProfile } from './types'

/** Any class-compliant MIDI keyboard. Key count and lowest note are configurable. */
export function genericProfile(keyCount = 61, lowestNote = 36): DeviceProfile {
  return {
    id: `generic-${keyCount}`,
    displayName: 'MIDI keyboard',
    portNameMatchers: [],
    keyCount,
    defaultLowestNote: lowestNote,
    hasSustainInput: true,
    controls: [{ id: 'sustain', label: 'Sustain pedal', kind: 'footswitch', fixedCc: 64 }],
  }
}
