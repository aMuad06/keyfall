import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('keyfall', {
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  store: {
    get: (key: string) => ipcRenderer.invoke('store:get', key),
    set: (key: string, value: unknown) => ipcRenderer.invoke('store:set', key, value),
  },
  songs: {
    write: (id: string, name: 'review.json' | 'song.json', content: string) =>
      ipcRenderer.invoke('songs:write', id, name, content) as Promise<string>,
  },
})
