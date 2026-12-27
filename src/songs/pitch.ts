/**
 * Scientific pitch names <-> MIDI. C4 = 60. Accepts the spellings a score uses
 * (E#4, Bb5, F##3, Abb2, and the ♯ ♭ 𝄪 𝄫 glyphs) so transcriptions can be written
 * exactly as printed.
 */
const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const ACC: Record<string, number> = { '#': 1, '♯': 1, b: -1, '♭': -1, x: 2, '𝄪': 2, '𝄫': -2, n: 0, '♮': 0 }

export function parsePitch(name: string): number | null {
  const m = /^([A-Ga-g])([#♯b♭x𝄪𝄫n♮]*)(-?\d)$/u.exec(name.trim())
  if (!m) return null
  let semis = 0
  for (const ch of m[2]) semis += ACC[ch] ?? NaN
  if (Number.isNaN(semis)) return null
  return 12 * (Number(m[3]) + 1) + STEP[m[1].toUpperCase()] + semis
}

const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const pitchName = (midi: number) => `${SHARP_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`

/** "3/2", "16/7", "0.5" or a number -> number. Lets tuplets be written exactly. */
export function parseFraction(v: number | string): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?\s*$/.exec(v)
  if (!m) return null
  const n = Number(m[1])
  const d = m[2] === undefined ? 1 : Number(m[2])
  return d === 0 ? null : n / d
}
