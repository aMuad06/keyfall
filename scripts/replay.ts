#!/usr/bin/env node
/**
 * Play a song, the app's current chart, or a saved attempt into Keyfall as real MIDI.
 *
 *   node scripts/replay.ts                         the chart on Keyfall's game screen (dev app or KEYFALL_TEST=1)
 *   node scripts/replay.ts --song assets/songs/mia-sebastian --measures 1-4 --tempo 60 --hands R
 *   node scripts/replay.ts --attempt ~/Library/Application\ Support/keyfall/attempts/mia-sebastian.json --id last
 *
 * Errors:  --speed 0.9  --offset 100 (ms late; negative = early)  --jitter 25 (± ms)  --seed 7
 *          --drop-every 10  --wrong-every 8  --extra-every 12  --hold 0.5
 * Output:  the macOS IAC bus if it is online (--port <regex> picks another output); otherwise a
 *          virtual CoreMIDI source named "Keyfall Replay" (still the app's real MIDI input);
 *          --virtual forces that; --via-app sends through the running app's input bus instead.
 *          --select tells the running app to listen to the chosen port first.
 * Other:   --list (MIDI outputs)  --debug-port 9333  --dry-run (print the plan)
 *
 * In software octave mode the app adds an octave offset per zone, so the script sends each
 * note's raw key (song pitch minus that offset), exactly as a player at the synced octave would.
 */
import { readFileSync } from 'node:fs'
import { resolve, join, basename } from 'node:path'
import { createRequire } from 'node:module'
import { planReplay, type ReplayNote, type ReplayOptions } from './lib/replay-plan.ts'
import { connectApp, type AppConnection } from './lib/cdp.ts'

const require = createRequire(import.meta.url)
const args = process.argv.slice(2)
const opt = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}
const num = (name: string, fallback: number) => Number(opt(name, String(fallback)))
const flag = (name: string) => args.includes(`--${name}`)

const IAC_STEPS = `The IAC bus is offline. To enable it:
  1. Open Audio MIDI Setup (Applications › Utilities).
  2. Window › Show MIDI Studio.
  3. Double-click "IAC Driver".
  4. Tick "Device is online" and click Apply.
Using a virtual CoreMIDI source ("Keyfall Replay") instead: Keyfall receives it through the same Web MIDI input.`

type MidiOut = { sendMessage(m: number[]): void; closePort(): void; getPortCount(): number; getPortName(i: number): string; openPort(i: number): void; openVirtualPort(n: string): void }

async function main() {
  const midi = require('@julusian/midi') as { Output: new () => MidiOut }
  const out = new midi.Output()
  if (flag('list')) {
    for (let i = 0; i < out.getPortCount(); i++) console.log(`${i}: ${out.getPortName(i)}`)
    return
  }
  const debugPort = num('debug-port', 9333)
  const errors: ReplayOptions = {
    speed: num('speed', 1),
    offsetMs: num('offset', 0),
    jitterMs: num('jitter', 0),
    dropEvery: num('drop-every', 0),
    wrongEvery: num('wrong-every', 0),
    extraEvery: num('extra-every', 0),
    hold: num('hold', 1),
    seed: num('seed', 1),
  }

  let app: AppConnection | null = null
  const getApp = async () => (app ??= await connectApp(debugPort))
  let notes: ReplayNote[]
  let label: string
  if (opt('song')) ({ notes, label } = await fromSong(opt('song')!))
  else if (opt('attempt')) ({ notes, label } = await fromAttempt(opt('attempt')!, opt('id', 'last')!, await getApp().catch(() => null)))
  else ({ notes, label } = await fromApp(await getApp()))

  const { events, summary } = planReplay(notes, errors)
  const desc = Object.entries(errors)
    .filter(([k, v]) => (k === 'speed' || k === 'hold' ? v !== 1 : k === 'seed' ? false : v))
    .map(([k, v]) => `${k} ${v}`)
    .join(', ')
  console.log(`${label}: ${summary.notes} notes played${summary.dropped ? `, ${summary.dropped} dropped` : ''}${summary.wrong ? `, ${summary.wrong} wrong` : ''}${summary.extra ? `, ${summary.extra} extra` : ''}${desc ? ` (${desc})` : ''}`)
  if (flag('dry-run')) {
    console.log(JSON.stringify(events.slice(0, 20)))
    return
  }

  // --- output ---
  let send: (m: number[]) => void
  let close = () => {}
  let portName: string
  if (flag('via-app')) {
    const a = await getApp()
    portName = 'the app input bus'
    send = (m) => void a.evaluate(`window.__keyfall.midiIn(${JSON.stringify(m)})`)
  } else {
    const re = new RegExp(opt('port', 'IAC')!, 'i')
    let idx = -1
    if (!flag('virtual')) for (let i = 0; i < out.getPortCount(); i++) if (re.test(out.getPortName(i))) idx = i
    if (idx >= 0) {
      portName = out.getPortName(idx)
      out.openPort(idx)
    } else {
      if (!flag('virtual') && !opt('port')) console.log(IAC_STEPS)
      portName = 'Keyfall Replay'
      out.openVirtualPort(portName)
    }
    send = (m) => out.sendMessage(m)
    close = () => out.closePort()
    if (flag('select')) {
      const a = await getApp()
      await new Promise((r) => setTimeout(r, 400)) // let CoreMIDI announce the new source
      await a.evaluate(`window.__keyfall.selectPort(${JSON.stringify(portName)})`)
      await new Promise((r) => setTimeout(r, 400))
    }
  }
  console.log(`→ ${portName}`)

  // Precise enough for 40 ms judge windows: sleep until ~2 ms before each event, then spin.
  const start = performance.now() + 300
  for (const e of events) {
    const target = start + e.at
    const wait = target - performance.now() - 2
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    while (performance.now() < target) {
      /* spin */
    }
    send(e.msg)
  }
  await new Promise((r) => setTimeout(r, 300))
  close()
  app?.close()
  console.log('done')
}

/** The chart on the game screen, exactly as the app will judge it. */
async function fromApp(app: AppConnection) {
  const data = (await app.evaluate(`window.__keyfall?.game?.chartData?.() ?? null`)) as null | {
    notes: ReplayNote[]
    phase: string
    mode: string
    octaveMode: string
  }
  if (!data) throw new Error('Keyfall is not on the game screen (open Free Practice or a Learning Path step first).')
  if (!data.notes.length) throw new Error('The chart on screen has no notes to play.')
  return { notes: data.notes, label: `Keyfall's current chart (${data.mode}, ${data.octaveMode} octaves)` }
}

/** A song folder at a tempo and measure range (built with the app's own chart code). */
async function fromSong(dirArg: string) {
  const dir = resolve(dirArg)
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
    ssr: { noExternal: ['@tonejs/midi'] },
  })
  try {
    const { parseMusicXml } = await server.ssrLoadModule('/src/songs/musicxml.ts')
    const { applyCorrections } = await server.ssrLoadModule('/src/songs/corrections.ts')
    const { buildChart, zoneAt } = await server.ssrLoadModule('/src/game/chart.ts')
    const { GX49 } = await server.ssrLoadModule('/src/devices/gx49.ts')
    const corr = JSON.parse(readFileSync(join(dir, 'corrections.json'), 'utf8'))
    let song = parseMusicXml(readFileSync(join(dir, 'parsed.musicxml'), 'utf8'), { id: basename(dir), sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts })
    song = applyCorrections(song, corr).song
    const [m0, m1] = opt('measures', `1-${song.measures.length}`)!.split('-').map(Number)
    const hands = opt('hands', 'both')
    const chart = buildChart(song, { tempoPct: num('tempo', 100), startMeasure: m0, endMeasure: m1, hands, octave: { kind: 'zones' }, base: GX49.defaultLowestNote, count: GX49.keyCount })
    const kbLowest = opt('keyboard-lowest') !== undefined ? num('keyboard-lowest', 0) : null
    const notes: ReplayNote[] = chart.notes
      .filter((n: { judged: boolean }) => n.judged)
      .map((n: { midi: number; start: number; end: number; chord: number }) => ({ ...n, shift: kbLowest === null ? 0 : zoneAt(chart, n.start).lowest - kbLowest }))
    return { notes, label: `${song.title}, measures ${m0}–${m1}, ${hands}, ${num('tempo', 100)}%` }
  } finally {
    await server.close()
  }
}

/** A saved attempt, played back as recorded (its timing errors included). */
async function fromAttempt(file: string, id: string, app: AppConnection | null) {
  const list = JSON.parse(readFileSync(resolve(file), 'utf8')) as { id: string; events: { midi: number; onMs: number; offMs: number }[] }[]
  const a = id === 'last' ? list.at(-1) : list.find((x) => x.id === id)
  if (!a) throw new Error(`No attempt ${id} in ${file}`)
  // Shift for software octaves, from the app's current chart when it is open.
  const data = app ? ((await app.evaluate(`window.__keyfall?.game?.chartData?.() ?? null`)) as null | { zones: { start: number; lowest: number }[]; keyboardLowest: number | null; octaveMode: string }) : null
  const shiftAt = (t: number) => {
    if (!data || data.octaveMode !== 'software' || data.keyboardLowest === null || !data.zones.length) return 0
    const z = [...data.zones].reverse().find((x) => x.start <= t) ?? data.zones[0]
    return z.lowest - data.keyboardLowest
  }
  const t0 = a.events[0]?.onMs ?? 0
  const notes: ReplayNote[] = a.events.map((e, i) => ({ midi: e.midi, start: e.onMs, end: Math.max(e.offMs, e.onMs + 10), chord: Math.abs(e.onMs - t0) < 1 ? -1 : i, shift: shiftAt(e.onMs) }))
  return { notes, label: `attempt ${a.id} (${a.events.length} notes)` }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
