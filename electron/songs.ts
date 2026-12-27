import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * The song library. Bundled songs ship with the app (assets/songs in dev, renderer/songs in a
 * build); imports live in userData/songs/<id>/. kfsong://<id>/<file> serves a song's files,
 * looking in userData first, so reviews and parts saved in a packaged build are read back.
 */
export const SONG_SCHEME = { scheme: 'kfsong', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }

export type SongKind = 'pdf' | 'musicxml' | 'midi'
export type SongMeta = { id: string; title: string; composer: string; kind: SongKind; sourceName?: string; importedAt?: string }
export type LibraryEntry = { id: string; builtIn: boolean; meta: SongMeta | null; approvedAt: string | null }

const ID = /^[a-z0-9-]+$/
/** Files the renderer may write into a song's folder. */
const SONG_FILES = new Set(['review.json', 'song.json', 'parts.json', 'meta.json', 'import.json'])
const IMPORT_EXT: Record<string, SongKind> = { '.pdf': 'pdf', '.musicxml': 'musicxml', '.xml': 'musicxml', '.mxl': 'musicxml', '.mid': 'midi', '.midi': 'midi' }

export function registerSongs(opts: { isDev: boolean; rendererDir: string }) {
  const bundledDir = opts.isDev ? join(app.getAppPath(), 'assets', 'songs') : join(opts.rendererDir, 'songs')
  const userDir = () => join(app.getPath('userData'), 'songs')
  // OMR scripts ship as extraResources in the packaged app; otherwise they're in the repo.
  const scriptsDir = app.isPackaged ? join(process.resourcesPath, 'scripts') : join(__dirname, '../../scripts') // out/main → repo
  const isBundled = (id: string) => existsSync(join(bundledDir, id, 'parsed.musicxml'))
  const readJson = <T>(file: string): T | null => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T
    } catch {
      return null
    }
  }
  /** A song's file: the userData copy if there is one, else the bundled one. */
  const resolveFile = (id: string, rel: string): string | null => {
    for (const base of [join(userDir(), id), join(bundledDir, id)]) {
      const target = normalize(join(base, rel))
      if (target.startsWith(base + sep) && existsSync(target)) return target
    }
    return null
  }

  protocol.handle('kfsong', async (req) => {
    const { host: id, pathname } = new URL(req.url)
    const file = ID.test(id) ? resolveFile(id, decodeURIComponent(pathname.slice(1))) : null
    if (!file) return new Response('Not found', { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } })
    const res = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('Cache-Control', 'no-store')
    return new Response(res.body, { status: res.status, headers })
  })

  const entry = (id: string, builtIn: boolean): LibraryEntry => {
    const metaFile = resolveFile(id, 'meta.json')
    const reviewFile = resolveFile(id, 'review.json')
    return {
      id,
      builtIn,
      meta: metaFile ? readJson<SongMeta>(metaFile) : null,
      approvedAt: (reviewFile && readJson<{ approvedAt?: string }>(reviewFile)?.approvedAt) || null,
    }
  }
  const dirs = (base: string) => {
    try {
      return readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => d.name)
    } catch {
      return []
    }
  }

  ipcMain.handle('songs:list', (): LibraryEntry[] => {
    const bundled = dirs(bundledDir).filter(isBundled)
    const imported = dirs(userDir()).filter((id) => !bundled.includes(id) && existsSync(join(userDir(), id, 'meta.json')))
    return [...bundled.map((id) => entry(id, true)), ...imported.map((id) => entry(id, false))]
  })

  ipcMain.handle('songs:write', (_e, id: string, name: string, content: string) => {
    if (!ID.test(id) || !SONG_FILES.has(name)) throw new Error('Refused song write')
    // Dev keeps bundled songs' reviews and parts in assets/ (tracked in git); everything else
    // goes to userData.
    const dir = opts.isDev && isBundled(id) ? join(bundledDir, id) : join(userDir(), id)
    mkdirSync(dir, { recursive: true })
    // Every saved file carries a schema version (readers ignore the extra field).
    try {
      const obj = JSON.parse(content)
      if (obj && typeof obj === 'object' && !Array.isArray(obj) && obj.schemaVersion === undefined) content = JSON.stringify({ schemaVersion: 1, ...obj }, null, 2)
    } catch {
      throw new Error(`Refused to write ${name}: not valid JSON`)
    }
    writeFileSync(join(dir, `${name}.tmp`), content)
    renameSync(join(dir, `${name}.tmp`), join(dir, name))
    return join(dir, name)
  })

  ipcMain.handle('songs:pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = await dialog.showOpenDialog(win!, {
      title: 'Import a score',
      properties: ['openFile'],
      filters: [{ name: 'Scores (PDF, MusicXML, MIDI)', extensions: ['pdf', 'musicxml', 'xml', 'mxl', 'mid', 'midi'] }],
    })
    return r.canceled ? null : r.filePaths[0]
  })

  ipcMain.handle('songs:import', async (e, file: string) => {
    const kind = IMPORT_EXT[extname(file).toLowerCase()]
    if (!kind || !existsSync(file)) throw new Error('Choose a PDF, MusicXML (.musicxml, .xml, .mxl) or MIDI (.mid) file.')
    // PDF reading needs two outside tools: say which one is missing before starting.
    if (kind === 'pdf') {
      if (!findAudiveris()) throw new Error('AUDIVERIS_MISSING')
      if (!hasCommand('python3')) throw new Error('PYTHON_MISSING')
    }
    const name = basename(file, extname(file))
    const id = uniqueId(slug(name), (c) => isBundled(c) || existsSync(join(userDir(), c)))
    const dir = join(userDir(), id)
    mkdirSync(dir, { recursive: true })
    const progress = (line: string) => e.sender.send('songs:import-progress', { id, line })
    try {
      const ext = extname(file).toLowerCase()
      let title = prettyTitle(name)
      let composer = ''
      if (kind === 'midi') {
        copyFileSync(file, join(dir, 'source.mid'))
      } else if (ext === '.mxl') {
        copyFileSync(file, join(dir, 'source.mxl'))
        writeFileSync(join(dir, 'parsed.musicxml'), await unzipMusicXml(join(dir, 'source.mxl')))
      } else if (kind === 'musicxml') {
        copyFileSync(file, join(dir, 'parsed.musicxml'))
      } else {
        copyFileSync(file, join(dir, 'source.pdf'))
        progress('Reading the score with Audiveris (optical music recognition). This takes a minute or two per page…')
        await run('bash', [join(scriptsDir, 'omr.sh'), join(dir, 'source.pdf')], progress)
        if (!existsSync(join(dir, 'parsed.musicxml'))) throw new Error('Audiveris produced no MusicXML.')
      }
      if (kind !== 'midi') {
        const head = readFileSync(join(dir, 'parsed.musicxml'), 'utf8').slice(0, 20000)
        title = xmlText(head, 'work-title') || xmlText(head, 'movement-title') || title
        composer = xmlText(head, 'creator type="composer"') || ''
      }
      const meta: SongMeta = { id, title, composer, kind, sourceName: basename(file), importedAt: new Date().toISOString() }
      writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
      return meta
    } catch (err) {
      rmSync(dir, { recursive: true, force: true })
      throw err
    }
  })

  ipcMain.handle('songs:delete', (_e, id: string) => {
    if (!ID.test(id) || isBundled(id)) throw new Error('Only imported songs can be deleted')
    rmSync(join(userDir(), id), { recursive: true, force: true })
    for (const sub of ['learning', 'attempts']) rmSync(join(app.getPath('userData'), sub, `${id}.json`), { force: true })
  })
}

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'song'

function uniqueId(base: string, taken: (id: string) => boolean) {
  let id = base
  for (let i = 2; taken(id); i++) id = `${base}-${i}`
  return id
}

const prettyTitle = (fileName: string) =>
  fileName
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\p{Ll}/gu, (c) => c.toUpperCase())

function xmlText(xml: string, tag: string): string | null {
  const name = tag.split(' ')[0]
  const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]*)</${name}>`))
  return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&quot;/g, '"').trim() || null : null
}

/** Compressed MusicXML: the root file named in META-INF/container.xml (macOS unzip, no dependency). */
async function unzipMusicXml(mxl: string): Promise<string> {
  const container = await capture('unzip', ['-p', mxl, 'META-INF/container.xml'])
  const root = container.match(/full-path="([^"]+)"/)?.[1]
  if (!root) throw new Error('This .mxl file has no MusicXML inside.')
  return capture('unzip', ['-p', mxl, root])
}

function capture(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args)
    const out: Buffer[] = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error(`${cmd} failed (${code})`))))
  })
}

const TOOL_PATH = `${process.env.PATH ?? ''}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin`

/** Audiveris, where scripts/omr.sh looks for it. */
export function findAudiveris(): string | null {
  const candidates = [
    process.env.AUDIVERIS,
    join(homedir(), 'Applications/Audiveris.app/Contents/MacOS/Audiveris'),
    '/Applications/Audiveris.app/Contents/MacOS/Audiveris',
  ]
  return candidates.find((c): c is string => !!c && existsSync(c)) ?? null
}

function hasCommand(cmd: string): boolean {
  return spawnSync('/usr/bin/which', [cmd], { env: { ...process.env, PATH: TOOL_PATH } }).status === 0
}

function run(cmd: string, args: string[], onLine: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: { ...process.env, PATH: TOOL_PATH } })
    const tail: string[] = []
    const feed = (d: Buffer) => {
      for (const line of d.toString('utf8').split('\n')) {
        if (!line.trim()) continue
        tail.push(line)
        if (tail.length > 12) tail.shift()
        onLine(line)
      }
    }
    p.stdout.on('data', feed)
    p.stderr.on('data', feed)
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(tail.slice(-4).join('\n') || `${cmd} exited with ${code}`))))
  })
}
