/**
 * Automatic score checks for a song folder: durations per voice, ties, accidental carry,
 * ottava brackets (MusicXML as written) and hand spans (chart as played).
 *
 *   node scripts/score-check.ts [assets/songs/mia-sebastian] [--json]
 *
 * Exit code 0 always: findings are for a reviewer, not a gate. See docs/score-review.md.
 */
import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const dir = resolve(args.find((a) => !a.startsWith('--')) ?? 'assets/songs/mia-sebastian')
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
  const { runScoreChecks } = await server.ssrLoadModule('/src/songs/score-checks.ts')
  const { measureLabel } = await server.ssrLoadModule('/src/songs/measures.ts')
  const corr = JSON.parse(readFileSync(join(dir, 'corrections.json'), 'utf8'))
  const xml = readFileSync(join(dir, 'parsed.musicxml'), 'utf8')
  const parsed = parseMusicXml(xml, { id: basename(dir), sourceFile: 'source.pdf', sourceKind: 'pdf', ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts })
  const song = applyCorrections(parsed, corr).song
  const findings = runScoreChecks(xml, corr, song)
  if (args.includes('--json')) {
    console.log(JSON.stringify(findings, null, 2))
  } else {
    const open = findings.filter((f: { corrected?: boolean }) => !f.corrected)
    console.log(`${song.title}: ${findings.length} finding(s), ${findings.length - open.length} already handled by corrections.json`)
    for (const f of findings) {
      console.log(`  m. ${measureLabel(song, f.measure)}  [${f.kind}]${f.corrected ? ' (corrected)' : ''}  ${f.message}`)
    }
  }
} finally {
  await server.close()
}
