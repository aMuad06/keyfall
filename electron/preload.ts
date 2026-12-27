import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('keyfall', {
  platform: process.platform,
  /** KEYFALL_TEST=1: integration and E2E tests may drive the app (window.__keyfall). */
  testMode: process.env['KEYFALL_TEST'] === '1',
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  store: {
    get: (key: string) => ipcRenderer.invoke('store:get', key),
    set: (key: string, value: unknown) => ipcRenderer.invoke('store:set', key, value),
  },
  attempts: {
    list: (songId: string) => ipcRenderer.invoke('attempts:list', songId),
    save: (songId: string, attempt: unknown) => ipcRenderer.invoke('attempts:save', songId, attempt) as Promise<number>,
    exportMid: (name: string, bytes: Uint8Array) => ipcRenderer.invoke('attempts:export-mid', name, bytes) as Promise<string | null>,
  },
  learning: {
    get: (songId: string) => ipcRenderer.invoke('learning:get', songId),
    set: (songId: string, data: unknown) => ipcRenderer.invoke('learning:set', songId, data) as Promise<void>,
  },
  data: {
    problems: () => ipcRenderer.invoke('data:problems'),
    info: () => ipcRenderer.invoke('data:info'),
    backup: () => ipcRenderer.invoke('data:backup') as Promise<string | null>,
    exportAll: () => ipcRenderer.invoke('data:export') as Promise<string | null>,
    importPick: () => ipcRenderer.invoke('data:import-pick'),
    importApply: (file: string, confirm: string) => ipcRenderer.invoke('data:import-apply', file, confirm) as Promise<string | null>,
    reset: (scope: 'progress' | 'everything', confirm: string) => ipcRenderer.invoke('data:reset', scope, confirm) as Promise<string | null>,
  },
  setFullScreen: (on: boolean) => ipcRenderer.invoke('win:fullscreen', on) as Promise<void>,
  songs: {
    write: (id: string, name: 'review.json' | 'song.json' | 'parts.json' | 'meta.json' | 'import.json', content: string) =>
      ipcRenderer.invoke('songs:write', id, name, content) as Promise<string>,
    list: () => ipcRenderer.invoke('songs:list'),
    pick: () => ipcRenderer.invoke('songs:pick') as Promise<string | null>,
    import: (file: string) => ipcRenderer.invoke('songs:import', file),
    remove: (id: string) => ipcRenderer.invoke('songs:delete', id) as Promise<void>,
    onImportProgress: (cb: (p: { id: string; line: string }) => void) => {
      const h = (_e: unknown, p: { id: string; line: string }) => cb(p)
      ipcRenderer.on('songs:import-progress', h)
      return () => ipcRenderer.removeListener('songs:import-progress', h)
    },
  },
})
