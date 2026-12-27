import { contextBridge } from 'electron'

// Minimal, typed bridge. Persistence and file access are added in later milestones.
contextBridge.exposeInMainWorld('keyfall', {
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
})
