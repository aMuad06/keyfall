import { expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Midi } from '@tonejs/midi'
import { freePractice, go, kf, launch, readyToPlay, result, waitForAudio } from './app'
import { calibrate, playChart, sleep, VirtualKeyboard } from './midi'

/** Every screen and flow, driven through the UI the way a player would. */
const FIX = resolve(__dirname, '../fixtures')

async function stubOpenDialog(app: ElectronApplication, file: string) {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog
  }, file)
}
async function stubSaveDialog(app: ElectronApplication, file: string) {
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as typeof dialog.showSaveDialog
  }, file)
}

test('first launch from a fresh profile: welcome, desk setup, keyboard sync', async () => {
  const L = await launch()
  try {
    const { page } = L
    await expect(page.getByText('Welcome to Keyfall')).toBeVisible()
    await expect(page.getByText('Set up your desk')).toBeVisible()
    await page.getByRole('button', { name: 'Continue to keyboard sync' }).click()
    await expect(page.getByText(/Connect your keyboard|Press your lowest key|Keyboard synced|Impact GX49|Keyfall Replay/).first()).toBeVisible()
    await waitForAudio(page)
    // Sync with a virtual keyboard: press the lowest key.
    const kb = new VirtualKeyboard().open()
    try {
      await kb.connect(page)
      await kf(page, 'k.recalibrate()')
      await kb.tap(36)
      await page.waitForFunction(() => (window as unknown as { __keyfall: { state: () => { lowestNote: number | null } } }).__keyfall.state().lowestNote === 36)
    } finally {
      kb.close()
    }
    // A second launch on the same profile skips the setup screen.
    await L.app.close()
    const again = await launch({ userData: L.userData })
    await expect(again.page.getByText('Welcome to Keyfall')).toHaveCount(0)
    await again.close()
  } finally {
    rmSync(L.userData, { recursive: true, force: true })
  }
})

test.describe('with a synced keyboard', () => {
  let L: Awaited<ReturnType<typeof launch>>
  const kb = new VirtualKeyboard()
  test.beforeAll(async () => {
    L = await launch()
    await readyToPlay(L.page)
    kb.open()
    await kb.connect(L.page)
    await calibrate(L.page, kb)
  })
  test.afterAll(async () => {
    kb.close()
    await L.close()
  })

  test('Library lists the bundled song and an empty imports area with the logo', async () => {
    await go(L.page, 'library')
    await expect(L.page.getByText("Mia & Sebastian's Theme").first()).toBeVisible()
    await expect(L.page.getByText('No imported scores yet', { exact: false })).toBeVisible()
    await expect(L.page.locator('img[src*="brand/logo"]').first()).toBeVisible()
  })

  test('Learning Path shows parts, the next step and the "not yet approved" badge', async () => {
    await go(L.page, 'learn')
    await expect(L.page.getByText('Part 1 · Listen')).toBeVisible()
    await expect(L.page.getByTestId('chart-unapproved')).toBeVisible()
    await expect(L.page.getByText('Full Performance')).toBeVisible()
  })

  test('Free Practice → report: sub-scores, "Both" playback and .mid export', async () => {
    await freePractice(L.page, { mode: 'flow', startMeasure: 1, endMeasure: 2, tempoPct: 70 })
    await expect(L.page.locator('canvas').first()).toBeVisible()
    await playChart(L.page, kb)
    await result(L.page)
    await expect(L.page.getByText('Closeness').first()).toBeVisible()
    for (const s of ['Notes', 'Timing', 'Duration', 'Tempo']) await expect(L.page.getByText(s, { exact: true }).first()).toBeVisible()
    const both = L.page.getByRole('button', { name: /Both \(me left, score right\)/ })
    await both.click()
    await expect(both.locator('svg.lucide-pause')).toBeVisible()
    await both.click()
    const out = join(mkdtempSync(join(tmpdir(), 'kf-mid-')), 'take.mid')
    await stubSaveDialog(L.app, out)
    await L.page.getByRole('button', { name: /Export \.mid/ }).click()
    await expect.poll(() => existsSync(out)).toBe(true)
    const midi = new Midi(readFileSync(out))
    expect(midi.tracks.reduce((n, t) => n + t.notes.length, 0)).toBeGreaterThan(5)
    // R plays the section again.
    await L.page.keyboard.press('r')
    await expect.poll(() => kf<string>(L.page, 'k.state().route')).toBe('play')
  })

  test('Settings: theme applies at once and persists; colour-blind and reduce motion set their attributes', async () => {
    await go(L.page, 'settings')
    await expect(L.page.getByText('Appearance')).toBeVisible()
    await kf(L.page, `k.updateSettings({ theme: 'emerald', handColors: 'colorblind', reduceMotion: true })`)
    const attrs = await L.page.evaluate(() => ({ ...document.documentElement.dataset }))
    expect(attrs).toMatchObject({ theme: 'emerald', hands: 'colorblind', motion: 'reduce' })
    await sleep(400) // settings save is debounced
    await L.app.close()
    L = await launch({ userData: L.userData, keep: true })
    await waitForAudio(L.page)
    const after = await L.page.evaluate(() => ({ ...document.documentElement.dataset }))
    expect(after).toMatchObject({ theme: 'emerald', hands: 'colorblind', motion: 'reduce' })
    await kf(L.page, `k.updateSettings({ theme: 'night', handColors: 'theme', reduceMotion: false })`)
    await kb.connect(L.page)
    await calibrate(L.page, kb)
  })

  test('MIDI Learn: a GX49 button press is learned and then drives the app', async () => {
    await go(L.page, 'settings')
    const row = L.page.locator('div', { hasText: /^Play \/ pause/ }).locator('..')
    await row.getByRole('button', { name: 'Learn' }).first().click()
    await expect(L.page.getByText('Press a control…')).toBeVisible()
    kb.send([0xb0, 118, 127]) // a transport button sending CC 118
    kb.send([0xb0, 118, 0])
    await expect(L.page.getByText('Press a control…')).toHaveCount(0)
    const map = await kf<Record<string, unknown>>(L.page, 'k.settings.getState().midiLearn')
    expect(Object.keys(map)).toContain('playPause')
  })

  test('Help opens with ? and covers every section', async () => {
    await go(L.page, 'library')
    await L.page.keyboard.press('Shift+Slash')
    await expect(L.page.getByRole('heading', { name: 'Help' })).toBeVisible()
    for (const s of ['Desk setup', 'Tiles', 'Modes', 'Learning Path', 'Grading', 'Shortcuts & MIDI Learn', 'Troubleshooting', 'About']) {
      await L.page.getByRole('navigation', { name: 'Help sections' }).getByRole('button', { name: s }).click()
      await expect(L.page.locator('article h2, article p').first()).toBeVisible()
    }
    await expect(L.page.getByText(/Version \d+\.\d+\.\d+/)).toBeVisible()
  })

  test('Settings → Data: back up now and export all progress', async () => {
    await go(L.page, 'settings')
    await L.page.getByRole('button', { name: 'Back up now' }).click()
    await expect(L.page.getByText(/Backup saved|Nothing to back up yet/)).toBeVisible()
    const out = join(mkdtempSync(join(tmpdir(), 'kf-exp-')), 'export.keyfall.json')
    await stubSaveDialog(L.app, out)
    await L.page.getByRole('button', { name: 'Export all progress…' }).click()
    await expect.poll(() => existsSync(out)).toBe(true)
    expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ format: 'keyfall-export', formatVersion: 1 })
  })

  test('Score Check: the Review queue decides each flag, then approves the chart', async () => {
    await kf(L.page, `(k.library.getState().entries, true)`)
    await go(L.page, 'library')
    await L.page.getByRole('button', { name: /Score Check/ }).first().click()
    const queue = L.page.getByRole('region', { name: 'Review queue' })
    await expect(queue).toBeVisible()
    await expect(queue.getByText('flag 1 of 2')).toBeVisible()
    await queue.getByRole('button', { name: /Play reading/ }).click()
    await queue.getByRole('button', { name: /Stop/ }).click()
    await queue.getByRole('button', { name: /^Approve/ }).click()
    await expect(queue.getByText('flag 2 of 2')).toBeVisible()
    await queue.getByRole('button', { name: /Use alternative/ }).click()
    await queue.getByRole('button', { name: 'Approve chart' }).click()
    await expect(queue.getByText('Chart approved')).toBeVisible()
    await go(L.page, 'learn')
    await expect(L.page.getByTestId('chart-unapproved')).toHaveCount(0)
  })

  test('Parts editor and timing calibration screens open', async () => {
    await go(L.page, 'learn')
    await L.page.getByRole('button', { name: /Edit parts/ }).click()
    await expect.poll(() => kf<string>(L.page, 'k.state().route')).toBe('parts')
    await go(L.page, 'latency')
    await expect(L.page.locator('main')).toContainText(/tap|Tap|click|Click/)
  })

  for (const [kind, file] of [
    ['MusicXML', 'ode-to-joy.musicxml'],
    ['MIDI', 'ode-to-joy.mid'],
  ] as const) {
    test(`import a ${kind} file end to end: Score Check, approve, play it`, async () => {
      await go(L.page, 'library')
      await stubOpenDialog(L.app, join(FIX, file))
      await L.page.getByRole('button', { name: /Import a score/ }).click()
      await expect.poll(() => kf<string>(L.page, 'k.state().route')).toBe('score-check')
      await expect(L.page.getByText(/Ode to Joy/).first()).toBeVisible()
      await L.page.getByRole('button', { name: /Looks right/ }).click()
      await expect(L.page.getByRole('button', { name: /Learning Path/ })).toBeVisible()
      const id = await kf<string>(L.page, 'k.library.getState().checkId')
      await kf(L.page, `k.library.setState({ currentId: ${JSON.stringify(id)} })`)
      await freePractice(L.page, { mode: 'flow', startMeasure: 1, endMeasure: 4, tempoPct: 80 })
      await playChart(L.page, kb)
      const r = await result(L.page)
      expect(r.closeness).toBe(100)
    })
  }

  test('import a PDF through Audiveris (or say plainly what to install)', async () => {
    test.setTimeout(600_000)
    const hasAudiveris = ['/Applications/Audiveris.app', join(process.env.HOME ?? '', 'Applications/Audiveris.app')].some(existsSync)
    await go(L.page, 'library')
    if (!hasAudiveris) {
      await L.app.evaluate(() => {
        process.env.AUDIVERIS = '/nonexistent'
      })
    }
    await stubOpenDialog(L.app, join(FIX, 'ode-to-joy.pdf'))
    await L.page.getByRole('button', { name: /Import a score/ }).click()
    if (!hasAudiveris) {
      await expect(L.page.getByText('PDF import needs Audiveris, which is not installed.')).toBeVisible()
      return
    }
    // Either Score Check opens, or the import's error toast says why (fail fast with its text).
    await expect
      .poll(async () => ((await kf<string>(L.page, 'k.state().route')) === 'score-check' ? 'score-check' : ((await L.page.locator('[data-sonner-toast][data-type="error"]').first().textContent({ timeout: 50 }).catch(() => null)) ?? 'waiting')), { timeout: 540_000 })
      .toBe('score-check')
    await expect(L.page.getByText('Ode to Joy').first()).toBeVisible()
    const notes = await L.page.getByText(/\d+ notes/).first().textContent()
    expect(Number(/(\d+) notes/.exec(notes ?? '')?.[1])).toBeGreaterThan(20)
  })
})
