import { expect, test } from '@playwright/test'
import { planReplay } from '../../scripts/lib/replay-plan'
import { freePractice, kf, launch, readyToPlay, result } from './app'
import { calibrate, chartData, sleep, VirtualKeyboard } from './midi'

/**
 * Hot-plug: the keyboard's port disappears mid-run and comes back. The run pauses at the next
 * tile while it's gone (nothing judged), and carries on cleanly when it returns.
 */
test('closing and reopening the MIDI port mid-run pauses and resumes cleanly', async () => {
  test.setTimeout(180_000)
  const L = await launch()
  const kb = new VirtualKeyboard().open()
  try {
    const { page } = L
    await readyToPlay(page)
    await kb.connect(page)
    await calibrate(page, kb)
    await freePractice(page, { mode: 'flow', startMeasure: 1, endMeasure: 8, tempoPct: 70 })
    const data = (await chartData(page))!
    const chords = [...new Set(data.notes.map((n) => n.start))].sort((a, b) => a - b)
    const cut = chords[Math.floor(chords.length / 2)]
    const before = data.notes.filter((n) => n.start < cut)
    const after = data.notes.filter((n) => n.start >= cut)

    // First half, then the keyboard "unplugs" (the virtual source closes) 400 ms before the
    // next chord is due: well inside the time it takes the app to notice (~260 ms).
    const t0 = Math.min(...data.notes.map((n) => n.start))
    const unplugAt = cut - t0 - 400
    const plan = planReplay(before, {}).events.filter((e) => e.at < unplugAt)
    const start = await kb.play(plan)
    while (performance.now() < start + unplugAt) await sleep(1)
    kb.close()
    await page.waitForFunction(() => (window as unknown as { __keyfall: { state: () => { midiStatus: string } } }).__keyfall.state().midiStatus !== 'connected')
    await expect.poll(() => kf<string>(page, 'k.game.phase()')).toBe('ready')
    const counts = await kf<{ miss: number }>(page, 'k.game.counts()')
    // Time stands still while it's unplugged: no misses pile up.
    await sleep(2500)
    expect((await kf<{ miss: number }>(page, 'k.game.counts()')).miss).toBe(counts.miss)
    await expect(page.getByText(/disconnected/).first()).toBeVisible()

    // Plug back in: the app reattaches by itself (the port was chosen by name), then the next tile resumes.
    kb.open()
    await page.waitForFunction(() => (window as unknown as { __keyfall: { state: () => { activePort: { name: string } | null } } }).__keyfall.state().activePort?.name === 'Keyfall Replay', null, { timeout: 15_000 })
    // CoreMIDI needs a moment before a newly announced source delivers (same as at first connect).
    await sleep(1000)
    await kb.play(planReplay(after, {}).events)
    const r = await result(page)
    expect(r.counts ?? {}).toMatchObject({ wrong: 0, missed: 0 })
    expect((r as unknown as { counts: { matched: number } }).counts.matched).toBe(data.notes.length)
    expect(r.closeness).toBeGreaterThanOrEqual(90)
  } finally {
    kb.close()
    await L.close()
  }
})
