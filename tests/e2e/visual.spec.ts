import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { freePractice, go, kf, launch, readyToPlay, result, setWindowSize } from './app'
import { calibrate, playChart, sleep, VirtualKeyboard } from './midi'

/**
 * Every screen × 5 themes × 3 window sizes, saved to docs/screenshots/<theme>/<size>/.
 * Checks each shot for layout breakage: no horizontal overflow, no React error, nothing blank.
 */
const OUT = resolve(__dirname, '../../docs/screenshots')
const THEMES = ['night', 'sakura', 'emerald', 'iris', 'dragonfruit'] as const
const SIZES = [
  { name: 'small', width: 1100, height: 720 },
  { name: 'medium', width: 1440, height: 900 },
  { name: 'large', width: 1920, height: 1200 },
] as const
const SCREENS = ['setup', 'connect', 'library', 'learn', 'play', 'report', 'settings', 'help', 'score-check', 'parts', 'latency'] as const

async function healthy(page: Page, label: string) {
  const h = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    text: document.body.innerText.length,
    crashed: /Something went wrong|Unhandled|TypeError/.test(document.body.innerText),
  }))
  expect(h.crashed, `${label}: error text on screen`).toBe(false)
  expect(h.overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(1)
  expect(h.text, `${label}: blank screen`).toBeGreaterThan(20)
}

test('screenshot matrix', async () => {
  test.setTimeout(30 * 60_000)
  const L = await launch()
  const kb = new VirtualKeyboard().open()
  try {
    const { page, app } = L
    await readyToPlay(page)
    await kb.connect(page)
    await calibrate(page, kb)
    // A real report to show: a short run with a couple of mistakes.
    await freePractice(page, { mode: 'flow', startMeasure: 1, endMeasure: 4, tempoPct: 70 })
    await playChart(page, kb, { wrongEvery: 9, offsetMs: 30, jitterMs: 25, seed: 4 })
    await result(page)

    for (const theme of THEMES) {
      await kf(page, `k.updateSettings({ theme: '${theme}' })`)
      for (const size of SIZES) {
        await setWindowSize(app, size)
        const dir = join(OUT, theme, size.name)
        mkdirSync(dir, { recursive: true })
        for (const screen of SCREENS) {
          if (screen === 'play') {
            await freePractice(page, { mode: 'flow', startMeasure: 36, endMeasure: 37, tempoPct: 70, visibleSec: 3 })
          } else if (screen === 'score-check') {
            await kf(page, `(k.library.setState({ checkId: 'mia-sebastian' }), k.go('score-check'), true)`)
          } else {
            await go(page, screen)
          }
          await sleep(screen === 'score-check' ? 2500 : screen === 'play' ? 900 : 500)
          await healthy(page, `${theme}/${size.name}/${screen}`)
          await page.screenshot({ path: join(dir, `${screen}.jpg`), type: 'jpeg', quality: 70 })
        }
        // The report needs the last result: replay a short run once per size is too slow, so the
        // report screen above reuses the run from the start (it stays in the store).
      }
    }
    await kf(page, `k.updateSettings({ theme: 'night' })`)
  } finally {
    kb.close()
    await L.close()
  }
})
