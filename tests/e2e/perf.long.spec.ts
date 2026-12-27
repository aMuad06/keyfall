import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { planReplay } from '../../scripts/lib/replay-plan'
import { freePractice, launch, readyToPlay, result } from './app'
import { calibrate, chartData, VirtualKeyboard } from './midi'

/**
 * 30 minutes of back-to-back runs over real MIDI (npx playwright test --project long).
 * Memory must settle (no steady growth) and no run may lose a note or a frame.
 */
const MINUTES = Number(process.env.KEYFALL_SOAK_MIN ?? 30)

test(`${MINUTES}-minute replay loop: no memory growth, no dropouts`, async () => {
  const L = await launch()
  const kb = new VirtualKeyboard().open()
  const samples: { min: number; heapMB: number; rendererMB: number; mainMB: number }[] = []
  let runs = 0
  let dropouts = 0
  try {
    const { page, app } = L
    await readyToPlay(page)
    await kb.connect(page)
    await calibrate(page, kb)
    const t0 = Date.now()
    const sample = async () => {
      await page.evaluate(() => (window as unknown as { gc?: () => void }).gc?.())
      const heap = await page.evaluate(() => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 2 ** 20)
      const procs = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ type: m.type, kb: m.memory.workingSetSize })))
      const renderer = procs.filter((p) => p.type === 'Tab').reduce((s, p) => s + p.kb, 0) / 1024
      const main = procs.filter((p) => p.type === 'Browser').reduce((s, p) => s + p.kb, 0) / 1024
      samples.push({ min: (Date.now() - t0) / 60_000, heapMB: heap, rendererMB: renderer, mainMB: main })
    }
    let nextSample = 0
    while (Date.now() - t0 < MINUTES * 60_000) {
      await freePractice(page, { mode: 'flow', startMeasure: (runs % 8) * 4 + 1, endMeasure: (runs % 8) * 4 + 4, tempoPct: 100 })
      const data = (await chartData(page))!
      await kb.play(planReplay(data.notes, {}).events)
      const r = await result(page)
      if ((r.counts?.missed ?? 0) + (r.counts?.wrong ?? 0) > 0 || r.closeness < 99) dropouts++
      runs++
      if (Date.now() - t0 >= nextSample) {
        await sample()
        nextSample += 60_000
      }
    }
    await sample()
  } finally {
    kb.close()
    await L.close()
    mkdirSync(resolve(__dirname, '../../test-results/perf'), { recursive: true })
    writeFileSync(resolve(__dirname, '../../test-results/perf/soak.json'), JSON.stringify({ minutes: MINUTES, runs, dropouts, samples }, null, 2))
  }
  // Compare the settled second half with the end: growth under 15% (and under 40 MB) of heap.
  const half = samples.filter((s) => s.min >= MINUTES / 3)
  const first = half[0]
  const last = samples.at(-1)!
  console.log(JSON.stringify({ runs, dropouts, first, last }))
  expect(dropouts).toBe(0)
  expect(last.heapMB - first.heapMB).toBeLessThan(Math.max(40, first.heapMB * 0.15))
  expect(last.rendererMB - first.rendererMB).toBeLessThan(Math.max(80, first.rendererMB * 0.2))
})
