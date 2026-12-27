#!/usr/bin/env node
/**
 * Print a song measure by measure, as the chart will play it, for reviewing against the score.
 *   node scripts/song-report.mjs assets/songs/<song> [--raw] [--measures 30-46]
 * --raw skips corrections.json.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { createServer } from 'vite'

const dir = process.argv[2]
const raw = process.argv.includes('--raw')
const range = process.argv[process.argv.indexOf('--measures') + 1]?.split('-').map(Number)
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } })
try {
  const { parseMusicXml } = await server.ssrLoadModule('/src/songs/musicxml.ts')
  const { applyCorrections } = await server.ssrLoadModule('/src/songs/corrections.ts')
  const cpath = join(dir, 'corrections.json')
  const corr = !raw && existsSync(cpath) ? JSON.parse(readFileSync(cpath, 'utf8')) : null
  let song = parseMusicXml(readFileSync(join(dir, 'parsed.musicxml'), 'utf8'), {
    id: basename(dir), sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr?.parse?.ignoreOctaveShifts,
  })
  if (corr) {
    const out = applyCorrections(song, corr)
    song = out.song
    for (const r of out.results.filter((x) => !x.ok)) console.log('CORRECTION FAILED:', JSON.stringify(r.op), r.message)
  }
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  const nm = (m) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`
  const frac = (d) => ({ 0.125: '1/32', 0.25: '16th', 0.5: '8th', 0.75: '8th.', 1: 'q', 1.5: 'q.', 2: 'h', 3: 'h.', 4: 'w' })[d] ?? `${+d.toFixed(3)}b`
  console.log(`${song.title} | ${song.keySignature} | ${song.timeSignature.join('/')} | tempo ${song.tempoMap.map((t) => `${t.bpm}@${t.beat}`).join(', ')}`)
  console.log(`${song.measures.length} measures, ${song.notes.length} notes, range ${nm(Math.min(...song.notes.map((n) => n.midi)))}–${nm(Math.max(...song.notes.map((n) => n.midi)))}`)
  if (song.warnings.length) console.log('warnings:', song.warnings.join(' / '))
  for (const m of song.measures) {
    if (range && (m.index < range[0] || m.index > range[1])) continue
    const ns = song.notes.filter((n) => n.measure === m.index)
    console.log(`\n#${m.index} (printed ${m.number}${m.segment ? `.${m.segment}` : ''}) len ${m.durationBeats}b`)
    const onsets = [...new Set(ns.map((n) => n.startBeat))].sort((a, b) => a - b)
    for (const t of onsets) {
      const at = ns.filter((n) => n.startBeat === t)
      const fmt = (h) => at.filter((n) => n.hand === h).map((n) => `${nm(n.midi)}:${frac(n.durationBeats)}${n.ornament ? `(${n.ornament})` : ''}`).join(' ')
      console.log(`  ${String(+(t - m.startBeat + 1).toFixed(3)).padEnd(6)} R ${fmt('R').padEnd(30)} L ${fmt('L')}`)
    }
  }
} finally {
  await server.close()
}
