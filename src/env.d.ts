export {}
declare global {
  interface Window {
    keyfall: {
      platform: string
      versions: { electron: string; chrome: string }
    }
  }
}
