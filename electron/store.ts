import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Small JSON key-value store in userData (settings, calibration, progress). */
const file = () => join(app.getPath('userData'), 'keyfall-store.json')
let cache: Record<string, unknown> | null = null

function load(): Record<string, unknown> {
  if (cache) return cache
  try {
    cache = JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    cache = {}
  }
  return cache!
}

function save() {
  const f = file()
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(`${f}.tmp`, JSON.stringify(cache, null, 2))
  renameSync(`${f}.tmp`, f) // atomic replace
}

export function registerStoreIpc() {
  ipcMain.handle('store:get', (_e, key: string) => load()[key])
  ipcMain.handle('store:set', (_e, key: string, value: unknown) => {
    load()[key] = value
    save()
  })
}

/**
 * Song files written by Score Check. In development they go next to the song's source in
 * assets/songs/<id>/ (so reviews and approved charts are tracked in git); packaged builds
 * write to userData/songs/<id>/. Only these file names, only simple ids.
 */
const SONG_FILES = new Set(['review.json', 'song.json', 'parts.json'])

export function registerSongIpc(isDev: boolean) {
  ipcMain.handle('songs:write', (_e, id: string, name: string, content: string) => {
    if (!/^[a-z0-9-]+$/.test(id) || !SONG_FILES.has(name)) throw new Error('Refused song write')
    const base = isDev ? join(app.getAppPath(), 'assets', 'songs') : join(app.getPath('userData'), 'songs')
    const dir = join(base, id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${name}.tmp`), content)
    renameSync(join(dir, `${name}.tmp`), join(dir, name))
    return join(dir, name)
  })
}

/**
 * Recorded attempts, one JSON file per song in userData/attempts/. Every Flow, Classic and
 * Blind run is kept, so the progress chart and regrading always have the raw performance.
 */
export function registerAttemptIpc() {
  const dir = () => join(app.getPath('userData'), 'attempts')
  const fileFor = (songId: string) => {
    if (!/^[a-z0-9-]+$/.test(songId)) throw new Error('Bad song id')
    return join(dir(), `${songId}.json`)
  }
  const read = (songId: string): unknown[] => {
    try {
      return JSON.parse(readFileSync(fileFor(songId), 'utf8'))
    } catch {
      return []
    }
  }
  ipcMain.handle('attempts:list', (_e, songId: string) => read(songId))
  ipcMain.handle('attempts:save', (_e, songId: string, attempt: unknown) => {
    const all = read(songId)
    all.push(attempt)
    mkdirSync(dir(), { recursive: true })
    const f = fileFor(songId)
    writeFileSync(`${f}.tmp`, JSON.stringify(all))
    renameSync(`${f}.tmp`, f)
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

/**
 * Learning Path progress (and the player's edited parts plan), one JSON file per song in
 * userData/learning/, next to the attempts it links to.
 */
export function registerLearningIpc() {
  const dir = () => join(app.getPath('userData'), 'learning')
  const fileFor = (songId: string) => {
    if (!/^[a-z0-9-]+$/.test(songId)) throw new Error('Bad song id')
    return join(dir(), `${songId}.json`)
  }
  ipcMain.handle('learning:get', (_e, songId: string) => {
    try {
      return JSON.parse(readFileSync(fileFor(songId), 'utf8'))
    } catch {
      return null
    }
  })
  ipcMain.handle('learning:set', (_e, songId: string, data: unknown) => {
    mkdirSync(dir(), { recursive: true })
    const f = fileFor(songId)
    writeFileSync(`${f}.tmp`, JSON.stringify(data))
    renameSync(`${f}.tmp`, f)
  })
}
