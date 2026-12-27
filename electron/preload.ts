import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('keyfall', {
  platform: process.platform,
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
  setFullScreen: (on: boolean) => ipcRenderer.invoke('win:fullscreen', on) as Promise<void>,
  songs: {
    write: (id: string, name: 'review.json' | 'song.json', content: string) =>
      ipcRenderer.invoke('songs:write', id, name, content) as Promise<string>,
  },
})
