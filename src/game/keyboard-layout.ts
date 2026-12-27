/**
 * Piano key geometry shared by the keyboard mirror and the note highway,
 * so lanes and keys always line up exactly. Pure functions, no DOM.
 */

const BLACK_PCS = new Set([1, 3, 6, 8, 10])
/** Black key centre offset from the white-key boundary it sits on, in white-key widths. */
const BLACK_SHIFT: Record<number, number> = { 1: -0.1, 3: 0.1, 6: -0.12, 8: 0, 10: 0.12 }
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

export const BLACK_KEY_WIDTH = 0.58 // fraction of a white key
export const BLACK_KEY_HEIGHT = 0.62 // fraction of the keyboard height

export const isBlack = (midi: number) => BLACK_PCS.has(((midi % 12) + 12) % 12)

export function noteName(midi: number, withOctave = true): string {
  const pc = ((midi % 12) + 12) % 12
  return withOctave ? `${NAMES[pc]}${Math.floor(midi / 12) - 1}` : NAMES[pc]
}

export type KeyRect = { midi: number; x: number; w: number; black: boolean }

/**
 * Lay out `count` keys starting at `lowest` across `width` pixels.
 * The range should start and end on white keys (the GX49 runs C to C).
 */
export function layoutKeys(lowest: number, count: number, width: number): KeyRect[] {
  const midis = Array.from({ length: count }, (_, i) => lowest + i)
  const whiteCount = midis.filter((m) => !isBlack(m)).length
  const ww = width / whiteCount
  const keys: KeyRect[] = []
  let whiteIndex = 0
  for (const midi of midis) {
    if (isBlack(midi)) {
      const centre = (whiteIndex + BLACK_SHIFT[((midi % 12) + 12) % 12]) * ww
      const bw = ww * BLACK_KEY_WIDTH
      keys.push({ midi, x: centre - bw / 2, w: bw, black: true })
    } else {
      keys.push({ midi, x: whiteIndex * ww, w: ww, black: false })
      whiteIndex++
    }
  }
  return keys
}

/** Which key is under (x, y)? Black keys sit on top, so they are tested first. */
export function keyAt(keys: KeyRect[], x: number, y: number, height: number): KeyRect | null {
  if (y <= height * BLACK_KEY_HEIGHT) {
    const black = keys.find((k) => k.black && x >= k.x && x < k.x + k.w)
    if (black) return black
  }
  return keys.find((k) => !k.black && x >= k.x && x < k.x + k.w) ?? null
}

/**
 * The game stage: a GX49-style control strip on the left (wheels + octave LEDs), the keys,
 * and a slim pedal lane on the right. Highway lanes are the key rectangles themselves,
 * extended upward, so a tile's edges always equal its key's edges.
 */
export type Stage = {
  width: number
  height: number
  strikeY: number
  keyboardH: number
  strip: { x: number; w: number }
  keysX: number
  keysW: number
  pedal: { x: number; w: number }
  /** Absolute key rectangles (x includes keysX). */
  keys: KeyRect[]
  byMidi: Map<number, KeyRect>
}

export function stageLayout(width: number, height: number, lowest: number, count: number): Stage {
  const stripW = Math.round(Math.min(130, Math.max(60, width * 0.07)))
  const pedalW = Math.round(Math.min(26, Math.max(14, width * 0.016)))
  const keysX = stripW
  const keysW = width - stripW - pedalW
  const keyboardH = Math.round(Math.max(110, height * 0.24))
  const keys = layoutKeys(lowest, count, keysW).map((k) => ({ ...k, x: k.x + keysX }))
  return {
    width,
    height,
    strikeY: height - keyboardH,
    keyboardH,
    strip: { x: 0, w: stripW },
    keysX,
    keysW,
    pedal: { x: width - pedalW, w: pedalW },
    keys,
    byMidi: new Map(keys.map((k) => [k.midi, k])),
  }
}

/** The lane above a key: identical horizontal edges. */
export function laneRect(stage: Stage, midi: number): { x: number; w: number } | null {
  const k = stage.byMidi.get(midi)
  return k ? { x: k.x, w: k.w } : null
}

/**
 * The lane for a note whose range zone starts at `lowest`. Range zones move in whole octaves
 * and every window runs C to C, so the key geometry is identical: the note sits on physical
 * key (midi - lowest), even before the keyboard below has switched to that zone.
 */
export function laneAt(stage: Stage, midi: number, lowest: number): { x: number; w: number } | null {
  const k = stage.keys[midi - lowest]
  return k ? { x: k.x, w: k.w } : null
}

/**
 * Where a tile is drawn, from the clock (never accumulated per frame): its bottom edge
 * reaches the strike line at `start`, its top edge at `end`.
 */
export function tileRect(stage: Stage, midi: number, start: number, end: number, nowMs: number, pxPerMs: number, minH = 0, lowest?: number) {
  const lane = lowest === undefined ? laneRect(stage, midi) : laneAt(stage, midi, lowest)
  if (!lane) return null
  const bottom = stage.strikeY - (start - nowMs) * pxPerMs
  const h = Math.max(minH, (end - start) * pxPerMs)
  return { x: lane.x, w: lane.w, y: bottom - h, h, bottom }
}
