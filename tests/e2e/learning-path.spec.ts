import { expect, test, type Page } from '@playwright/test'
import { go, kf, launch, readyToPlay } from './app'
import { calibrate, playChart, sleep, VirtualKeyboard } from './midi'

/**
 * The full Learning Path for Part 1, played over real MIDI: Listen, then each hand's notes
 * (Wait) and timing (Flow, climbing the tempo ladder), then both hands, until Together in
 * time is passed. Each step is reached the way the player reaches it: Continue / Next.
 */
type Active = { kind: string; mode: string; partId?: string; part?: { id: string }; tempoPct?: number } | null
type LearnState = { parts: { id: string }[]; progress: { parts: Record<string, { passed: Record<number, string> }> } }

const panel = (page: Page) => kf<string>(page, 'k.game?.panel?.()')
const active = (page: Page) => kf<Active>(page, 'k.learning.getState().active')

test('Learning Path Part 1: Listen through Together in time', async () => {
  test.setTimeout(30 * 60_000)
  const L = await launch()
  const kb = new VirtualKeyboard().open()
  const log: string[] = []
  try {
    const { page } = L
    await readyToPlay(page)
    await kb.connect(page)
    await calibrate(page, kb)
    await go(page, 'learn')
    await page.waitForFunction(() => !!(window as unknown as { __keyfall: { learn?: { state: () => { parts?: unknown[] } } } }).__keyfall.learn?.state().parts?.length)
    const state = () => kf<LearnState>(page, 'k.learn.state()')
    const part1 = (await state()).parts[0].id
    const passed = async () => (await state()).progress.parts[part1]?.passed ?? {}

    await kf(page, 'k.learn.open(0, 1)') // Part 1 · Listen
    for (let i = 0; i < 60 && !(await passed())[7]; i++) {
      await page.waitForFunction(() => {
        const g = (window as unknown as { __keyfall: { game?: { panel: () => string } } }).__keyfall.game
        return g && ['setup', 'step-result'].includes(g.panel())
      }, null, { timeout: 120_000 })
      const a = await active(page)
      const partId = a?.partId ?? a?.part?.id
      if (partId && partId !== part1) {
        // The path moved on to another part (e.g. a review): come back to Part 1's next stage.
        const p = await passed()
        const stage = [1, 2, 3, 4, 5, 6, 7].find((n) => !p[n])!
        await kf(page, `k.learn.open(0, ${stage})`)
        continue
      }
      if ((await panel(page)) === 'step-result') {
        await kf(page, 'k.game.next()')
        continue
      }
      console.log(`step ${i}: ${a?.kind} ${a?.mode} ${a?.tempoPct}% panel=${await panel(page)}`)
      await kf(page, 'k.game.start()')
      if (a?.mode !== 'listen') {
        await page.waitForFunction(() => (window as unknown as { __keyfall: { game: { phase: () => string } } }).__keyfall.game.phase() === 'ready')
        await playChart(page, kb)
      }
      // Wait/Listen steps show their result on the game screen; graded (Flow) steps open the
      // Report, whose "Next step" (Enter) is how the player moves on.
      await page.waitForFunction(() => {
        const k = (window as unknown as { __keyfall: { state: () => { route: string }; game?: { panel: () => string } } }).__keyfall
        return k.state().route === 'report' || ['step-result', 'summary', 'failed'].includes(k.game?.panel() ?? '')
      }, null, { timeout: 90_000 }).catch(async () => {
        throw new Error(`stuck: panel=${await panel(page)} phase=${await kf(page, 'k.game.phase()')} counts=${JSON.stringify(await kf(page, 'k.game.counts()'))} active=${JSON.stringify(await active(page))} chart=${JSON.stringify(await kf(page, 'k.game.chart()'))} result=${JSON.stringify(await kf(page, 'k.game.result() && { c: k.game.result().closeness, m: k.game.result().mode }'))} route=${await kf(page, 'k.state().route')}`)
      })
      if ((await kf<string>(page, 'k.state().route')) === 'report') {
        await kf(page, 'delete k.game')
        await page.keyboard.press('Enter')
        await page.waitForFunction(() => {
          const k = (window as unknown as { __keyfall: { state: () => { route: string }; game?: unknown } }).__keyfall
          return k.state().route !== 'report' && (k.state().route !== 'play' || !!k.game)
        })
        if ((await kf<string>(page, 'k.state().route')) === 'learn') {
          // The session ended (its summary is showing): start the next one at Part 1's first open stage.
          const done = await passed()
          const stage = [1, 2, 3, 4, 5, 6, 7].find((n) => !done[n])
          if (stage) await kf(page, `k.learn.open(0, ${stage})`)
        }
      }
      const p = await passed()
      log.push(`${a?.kind} ${a?.tempoPct ?? ''}% → passed ${Object.keys(p).join(',')}`)
      console.log(log.at(-1))
      await sleep(200)
    }
    console.log(log.join('\n'))
    const p = await passed()
    for (const stage of [1, 2, 3, 4, 5, 6, 7]) expect(p[stage], `stage ${stage} passed`).toBeTruthy()
  } finally {
    kb.close()
    await L.close()
  }
})
