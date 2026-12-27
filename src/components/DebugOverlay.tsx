import { useEffect, useState } from 'react'
import { LATENCY_TARGET_MS, latencyMonitor } from '@/audio/latency-monitor'
import { useDevice } from '@/store/device'

const fmt = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '—')

/** Latency and frame-rate readout. Polls at 4 Hz; nothing here runs per frame in React. */
export function DebugOverlay() {
  const { inputOffsetMs, audioOffsetMs, bufferMode } = useDevice()
  const [stats, setStats] = useState(latencyMonitor.stats())
  const [fps, setFps] = useState(0)

  useEffect(() => {
    let frames = 0
    let raf = 0
    let since = performance.now()
    const count = () => {
      frames++
      raf = requestAnimationFrame(count)
    }
    raf = requestAnimationFrame(count)
    const id = setInterval(() => {
      const now = performance.now()
      setFps(Math.round((frames * 1000) / (now - since)))
      frames = 0
      since = now
      setStats(latencyMonitor.stats())
    }, 250)
    return () => {
      clearInterval(id)
      cancelAnimationFrame(raf)
    }
  }, [])

  const over = stats.median > LATENCY_TARGET_MS
  const deviceHeavy = stats.outputMs > 10

  return (
    <aside
      className="pointer-events-none fixed right-3 top-14 z-50 w-72 rounded-lg border bg-popover/95 p-3 font-mono text-[13px] leading-relaxed shadow-lg"
      aria-label="Latency overlay"
    >
      <div className="mb-1.5 flex justify-between font-sans text-sm font-semibold">
        <span>Latency</span>
        <span className="text-muted-foreground">` to hide</span>
      </div>
      <Row label="key→sound (median)" value={`${fmt(stats.median)} ms`} warn={over} />
      <Row label="p95 / last" value={`${fmt(stats.p95)} / ${fmt(stats.last)} ms`} />
      <Row label="notes measured" value={String(stats.n)} />
      <div className="my-1.5 border-t" />
      <Row label={`audio buffer (${bufferMode})`} value={`${fmt(stats.bufferMs)} ms`} />
      <Row label="output device" value={`${fmt(stats.outputMs)} ms`} warn={deviceHeavy} />
      <Row label="MIDI handler" value={`${fmt(stats.handlerMedian, 2)} ms`} />
      <Row label="sample rate" value={`${stats.sampleRate} Hz`} />
      <div className="my-1.5 border-t" />
      <Row label="input offset" value={inputOffsetMs === null ? 'not set' : `${inputOffsetMs} ms`} />
      <Row label="audio offset" value={`${audioOffsetMs} ms`} />
      <Row label="frame rate" value={`${fps} fps`} />
      {deviceHeavy && (
        <p className="mt-2 font-sans text-[13px] leading-snug text-primary">
          The output device adds {fmt(stats.outputMs, 0)} ms. Wired headphones or an audio interface are usually much
          faster than built-in speakers; Bluetooth is far slower.
        </p>
      )}
      <p className="mt-2 font-sans text-[12px] leading-snug text-muted-foreground">
        Estimate from the browser's output timestamp. Excludes USB transport (~1 ms). Target {LATENCY_TARGET_MS} ms.
      </p>
    </aside>
  )
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={`tabular ${warn ? 'text-primary' : ''}`}>{value}</span>
    </div>
  )
}
