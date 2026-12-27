import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')

/** The app under test: the built app in out/ by default, or the packaged .app from KEYFALL_APP. */
export function appTarget(): { executablePath?: string; args: string[]; packaged: boolean } {
  const app = process.env.KEYFALL_APP
  if (app) {
    const exe = app.endsWith('.app') ? join(app, 'Contents/MacOS/Keyfall') : app
    return { executablePath: exe, args: [], packaged: true }
  }
  return { args: [join(ROOT, 'out/main/index.js')], packaged: false }
}

export type Launched = { app: ElectronApplication; page: Page; userData: string; close: () => Promise<void> }

/**
 * Launch Keyfall on a throwaway profile with test hooks on. Never touches the owner's data:
 * KEYFALL_USER_DATA points userData at a temp folder that is deleted afterwards.
 */
export async function launch(opts: { userData?: string; keep?: boolean; size?: { width: number; height: number } } = {}): Promise<Launched> {
  const userData = opts.userData ?? mkdtempSync(join(tmpdir(), 'keyfall-e2e-'))
  const t = appTarget()
  const app = await electron.launch({
    executablePath: t.executablePath,
    args: t.args,
    env: { ...process.env, KEYFALL_TEST: '1', KEYFALL_USER_DATA: userData, NODE_ENV: 'production' },
    timeout: 60_000,
  })
  const page = await app.firstWindow()
  await page.waitForFunction(() => !!(window as unknown as { __keyfall?: { device?: unknown } }).__keyfall?.device, null, { timeout: 30_000 })
  if (opts.size) await setWindowSize(app, opts.size)
  return {
    app,
    page,
    userData,
    close: async () => {
      await app.close().catch(() => {})
      if (!opts.keep && !opts.userData) rmSync(userData, { recursive: true, force: true })
    },
  }
}

export async function setWindowSize(app: ElectronApplication, size: { width: number; height: number }) {
  await app.evaluate(({ BrowserWindow }, s) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.setContentSize(s.width, s.height)
  }, size)
}

/** Evaluate against the renderer's test handle. */
export const kf = <T>(page: Page, fn: string): Promise<T> => page.evaluate(`(async () => { const k = window.__keyfall; return (${fn}) })()`) as Promise<T>

/** Skip the first-run screens: setup seen, keyboard synced at C2 (lowest 36, the GX49 default). */
export async function readyToPlay(page: Page, lowest = 36) {
  // After start-up has finished loading saved settings (it would overwrite these otherwise).
  await waitForAudio(page)
  await page.waitForFunction(() => (window as unknown as { __keyfall: { state: () => { midiStatus: string } } }).__keyfall.state().midiStatus !== 'initializing')
  await kf(page, `(k.device.setState({ lowestNote: ${lowest}, calibrating: false }), window.keyfall.store.set('setupSeen', true), window.keyfall.store.set('device', { manualPortName: null, lowestNote: ${lowest} }), true)`)
  await page.waitForFunction((l) => (window as unknown as { __keyfall: { state: () => { lowestNote: number | null } } }).__keyfall.state().lowestNote === l, lowest)
}

export async function waitForAudio(page: Page) {
  await page.waitForFunction(() => (window as unknown as { __keyfall: { state: () => { audioStatus: string } } }).__keyfall.state().audioStatus === 'ready', null, { timeout: 60_000 })
}

export async function go(page: Page, route: string) {
  await kf(page, `k.go(${JSON.stringify(route)})`)
}

export type RunPrefs = { mode?: string; tempoPct?: number; startMeasure?: number; endMeasure?: number; hands?: 'both' | 'R' | 'L'; countIn?: boolean; visibleSec?: number; loop?: boolean }

/** Free Practice on the bundled song with these prefs, ready and waiting at the first tile. */
export async function freePractice(page: Page, prefs: RunPrefs) {
  await go(page, 'learn')
  await page.waitForFunction(() => !!(window as unknown as { __keyfall: { learning: { getState: () => { song: unknown } } } }).__keyfall.learning.getState().song, null, { timeout: 30_000 })
  // Forget the last run's report and game handle, so nothing stale is read back.
  await kf(page, `(k.gameStore.setState({ result: null }), delete k.game, k.go('learn'), true)`)
  await kf(page, `(k.setActiveStep(null), k.setPrefs(${JSON.stringify({ countIn: false, loop: false, hands: 'both', ...prefs })}), k.go('play'), true)`)
  await page.waitForFunction(() => !!(window as unknown as { __keyfall: { game?: unknown } }).__keyfall.game)
  await kf(page, `k.game.start()`)
  await page.waitForFunction(() => (window as unknown as { __keyfall: { game: { phase: () => string } } }).__keyfall.game.phase() === 'ready')
}

export type RunResult = {
  closeness: number
  grade: string
  sub: { notes: number; timing: number; duration: number; tempo: number }
  detail: Record<string, number>
  verdict: string
  mode: string
  counts?: { matched: number; wrong: number; missed: number; extra: number }
}

/** Wait for the report of the run just played. */
export async function result(page: Page, timeout = 60_000): Promise<RunResult> {
  await page.waitForFunction(() => !!(window as unknown as { __keyfall: { game?: { result: () => unknown } } }).__keyfall.game?.result(), null, { timeout })
  return kf<RunResult>(page, 'k.game.result()')
}
