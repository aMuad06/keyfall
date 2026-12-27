/// <reference types="vite/client" />
export {}
declare global {
  interface Window {
    keyfall?: {
      platform: string
      testMode?: boolean
      versions: { electron: string; chrome: string }
      store: {
        get: (key: string) => Promise<unknown>
        set: (key: string, value: unknown) => Promise<void>
      }
      attempts: {
        list: (songId: string) => Promise<unknown[]>
        save: (songId: string, attempt: unknown) => Promise<number>
        exportMid: (name: string, bytes: Uint8Array) => Promise<string | null>
      }
      learning: {
        get: (songId: string) => Promise<unknown>
        set: (songId: string, data: unknown) => Promise<void>
      }
      setFullScreen: (on: boolean) => Promise<void>
      songs: {
        write: (id: string, name: 'review.json' | 'song.json' | 'parts.json' | 'meta.json' | 'import.json', content: string) => Promise<string>
        list: () => Promise<import('./songs/library').LibraryEntry[]>
        pick: () => Promise<string | null>
        import: (file: string) => Promise<import('./songs/library').SongMeta>
        remove: (id: string) => Promise<void>
        onImportProgress: (cb: (p: { id: string; line: string }) => void) => () => void
      }
    }
  }
}
