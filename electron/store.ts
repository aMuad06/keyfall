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
