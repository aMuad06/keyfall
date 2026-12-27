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
