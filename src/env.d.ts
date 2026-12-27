/// <reference types="vite/client" />
export {}
declare global {
  /** package.json version, injected at build time. */
  const __APP_VERSION__: string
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
      data: {
        problems: () => Promise<{ file: string; movedTo: string; reason: string }[]>
        info: () => Promise<{ folder: string; backups: string[]; keep: number }>
        backup: () => Promise<string | null>
        exportAll: () => Promise<string | null>
        importPick: () => Promise<null | { ok: true; file: string; exportedAt: string; appVersion: string; songs: number; attempts: number } | { ok: false; file: string; error: string }>
        importApply: (file: string, confirm: string) => Promise<string | null>
        reset: (scope: 'progress' | 'everything', confirm: string) => Promise<string | null>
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
