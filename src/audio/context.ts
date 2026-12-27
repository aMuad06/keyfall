import * as Tone from 'tone'

let ready = false

/**
 * One interactive, zero-lookahead audio context for the whole app.
 * Tone's default lookAhead (0.1 s) would add 100 ms of latency to every key press.
 */
export function initAudioContext(): Tone.BaseContext {
  if (!ready) {
    Tone.setContext(new Tone.Context({ latencyHint: 'interactive', lookAhead: 0 }))
    ready = true
  }
  return Tone.getContext()
}

/** Resumes the context. Electron is started with autoplay allowed, so this needs no click. */
export async function resumeAudio(): Promise<void> {
  initAudioContext()
  if (Tone.getContext().state !== 'running') await Tone.start()
}
