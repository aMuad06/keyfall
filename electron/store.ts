import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { CURRENT_SCHEMA, migrate, SONG_DATA_FILES, validateBundle, type ExportBundle, type FileKind } from './migrations'

/**
 * The player's saved data, all in userData:
 *   keyfall-store.json   settings, calibration, preferences (key-value)
 *   attempts/<song>.json every recorded run
 *   learning/<song>.json Learning Path progress
 *   songs/<id>/*.json    per-song review/approval, parts, metadata
 *   backups/<stamp>/     automatic copies (the last 5)
 *
 * Every file is a versioned envelope (see migrations.ts). A file that can't be parsed is never
 * overwritten: it is moved to backups/corrupt/ and the app is told, so it can say so plainly.
 */
const ud = () => app.getPath('userData')
const storeFile = () => join(ud(), 'keyfall-store.json')
const attemptsDir = () => join(ud(), 'attempts')
const learningDir = () => join(ud(), 'learning')
const songsDir = () => join(ud(), 'songs')
const backupsDir = () => join(ud(), 'backups')
const KEEP_BACKUPS = 5

const songFile = (dir: string, songId: string) => {
  if (!/^[a-z0-9-]+$/.test(songId)) throw new Error('Bad song id')
  return join(dir, `${songId}.json`)
}

export type DataProblem = { file: string; movedTo: string; reason: string }
const problems: DataProblem[] = []

function writeAtomic(file: string, content: string) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, content)
  renameSync(`${file}.tmp`, file)
}

const writeEnvelope = (kind: FileKind, file: string, data: unknown) => writeAtomic(file, JSON.stringify({ schemaVersion: CURRENT_SCHEMA[kind], data }))

/** Read a versioned file; missing → fallback; unreadable → quarantined, reported, fallback. */
function readData<T>(kind: FileKind, file: string, fallback: T): T {
  if (!existsSync(file)) return fallback
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    quarantine(file, `could not be read (${(err as Error).message})`)
    return fallback
  }
  try {
    const { envelope, migrated } = migrate(kind, raw)
    if (migrated) writeEnvelope(kind, file, envelope.data)
    return envelope.data as T
  } catch (err) {
    quarantine(file, (err as Error).message)
    return fallback
  }
}

function quarantine(file: string, reason: string) {
  const dir = join(backupsDir(), 'corrupt')
  mkdirSync(dir, { recursive: true })
  const movedTo = join(dir, `${stamp()}-${basename(file)}`)
  try {
    renameSync(file, movedTo)
  } catch {
    /* leave it where it is; we still won't overwrite it this session */
  }
  problems.push({ file: file.replace(ud(), '~'), movedTo, reason })
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-')

// --- backups ---

function listFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []
}

/** Copy everything the player owns into backups/<stamp>-<reason>/, then keep the newest 5. */
export function backup(reason: string): string | null {
  const files: [string, string][] = []
  if (existsSync(storeFile())) files.push([storeFile(), 'keyfall-store.json'])
  for (const f of listFiles(attemptsDir())) files.push([join(attemptsDir(), f), join('attempts', f)])
  for (const f of listFiles(learningDir())) files.push([join(learningDir(), f), join('learning', f)])
  if (existsSync(songsDir()))
    for (const id of readdirSync(songsDir())) for (const f of SONG_DATA_FILES) if (existsSync(join(songsDir(), id, f))) files.push([join(songsDir(), id, f), join('songs', id, f)])
  if (!files.length) return null
  const dest = join(backupsDir(), `${stamp()}-${reason}`)
  for (const [from, rel] of files) {
    mkdirSync(dirname(join(dest, rel)), { recursive: true })
    copyFileSync(from, join(dest, rel))
  }
  pruneBackups()
  return dest
}

function backupDirs(): string[] {
  if (!existsSync(backupsDir())) return []
  return readdirSync(backupsDir())
    .filter((d) => d !== 'corrupt' && statSync(join(backupsDir(), d)).isDirectory())
    .sort()
}

function pruneBackups() {
  const dirs = backupDirs()
  for (const d of dirs.slice(0, Math.max(0, dirs.length - KEEP_BACKUPS))) rmSync(join(backupsDir(), d), { recursive: true, force: true })
}

/**
 * At launch: back up before migrating anything, then migrate every file to the current schema,
 * and take a daily backup otherwise.
 */
export function prepareData() {
  const pending: [FileKind, string][] = []
  const check = (kind: FileKind, file: string) => {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (migrate(kind, raw).migrated) pending.push([kind, file])
    } catch {
      /* unreadable: readData quarantines it on first use */
    }
  }
  if (existsSync(storeFile())) check('store', storeFile())
  for (const f of listFiles(attemptsDir())) check('attempts', join(attemptsDir(), f))
  for (const f of listFiles(learningDir())) check('learning', join(learningDir(), f))
  if (pending.length) {
    backup(`before-schema-${CURRENT_SCHEMA.store}`)
    for (const [kind, file] of pending) readData(kind, file, null)
  }
  const last = backupDirs().at(-1)
  const lastTime = last ? statSync(join(backupsDir(), last)).mtimeMs : 0
  if (Date.now() - lastTime > 24 * 3600 * 1000) backup('daily')
  loadStore()
}

// --- key-value store ---

let cache: Record<string, unknown> | null = null
function loadStore(): Record<string, unknown> {
  cache ??= readData<Record<string, unknown>>('store', storeFile(), {})
  return cache
}
const saveStore = () => writeEnvelope('store', storeFile(), cache)

export function registerStoreIpc() {
  ipcMain.handle('store:get', (_e, key: string) => loadStore()[key])
  ipcMain.handle('store:set', (_e, key: string, value: unknown) => {
    loadStore()[key] = value
    saveStore()
  })
}

/** Recorded attempts, one file per song: every Flow, Classic and Blind run, for charts and regrading. */
export function registerAttemptIpc() {
  const read = (songId: string) => readData<unknown[]>('attempts', songFile(attemptsDir(), songId), [])
  ipcMain.handle('attempts:list', (_e, songId: string) => read(songId))
  ipcMain.handle('attempts:save', (_e, songId: string, attempt: unknown) => {
    const all = read(songId)
    all.push(attempt)
    writeEnvelope('attempts', songFile(attemptsDir(), songId), all)
    return all.length
  })
  ipcMain.handle('attempts:export-mid', async (e, suggestedName: string, bytes: Uint8Array) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { defaultPath: suggestedName.replace(/[^\w .-]/g, '_'), filters: [{ name: 'MIDI file', extensions: ['mid'] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, Buffer.from(bytes))
    return r.filePath
  })
  ipcMain.handle('win:fullscreen', (e, on: boolean) => {
    BrowserWindow.fromWebContents(e.sender)?.setFullScreen(on)
  })
}

/** Learning Path progress (and the player's edited parts plan), one file per song. */
export function registerLearningIpc() {
  ipcMain.handle('learning:get', (_e, songId: string) => readData<unknown>('learning', songFile(learningDir(), songId), null))
  ipcMain.handle('learning:set', (_e, songId: string, data: unknown) => writeEnvelope('learning', songFile(learningDir(), songId), data))
}

// --- Settings → Data ---

function collect(): ExportBundle {
  const attempts: Record<string, unknown[]> = {}
  for (const f of listFiles(attemptsDir())) attempts[f.slice(0, -5)] = readData('attempts', join(attemptsDir(), f), [])
  const learning: Record<string, unknown> = {}
  for (const f of listFiles(learningDir())) learning[f.slice(0, -5)] = readData('learning', join(learningDir(), f), null)
  const songFiles: Record<string, Record<string, string>> = {}
  if (existsSync(songsDir()))
    for (const id of readdirSync(songsDir())) {
      for (const f of SONG_DATA_FILES) {
        const p = join(songsDir(), id, f)
        if (existsSync(p)) (songFiles[id] ??= {})[f] = readFileSync(p, 'utf8')
      }
    }
  return { format: 'keyfall-export', formatVersion: 1, appVersion: app.getVersion(), exportedAt: new Date().toISOString(), store: { ...loadStore() }, attempts, learning, songFiles }
}

export function registerDataIpc() {
  ipcMain.handle('data:problems', () => problems.splice(0))
  ipcMain.handle('data:info', () => ({ folder: ud(), backups: backupDirs().map((d) => d), keep: KEEP_BACKUPS }))
  ipcMain.handle('data:backup', () => backup('manual'))
  ipcMain.handle('data:export', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { defaultPath: `Keyfall progress ${new Date().toISOString().slice(0, 10)}.keyfall.json`, filters: [{ name: 'Keyfall export', extensions: ['json'] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, JSON.stringify(collect(), null, 1))
    return r.filePath
  })
  /** Step 1 of import: pick and validate a file; nothing changes yet. */
  ipcMain.handle('data:import-pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { properties: ['openFile' as const], filters: [{ name: 'Keyfall export', extensions: ['json'] }] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    return inspectImport(r.filePaths[0])
  })
  /** Step 2, after the player confirms: back up, then replace everything with the file. */
  ipcMain.handle('data:import-apply', (e, file: string, confirm: string) => {
    if (confirm !== 'REPLACE') throw new Error('Import needs confirmation.')
    const b = readBundle(file)
    const dest = backup('before-import')
    applyBundle(b)
    setTimeout(() => BrowserWindow.fromWebContents(e.sender)?.webContents.reload(), 50)
    return dest
  })
  /** Reset, after the player confirms. scope 'progress' keeps settings and calibration. */
  ipcMain.handle('data:reset', (e, scope: 'progress' | 'everything', confirm: string) => {
    if (confirm !== 'RESET') throw new Error('Reset needs confirmation.')
    const dest = backup('before-reset')
    rmSync(attemptsDir(), { recursive: true, force: true })
    rmSync(learningDir(), { recursive: true, force: true })
    if (existsSync(songsDir())) for (const id of readdirSync(songsDir())) rmSync(join(songsDir(), id, 'review.json'), { force: true })
    if (scope === 'everything') {
      cache = {}
      saveStore()
    } else {
      const keep = loadStore()
      delete keep['currentSong']
      saveStore()
    }
    setTimeout(() => BrowserWindow.fromWebContents(e.sender)?.webContents.reload(), 50)
    return dest
  })
}

function readBundle(file: string): ExportBundle {
  const b = JSON.parse(readFileSync(file, 'utf8'))
  const err = validateBundle(b)
  if (err) throw new Error(err)
  return b as ExportBundle
}

function inspectImport(file: string) {
  try {
    const b = readBundle(file)
    const runs = Object.values(b.attempts).reduce((n, a) => n + a.length, 0)
    return { ok: true as const, file, exportedAt: b.exportedAt, appVersion: b.appVersion, songs: Object.keys(b.learning).length, attempts: runs }
  } catch (err) {
    return { ok: false as const, file, error: (err as Error).message }
  }
}

function applyBundle(b: ExportBundle) {
  rmSync(attemptsDir(), { recursive: true, force: true })
  rmSync(learningDir(), { recursive: true, force: true })
  cache = { ...b.store }
  saveStore()
  for (const [id, list] of Object.entries(b.attempts)) writeEnvelope('attempts', songFile(attemptsDir(), id), list)
  for (const [id, data] of Object.entries(b.learning)) writeEnvelope('learning', songFile(learningDir(), id), data)
  for (const [id, files] of Object.entries(b.songFiles ?? {})) for (const [name, content] of Object.entries(files)) writeAtomic(join(songsDir(), id, name), content)
}
