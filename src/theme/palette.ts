/**
 * Theme colours for canvas drawing. The CSS custom properties in index.css are the source of
 * truth; this reads them whenever the theme changes, so the renderers (which draw every frame
 * and can't use CSS) always match the rest of the app. Read P.* at draw time, never cache it.
 */
export type Palette = {
  dark: boolean
  highway: string
  chrome: string
  device: string
  deviceFace: string
  keyBed: string
  primary: string
  foreground: string
  muted: string
  handR: string
  handL: string
  wrong: string
  folded: string
  missed: string
  hitLine: string
  ledOn: string
  pillFg: string
  pillMutedFg: string
  labels: { perfect: string; great: string; good: string; miss: string; wrong: string }
  /** rgb() with alpha of the overlay ink (light on dark themes, dark on the light one). */
  ink: (a: number) => string
  /** rgb() with alpha of the shadow colour. */
  shade: (a: number) => string
}

const FALLBACK: Record<string, string> = {}

function read(): Palette {
  const cs = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string) => cs?.getPropertyValue(name).trim() || FALLBACK[name] || fallback
  const ink = v('--ink', '255 255 255')
  const shade = v('--shade', '0 0 0')
  return {
    dark: (cs?.getPropertyValue('color-scheme').trim() || 'dark') !== 'light',
    highway: v('--highway', '#0b0d18'),
    chrome: v('--chrome', '#0d0f1c'),
    device: v('--device', '#111320'),
    deviceFace: v('--device-face', '#1a1d2d'),
    keyBed: v('--key-bed', '#07080f'),
    primary: v('--primary', '#f2b544'),
    foreground: v('--foreground', '#eceef7'),
    muted: v('--muted-foreground', '#a1a7c4'),
    handR: v('--hand-right', '#56b4e9'),
    handL: v('--hand-left', '#e69f00'),
    wrong: v('--note-wrong', '#c8424c'),
    folded: v('--note-folded', '#8f86b3'),
    missed: v('--note-missed', '#5b6070'),
    hitLine: v('--hit-line', '#f2b544'),
    ledOn: v('--led-on', '#6fdc8c'),
    pillFg: v('--pill-fg', '#f6d08a'),
    pillMutedFg: v('--pill-muted-fg', '#cfc8ee'),
    labels: {
      perfect: v('--hit-line', '#f2b544'),
      great: v('--label-great', '#9fd8f5'),
      good: v('--label-good', '#c9c9d6'),
      miss: v('--label-miss', '#8b8fa3'),
      wrong: v('--label-wrong', '#ff6b75'),
    },
    ink: (a) => `rgb(${ink} / ${a})`,
    shade: (a) => `rgb(${shade} / ${a})`,
  }
}

/** The live palette. Mutated in place by refreshPalette(), so importers always see the current theme. */
export const P: Palette = read()

/** Hand colours by hand, kept in step with the palette (session effects and renderers use it). */
export const HAND = { R: P.handR, L: P.handL }

const listeners = new Set<() => void>()
export function onPaletteChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function refreshPalette() {
  Object.assign(P, read())
  HAND.R = P.handR
  HAND.L = P.handL
  for (const cb of listeners) cb()
}

/** "#rrggbb" + alpha → rgba(), for theme colours given as hex. */
export function withAlpha(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full.slice(0, 6), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}
