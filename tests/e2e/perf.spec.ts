import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { planReplay } from '../../scripts/lib/replay-plan'
import { freePractice, kf, launch, readyToPlay, result } from './app'
import { calibrate, chartData, VirtualKeyboard } from './midi'

/** Frame rate in the densest passage and key-to-sound latency, on real MIDI input. */
const OUT = resolve(__dirname, '../../test-results/perf')

/** Count animation frames in the renderer for `ms`, plus the display's own rate when idle. */
async function frameStats(page: Page, ms: number) {
  return page.evaluate(
    (dur) =>
      new Promise<{ fps: number; p99FrameMs: number; longFrames: number }>((done) => {
        const times: number[] = []
        const t0 = performance.now()
        const step = (t: number) => {
          times.push(t)
          if (t - t0 < dur) requestAnimationFrame(step)
          else {
            const gaps = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b)
            done({ fps: (times.length - 1) / ((times.at(-1)! - times[0]) / 1000), p99FrameMs: gaps[Math.floor(gaps.length * 0.99)], longFrames: gaps.filter((g) => g > 50).length })
          }
        }
        requestAnimationFrame(step)
      }),
    ms,
  )
}

test('cadenza at the shortest look-ahead: frame rate, and key-to-sound latency', async () => {
  test.setTimeout(400_000)
  const L = await launch({ size: { width: 1440, height: 900 } })
  const kb = new VirtualKeyboard().open()
  try {
    const { page } = L
    await readyToPlay(page)
    await kb.connect(page)
    await calibrate(page, kb)
    const display = await frameStats(page, 2000) // idle: the display's refresh rate
    await freePractice(page, { mode: 'flow', startMeasure: 36, endMeasure: 46, tempoPct: 100, visibleSec: 1.5 })
    const data = (await chartData(page))!
    const playing = kb.play(planReplay(data.notes, {}).events)
    await page.waitForTimeout(3000)
    const run = await frameStats(page, 20_000) // the arpeggios: the most tiles on screen
    await playing
    const r = await result(page, 120_000)
    const lat = await kf<{ n: number; median: number; p95: number; bufferMs: number; outputMs: number; handlerMedian: number }>(page, 'k.latency()')
    mkdirSync(OUT, { recursive: true })
    const report = { displayHz: Math.round(display.fps), run, latency: lat, closeness: r.closeness }
    writeFileSync(resolve(OUT, 'frame-latency.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
    // ≥ 60 fps, and on a 120 Hz (ProMotion) display, within a few frames of 120.
    expect(run.fps).toBeGreaterThanOrEqual(display.fps > 100 ? 110 : 58)
    expect(run.longFrames).toBe(0)
    // Key to sound under 15 ms for Keyfall's own path: MIDI event → handler → audio buffer
    // handed to the output device. The device's own latency (CoreAudio's reported output
    // latency: about 24 ms on MacBook Pro speakers, whose DSP adds delay) is outside the app
    // and is recorded in the report rather than asserted.
    expect(lat.n).toBeGreaterThanOrEqual(50) // the monitor keeps the last 64 notes
    expect(lat.handlerMedian + lat.bufferMs).toBeLessThan(15)
    expect(lat.median - lat.outputMs).toBeLessThan(15)
    expect(r.closeness).toBeGreaterThanOrEqual(99)
  } finally {
    kb.close()
    await L.close()
  }
})
