#!/usr/bin/env node
/**
 * Print the Learning Path parts Keyfall proposes for a song, and with --write save them as
 * assets/songs/<song>/parts.json (the Parts Editor then edits that file).
 *   node scripts/propose-parts.mjs assets/songs/<song> [--write] [--backward]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { createServer } from 'vite'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node scripts/propose-parts.mjs assets/songs/<song> [--write] [--backward]')
  process.exit(1)
}
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  resolve: { alias: { '@': resolve('src') } },
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
})
try {
  const { parseMusicXml } = await server.ssrLoadModule('/src/songs/musicxml.ts')
  const { applyCorrections } = await server.ssrLoadModule('/src/songs/corrections.ts')
  const P = await server.ssrLoadModule('/src/learning/parts.ts')
  const cpath = join(dir, 'corrections.json')
  const corr = existsSync(cpath) ? JSON.parse(readFileSync(cpath, 'utf8')) : { ops: [] }
  let song = parseMusicXml(readFileSync(join(dir, 'parsed.musicxml'), 'utf8'), {
    id: basename(dir), sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts,
  })
  song = applyCorrections(song, corr).song
  // GX49: 49 keys, C2 (MIDI 36) at octave 0.
  const device = { base: 36, count: 49 }
  const plan = P.proposeParts(song, device, process.argv.includes('--backward') ? 'backward' : 'forward')
  const sign = (k) => (k > 0 ? `+${k}` : String(k))
  for (const p of plan.parts) {
    const n = P.notesIn(song, p.fromBeat, p.toBeat).length
    const o = p.octaveSetting
    console.log(`${p.name.padEnd(28)} beats ${String(p.fromBeat).padStart(6)}–${String(p.toBeat).padEnd(6)} ${String(n).padStart(3)} notes  oct R${sign(o.R)} L${sign(o.L)} both${sign(o.both)}${p.bothOutside ? ` (${p.bothOutside} off together)` : ''}${p.repeatOf ? `  repeats ${plan.parts.find((x) => x.id === p.repeatOf).name.split(' · ')[0]}` : ''}`)
  }
  const problems = P.validatePlan(song, plan, device)
  console.log(problems.length ? problems.map((x) => `PROBLEM: ${x.text}`).join('\n') : `${plan.parts.length} parts; every note in exactly one part; each hand fits 49 keys.`)
  if (process.argv.includes('--write')) {
    writeFileSync(join(dir, 'parts.json'), JSON.stringify(plan, null, 2) + '\n')
    console.log(`wrote ${join(dir, 'parts.json')}`)
  }
} finally {
  await server.close()
}
