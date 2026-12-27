import { applyCorrections, type AppliedOp, type Corrections } from './corrections'
import { parseMusicXml } from './musicxml'
import type { Song } from './types'

export type MeasureBox = { index: number; page: number; system: number; x0: number; x1: number; y0: number; y1: number }
export type Layout = { pages: { file: string; width: number; height: number }[]; measures: MeasureBox[] }
export type ReviewStatus = 'ok' | 'issue'
export type Review = { measures: Record<number, { status: ReviewStatus; note?: string }>; approvedAt?: string }

export type SongSource = {
  id: string
  base: string
  xml: string
  corrections: Corrections
  layout: Layout | null
  review: Review
  /** Learning Path parts saved from the Parts Editor (assets/songs/<id>/parts.json). */
  parts: unknown | null
}

/** Songs bundled with the app. Imports (Milestone 8) will add to this. */
export const BUILT_IN_SONGS = ['mia-sebastian']

const url = (path: string) => new URL(path, document.baseURI).toString()
async function fetchOptional<T>(path: string): Promise<T | null> {
  const r = await fetch(url(path), { cache: 'no-store' })
  if (!r.ok) return null
  const text = await r.text()
  try {
    return JSON.parse(text) as T
  } catch {
    return null // the dev server answers missing files with index.html
  }
}

export async function loadSongSource(id: string): Promise<SongSource> {
  const base = `songs/${id}`
  const xmlRes = await fetch(url(`${base}/parsed.musicxml`), { cache: 'no-store' })
  if (!xmlRes.ok) throw new Error(`${id}: parsed.musicxml not found`)
  return {
    id,
    base,
    xml: await xmlRes.text(),
    corrections: (await fetchOptional<Corrections>(`${base}/corrections.json`)) ?? { version: 1, ops: [] },
    layout: await fetchOptional<Layout>(`${base}/layout.json`),
    review: (await fetchOptional<Review>(`${base}/review.json`)) ?? { measures: {} },
    parts: await fetchOptional<unknown>(`${base}/parts.json`),
  }
}

/** Parse + corrections: the chart exactly as Keyfall will play it. */
export function buildSong(src: SongSource): { song: Song; results: AppliedOp[] } {
  const parsed = parseMusicXml(src.xml, {
    id: src.id,
    sourceFile: 'source.pdf',
    sourceKind: 'pdf',
    ignoreOctaveShifts: src.corrections.parse?.ignoreOctaveShifts,
  })
  return applyCorrections(parsed, src.corrections)
}

/** Seconds per beat at a given beat, from the tempo map. */
export function bpmAt(song: Song, beat: number): number {
  let bpm = song.tempoMap[0]?.bpm ?? 120
  for (const t of song.tempoMap) if (t.beat <= beat + 1e-6) bpm = t.bpm
  return bpm
}

/** Beat -> seconds from the song start, integrating the tempo map. */
export function beatToSeconds(song: Song, beat: number): number {
  let secs = 0
  let at = 0
  const map = song.tempoMap.length ? song.tempoMap : [{ beat: 0, bpm: 120 }]
  for (let i = 0; i < map.length; i++) {
    const start = Math.max(map[i].beat, at)
    const end = i + 1 < map.length ? Math.min(map[i + 1].beat, beat) : beat
    if (end > start) secs += ((end - start) * 60) / map[i].bpm
    at = Math.max(at, end)
    if (at >= beat) break
  }
  return secs
}

/**
 * Apply parse-level fixes to the MusicXML text itself, so the OSMD engraving in Score Check
 * matches the chart (e.g. without a falsely recognised 8va bracket). Measures are counted
 * by position (1-based), like everywhere else.
 */
export function applyXmlFixes(xml: string, parse: SongSource['corrections']['parse']): string {
  const drop = parse?.ignoreOctaveShifts ?? []
  if (!drop.length) return xml
  let index = 0
  return xml.replace(/<measure\b[\s\S]*?<\/measure>/g, (block) => {
    index++
    const staves = drop.filter((d) => d.measure === index).map((d) => d.staff)
    if (!staves.length) return block
    return block.replace(/<direction\b[\s\S]*?<\/direction>/g, (dir) => {
      if (!/<octave-shift\b/.test(dir)) return dir
      const staff = Number(/<staff>(\d+)<\/staff>/.exec(dir)?.[1] ?? 1)
      return staves.includes(staff) ? '' : dir
    })
  })
}
