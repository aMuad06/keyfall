/** Parsed MIDI channel messages. `time` is the event's high-resolution timestamp (performance.now clock). */
export type MidiEvent =
  | { type: 'noteon'; note: number; velocity: number; channel: number; time: number }
  | { type: 'noteoff'; note: number; velocity: number; channel: number; time: number }
  | { type: 'cc'; controller: number; value: number; channel: number; time: number }
  | { type: 'pitchbend'; value: number; channel: number; time: number } // -1..1
  | { type: 'program'; program: number; channel: number; time: number }

export const CC_MOD_WHEEL = 1
export const CC_SUSTAIN = 64

export function parseMidi(data: ArrayLike<number>, time: number): MidiEvent | null {
  if (data.length < 2) return null
  const status = data[0] & 0xf0
  const channel = (data[0] & 0x0f) + 1
  const d1 = data[1] & 0x7f
  const d2 = (data[2] ?? 0) & 0x7f
  switch (status) {
    case 0x90:
      return d2 === 0
        ? { type: 'noteoff', note: d1, velocity: 0, channel, time }
        : { type: 'noteon', note: d1, velocity: d2, channel, time }
    case 0x80:
      return { type: 'noteoff', note: d1, velocity: d2, channel, time }
    case 0xb0:
      return { type: 'cc', controller: d1, value: d2, channel, time }
    case 0xe0: {
      const raw = (d2 << 7) | d1 // 0..16383, centre 8192
      return { type: 'pitchbend', value: raw >= 8192 ? (raw - 8192) / 8191 : (raw - 8192) / 8192, channel, time }
    }
    case 0xc0:
      return { type: 'program', program: d1, channel, time } // MIDI Learn only
    default:
      return null // aftertouch, system messages: unused
  }
}

/** Sustain pedal is down at CC64 >= 64 (MIDI convention). */
let pedalInverted = false
/** Some footswitches are wired the other way round: down sends 0. Settings → Sound. */
export function setPedalInverted(on: boolean) {
  pedalInverted = on
}
export const isPedalDown = (value: number) => (pedalInverted ? value < 64 : value >= 64)
