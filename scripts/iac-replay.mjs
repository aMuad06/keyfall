#!/usr/bin/env node
/**
 * Play a song into Keyfall as MIDI, with configurable timing errors, to test the judge and the
 * Learning Path end to end without the keyboard (build spec §16).
 *
 * Sends to the macOS IAC bus by default (Audio MIDI Setup → Window → Show MIDI Studio →
 * IAC Driver → "Device is online"), or to a virtual port with --virtual. In Keyfall, pick the
 * port under MIDI input on the Connect screen, start a run, then run this: the start tile waits
 * for the first chord, so timing starts with the first note sent.
 *
 *   node scripts/iac-replay.mjs assets/songs/mia-sebastian --measures 1-4 --tempo 50 --hands R
 *   options: --measures a-b  --tempo <pct>  --hands both|R|L  --late <ms>  --jitter <ms>
 *            --speed <factor>  --hold <factor>  --wrong-every <n>  --port <regex>  --virtual
 *            --lowest <midi> (send only notes a 49-key keyboard starting there can play)
 *            --list (show output ports)
 *
 * Dev-only: uses the @julusian/midi devDependency, never bundled into the app.
 */
import { readFileSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import midi from '@julusian/midi'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}
const flag = (name) => args.includes(`--${name}`)

const out = new midi.Output()
if (flag('list')) {
  for (let i = 0; i < out.getPortCount(); i++) console.log(`${i}: ${out.getPortName(i)}`)
  process.exit(0)
}

const dir = args.find((a) => !a.startsWith('--') && !/^[\d.-]+$/.test(a)) ?? 'assets/songs/mia-sebastian'
const [m0, m1] = (opt('measures', '1-4')).split('-').map(Number)
const tempo = Number(opt('tempo', '100'))
const hands = opt('hands', 'both')
const late = Number(opt('late', '0'))
const jitter = Number(opt('jitter', '0'))
const speed = Number(opt('speed', '1'))
const hold = Number(opt('hold', '1'))
const wrongEvery = Number(opt('wrong-every', '0'))
const lowest = opt('lowest') !== undefined ? Number(opt('lowest')) : null

// --- the song, exactly as Keyfall builds it ---
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  resolve: { alias: { '@': resolve('src') } },
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
})
let song, beatToSeconds
try {
  const { parseMusicXml } = await server.ssrLoadModule('/src/songs/musicxml.ts')
  const { applyCorrections } = await server.ssrLoadModule('/src/songs/corrections.ts')
  ;({ beatToSeconds } = await server.ssrLoadModule('/src/songs/load.ts'))
  const corr = JSON.parse(readFileSync(join(dir, 'corrections.json'), 'utf8'))
  song = parseMusicXml(readFileSync(join(dir, 'parsed.musicxml'), 'utf8'), {
    id: basename(dir), sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts,
  })
  song = applyCorrections(song, corr).song
} finally {
  await server.close()
}

const a = song.measures[m0 - 1]
const b = song.measures[m1 - 1]
if (!a || !b) throw new Error(`measures ${m0}-${m1} are outside the song (1-${song.measures.length})`)
const from = a.startBeat
const to = b.startBeat + b.durationBeats
const t0 = beatToSeconds(song, from)
const msAt = (beat) => ((beatToSeconds(song, beat) - t0) * 1000 * 100) / tempo / speed
let notes = song.notes.filter((n) => n.startBeat >= from - 1e-6 && n.startBeat < to - 1e-6 && (hands === 'both' || n.hand === hands))
if (lowest !== null) notes = notes.filter((n) => n.midi >= lowest && n.midi <= lowest + 48)
notes.sort((x, y) => x.startBeat - y.startBeat || x.midi - y.midi)
if (!notes.length) throw new Error('No notes to play in that range')

// --- the port ---
let portName
if (flag('virtual')) {
  portName = 'Keyfall Replay'
  out.openVirtualPort(portName)
  console.log(`Opened virtual port "${portName}". Pick it under MIDI input in Keyfall, then press Enter here.`)
  await new Promise((r) => process.stdin.once('data', r))
} else {
  const re = new RegExp(opt('port', 'IAC'), 'i')
  let idx = -1
  for (let i = 0; i < out.getPortCount(); i++) if (re.test(out.getPortName(i))) idx = i
  if (idx < 0) {
    console.error(`No MIDI output matching ${re}. Enable the IAC Driver (Audio MIDI Setup → MIDI Studio → IAC Driver → "Device is online"), or use --virtual. Ports: ${[...Array(out.getPortCount())].map((_, i) => out.getPortName(i)).join(', ') || 'none'}`)
    process.exit(1)
  }
  portName = out.getPortName(idx)
  out.openPort(idx)
}

// --- the schedule ---
const firstBeat = notes[0].startBeat
const events = []
notes.forEach((n, i) => {
  const first = Math.abs(n.startBeat - firstBeat) < 1e-6
  const err = first ? 0 : late + (jitter ? (Math.random() * 2 - 1) * jitter : 0)
  const on = msAt(n.startBeat) + err
  const off = on + (msAt(n.startBeat + n.durationBeats) - msAt(n.startBeat)) * hold
  const pitch = wrongEvery && i > 0 && i % wrongEvery === 0 ? n.midi + 1 : n.midi
  events.push({ at: on, msg: [0x90, pitch, 80] }, { at: Math.max(on + 5, off - 1), msg: [0x80, pitch, 0] })
})
events.sort((x, y) => x.at - y.at || x.msg[0] - y.msg[0])

console.log(
  `${song.title}: measures ${m0}-${m1}, ${notes.length} notes, ${hands} hand${hands === 'both' ? 's' : ''}, ${tempo}% tempo` +
    `${late ? `, ${late} ms late` : ''}${jitter ? `, ±${jitter} ms jitter` : ''}${speed !== 1 ? `, speed ×${speed}` : ''}${hold !== 1 ? `, holds ×${hold}` : ''}${wrongEvery ? `, wrong every ${wrongEvery}` : ''} → ${portName}`,
)

// Precise enough for a judge with 40 ms windows: sleep until ~2 ms before, then spin.
const start = performance.now() + 300
for (const e of events) {
  const target = start + e.at
  const wait = target - performance.now() - 2
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  while (performance.now() < target) {
    /* spin */
  }
  out.sendMessage(e.msg)
}
await new Promise((r) => setTimeout(r, 200))
out.closePort()
console.log('done')
