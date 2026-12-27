import * as Tone from 'tone'

/**
 * The soft "other hand" voice for one-hand practice: a quiet electric-piano-like FM tone,
 * clearly not the piano, so the player always knows which notes are theirs. Off by default,
 * only offered in one-hand stages, never graded. The only exception to "tiles never make sound".
 */
export class Accompaniment {
  private synth: Tone.PolySynth<Tone.FMSynth>
  readonly output: Tone.Volume

  /** Call after initAudioContext(), so Tone is on the app's native context. */
  constructor() {
    this.output = new Tone.Volume(-16).toDestination()
    this.synth = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3,
      modulationIndex: 2,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.005, decay: 0.6, sustain: 0.25, release: 0.5 },
      modulationEnvelope: { attack: 0.005, decay: 0.3, sustain: 0.1, release: 0.4 },
    }).connect(this.output)
    this.synth.maxPolyphony = 24
  }

  /** Play now for `seconds`. */
  play(midi: number, seconds: number, velocity = 0.5) {
    this.synth.triggerAttackRelease(Tone.Frequency(midi, 'midi').toFrequency(), Math.max(0.05, seconds), Tone.now(), velocity)
  }

  stop() {
    this.synth.releaseAll()
  }
}
