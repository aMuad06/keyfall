import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'
import { planReplay, type ReplayNote, type ReplayOptions, type ReplaySummary } from '../../scripts/lib/replay-plan'
import { kf } from './app'

const require = createRequire(__filename)
type MidiOut = { sendMessage(m: number[]): void; closePort(): void; openVirtualPort(n: string): void; getPortCount(): number; getPortName(i: number): string; openPort(i: number): void }

export const PORT = 'Keyfall Replay'

/**
 * A virtual CoreMIDI source the app receives through Web MIDI, exactly like a keyboard. The
 * IAC bus is used instead when it is online (KEYFALL_IAC=1). See DECISIONS.md.
 */
export class VirtualKeyboard {
  private out: MidiOut | null = null
  name = PORT

  open() {
    const { Output } = require('@julusian/midi') as { Output: new () => MidiOut }
    this.out = new Output()
    if (process.env.KEYFALL_IAC === '1') {
      for (let i = 0; i < this.out.getPortCount(); i++)
        if (/IAC/i.test(this.out.getPortName(i))) {
          this.name = this.out.getPortName(i)
          this.out.openPort(i)
          return this
        }
    }
    this.out.openVirtualPort(PORT)
    return this
  }

  close() {
    this.out?.closePort()
    this.out = null
  }

  send(msg: number[]) {
    this.out!.sendMessage(msg)
  }
  on(note: number, vel = 80) {
    this.send([0x90, note, vel])
  }
  off(note: number) {
    this.send([0x80, note, 0])
  }
  async tap(note: number, ms = 120) {
    this.on(note)
    await sleep(ms)
    this.off(note)
  }

  /** Make the app listen to this port (and only this one). */
  async connect(page: Page) {
    await sleep(500) // CoreMIDI announces new sources asynchronously
    await kf(page, `k.selectPort(${JSON.stringify(this.name)})`)
    await page.waitForFunction((n) => (window as unknown as { __keyfall: { state: () => { activePort: { name: string } | null } } }).__keyfall.state().activePort?.name === n, this.name)
  }

  /** Schedule events (ms from now) with ~1 ms precision: sleep, then spin the last 2 ms. */
  async play(events: { at: number; msg: number[] }[], leadMs = 200, start = performance.now() + leadMs): Promise<number> {
    for (const e of events) {
      const target = start + e.at
      const wait = target - performance.now() - 2
      if (wait > 0) await sleep(wait)
      while (performance.now() < target) {
        /* spin */
      }
      this.send(e.msg)
    }
    return start
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type ChartData = {
  mode: string
  phase: string
  countIn: boolean
  octaveMode: string
  keyboardLowest: number | null
  zones: { start: number; lowest: number; setting: number }[]
  notes: (ReplayNote & { hand: 'L' | 'R' })[]
}

export const chartData = (page: Page) => kf<ChartData | null>(page, 'k.game?.chartData?.() ?? null')

/** Play the chart on screen as a player would, with optional errors. Returns what was sent. */
export async function playChart(page: Page, kb: VirtualKeyboard, opts: ReplayOptions = {}): Promise<{ summary: ReplaySummary; data: ChartData }> {
  const data = await chartData(page)
  if (!data) throw new Error('Not on the game screen')
  const { events, summary } = planReplay(data.notes, opts)
  await kb.play(events)
  return { summary, data }
}

/** Sync the keyboard the way a player does: Re-sync, then press the lowest key. */
export async function calibrate(page: Page, kb: VirtualKeyboard, lowest = 36) {
  await kf(page, 'k.recalibrate()')
  await sleep(100)
  await kb.tap(lowest)
  await page.waitForFunction((l) => {
    const s = (window as unknown as { __keyfall: { state: () => { lowestNote: number | null; calibrating: boolean } } }).__keyfall.state()
    return s.lowestNote === l && !s.calibrating
  }, lowest)
}
