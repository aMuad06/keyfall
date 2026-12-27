import { contextTimeToPerf, latencyInfo } from './context'

export type LatencySample = {
  /** MIDI event timestamp -> our handler running. */
  handlerMs: number
  /** Handler -> sound leaving the speakers (buffer + output device + scheduling). */
  audioMs: number
  /** Key event -> sound out. Excludes USB transport (about 1 ms, not measurable here). */
  totalMs: number
}

export const LATENCY_TARGET_MS = 15
const SIZE = 64

/**
 * Ring buffer of per-note latency estimates. Recording is a few arithmetic ops
 * and one getOutputTimestamp() call, done after the note is already scheduled.
 */
class LatencyMonitor {
  private samples: LatencySample[] = []
  private count = 0

  record(eventTime: number, handlerTime: number, scheduledAt: number) {
    const out = contextTimeToPerf(scheduledAt)
    const s = { handlerMs: handlerTime - eventTime, audioMs: out - handlerTime, totalMs: out - eventTime }
    this.samples.push(s)
    if (this.samples.length > SIZE) this.samples.shift()
    if (++this.count % 32 === 0) {
      const st = this.stats()
      console.info(
        `[latency] key→sound median ${st.median.toFixed(1)} ms, p95 ${st.p95.toFixed(1)} ms ` +
          `(buffer ${st.bufferMs.toFixed(1)}, output device ${st.outputMs.toFixed(1)}, handler ${st.handlerMedian.toFixed(2)}) over ${st.n} notes`,
      )
    }
  }

  stats() {
    const totals = this.samples.map((s) => s.totalMs).sort((a, b) => a - b)
    const handlers = this.samples.map((s) => s.handlerMs).sort((a, b) => a - b)
    const pick = (arr: number[], q: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(q * arr.length))] : NaN)
    return {
      n: totals.length,
      last: this.samples.at(-1)?.totalMs ?? NaN,
      median: pick(totals, 0.5),
      p95: pick(totals, 0.95),
      handlerMedian: pick(handlers, 0.5),
      ...latencyInfo(),
    }
  }
}

export const latencyMonitor = new LatencyMonitor()
