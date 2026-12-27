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
      songs: {
        write: (id: string, name: 'review.json' | 'song.json', content: string) => Promise<string>
      }
    }
  }
}
