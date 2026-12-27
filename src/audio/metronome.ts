import * as Tone from 'tone'
import { audioContext } from './context'

/**
 * Metronome click: a short pitched blip on its own gain bus, separate from the piano.
 * Scheduled sample-accurately on the audio clock. Accented clicks are higher and louder.
 */
export class Metronome {
  private bus: GainNode
  private live = new Set<OscillatorNode>()

  constructor() {
    const ctx = audioContext()
    this.bus = ctx.createGain()
    // Through Tone's destination so the master volume covers the click too.
    Tone.connect(this.bus, Tone.getDestination())
  }

  setVolumeDb(db: number) {
    this.bus.gain.value = db <= -40 ? 0 : 10 ** (db / 20)
  }

  /** Schedule one click at audio-context time `t` (seconds). */
  click(t: number, accent: boolean) {
    const ctx = audioContext()
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = accent ? 1760 : 1320
    const peak = accent ? 0.9 : 0.55
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(peak, t + 0.001)
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.045)
    osc.connect(env).connect(this.bus)
    osc.start(t)
    osc.stop(t + 0.06)
    this.live.add(osc)
    osc.onended = () => {
      this.live.delete(osc)
      env.disconnect()
    }
  }

  /** Cancel every scheduled click. */
  stop() {
    for (const osc of this.live) {
      try {
        osc.stop()
      } catch {
        /* already stopped */
      }
    }
    this.live.clear()
  }
}
