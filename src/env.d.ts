/// <reference types="vite/client" />
export {}
declare global {
  interface Window {
    keyfall?: {
      platform: string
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
      setFullScreen: (on: boolean) => Promise<void>
      songs: {
        write: (id: string, name: 'review.json' | 'song.json', content: string) => Promise<string>
      }
    }
  }
}
