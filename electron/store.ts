import { app, ipcMain } from 'electron'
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
const SONG_FILES = new Set(['review.json', 'song.json'])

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
