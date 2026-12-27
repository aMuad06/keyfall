import * as Tone from 'tone'

/**
 * Audio buffer size request. 'lowest' asks Chromium for the smallest buffer
 * (128 frames, 2.7 ms at 48 kHz); 'safe' uses the standard interactive size
 * (256 frames, 5.3 ms) in case the lowest setting crackles on a busy machine.
 */
export type BufferMode = 'lowest' | 'safe'
const HINTS: Record<BufferMode, AudioContextLatencyCategory | number> = { lowest: 0.001, safe: 'interactive' }

let native: AudioContext | null = null

/**
 * One native AudioContext for the whole app, handed to Tone with zero lookahead.
 * Native, because Tone's default wrapper hides getOutputTimestamp() and outputLatency,
 * which latency measurement and tap calibration need. Zero lookahead, because Tone's
 * default 0.1 s would add 100 ms to every key press.
 */
export function initAudioContext(mode: BufferMode = 'lowest'): AudioContext {
  if (!native) {
    native = new AudioContext({ latencyHint: HINTS[mode] })
    Tone.setContext(new Tone.Context({ context: native, lookAhead: 0 } as Partial<Tone.ContextOptions>))
  }
  return native
}

export function audioContext(): AudioContext {
  return native ?? initAudioContext()
}

/** Resumes the context. Electron is started with autoplay allowed, so this needs no click. */
export async function resumeAudio(): Promise<void> {
  const ctx = audioContext()
  if (ctx.state !== 'running') await ctx.resume()
}

/**
 * When will audio scheduled at context time `t` (seconds) actually leave the speakers,
 * on the performance.now() clock? Uses the browser's output timestamp, which already
 * accounts for the buffer and the output device's reported latency.
 */
export function contextTimeToPerf(t: number): number {
  const ctx = audioContext()
  const ts = ctx.getOutputTimestamp()
  if (!ts.performanceTime) {
    // No output timestamp yet (context just started): estimate from the reported latencies.
    return performance.now() + (t - ctx.currentTime + ctx.baseLatency + ctx.outputLatency) * 1000
  }
  return ts.performanceTime + (t - (ts.contextTime ?? 0)) * 1000
}

export function latencyInfo() {
  const ctx = audioContext()
  return {
    sampleRate: ctx.sampleRate,
    bufferMs: ctx.baseLatency * 1000,
    outputMs: ctx.outputLatency * 1000,
  }
}

/**
 * Offset (ms) from the performance.now() clock to the audio clock, from the browser's
 * output timestamp. The game reads `performance.now() + offset` each frame, so tile
 * positions follow the audio clock while MIDI event timestamps (performance.now based)
 * convert onto it exactly. Resampled at every start and resume.
 */
export function audioClockOffsetMs(): number {
  const ctx = audioContext()
  const ts = ctx.getOutputTimestamp()
  if (ts.performanceTime && ts.contextTime !== undefined) return ts.contextTime * 1000 - ts.performanceTime
  return ctx.currentTime * 1000 - performance.now()
}

/** Seconds of delay between scheduling audio and hearing it (buffer + device), plus manual correction. */
export function outputDelaySec(audioOffsetMs: number): number {
  const ctx = audioContext()
  return ctx.baseLatency + ctx.outputLatency + audioOffsetMs / 1000
}
