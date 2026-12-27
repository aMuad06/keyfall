import { applyCorrections, type AppliedOp, type Corrections, type FlagChoice } from './corrections'
import { parseMusicXml } from './musicxml'
import { parseMidi } from './midi'
import type { SongMeta } from './library'
import type { Song } from './types'

export type MeasureBox = { index: number; page: number; system: number; x0: number; x1: number; y0: number; y1: number }
export type Layout = { pages: { file: string; width: number; height: number }[]; measures: MeasureBox[] }
export type ReviewStatus = 'ok' | 'issue'
export type Review = {
  measures: Record<number, { status: ReviewStatus; note?: string }>
  /** Decisions from the Review queue, by flag id. */
  flags?: Record<string, FlagChoice>
  approvedAt?: string
}

/** Import settings that change how the source is read (MIDI: where to split the hands). */
export type ImportSettings = { splitAt?: number }

export type SongSource = {
  id: string
  base: string
  /** Title, composer and source kind (meta.json); null for a bundled song without one. */
  meta: SongMeta | null
  /** MusicXML text; empty for a MIDI import. */
  xml: string
  /** The MIDI file, for a MIDI import. */
  midi: ArrayBuffer | null
  importSettings: ImportSettings
  corrections: Corrections
  layout: Layout | null
  review: Review
  /** Learning Path parts saved from the Parts Editor (assets/songs/<id>/parts.json). */
  parts: unknown | null
}

/** Every song file is served by the main process at kfsong://<id>/<file> (see electron/songs.ts). */
export const songBase = (id: string) => `kfsong://${id}`

async function fetchOptional<T>(path: string): Promise<T | null> {
  const r = await fetch(path, { cache: 'no-store' }).catch(() => null)
  if (!r) return null
  if (!r.ok) return null
  const text = await r.text()
  try {
    return JSON.parse(text) as T
  } catch {
    return null // the dev server answers missing files with index.html
  }
}

export async function loadSongSource(id: string): Promise<SongSource> {
  const base = songBase(id)
  const meta = await fetchOptional<SongMeta>(`${base}/meta.json`)
  let xml = ''
  let midi: ArrayBuffer | null = null
  if (meta?.kind === 'midi') {
    const r = await fetch(`${base}/source.mid`, { cache: 'no-store' })
    if (!r.ok) throw new Error(`${id}: source.mid not found`)
    midi = await r.arrayBuffer()
  } else {
    const r = await fetch(`${base}/parsed.musicxml`, { cache: 'no-store' })
    if (!r.ok) throw new Error(`${id}: parsed.musicxml not found`)
    xml = await r.text()
  }
  return {
    id,
    base,
    meta,
    xml,
    midi,
    importSettings: (await fetchOptional<ImportSettings>(`${base}/import.json`)) ?? {},
    corrections: (await fetchOptional<Corrections>(`${base}/corrections.json`)) ?? { version: 1, ops: [] },
    layout: await fetchOptional<Layout>(`${base}/layout.json`),
    review: (await fetchOptional<Review>(`${base}/review.json`)) ?? { measures: {} },
    parts: await fetchOptional<unknown>(`${base}/parts.json`),
  }
}

/** Parse + corrections: the chart exactly as Keyfall will play it. */
export function buildSong(src: SongSource): { song: Song; results: AppliedOp[] } {
  const kind = src.meta?.kind ?? 'pdf'
  const parsed = src.midi
    ? parseMidi(src.midi, { id: src.id, sourceFile: 'source.mid', fallbackTitle: src.meta?.title, splitAt: src.importSettings.splitAt })
    : parseMusicXml(src.xml, {
        id: src.id,
        sourceFile: kind === 'pdf' ? 'source.pdf' : 'parsed.musicxml',
        sourceKind: kind,
        ignoreOctaveShifts: src.corrections.parse?.ignoreOctaveShifts,
      })
  // The title and composer typed in Score Check win over what the file says.
  if (src.meta?.title) parsed.title = src.meta.title
  if (src.meta?.composer) parsed.composer = src.meta.composer
  return applyCorrections(parsed, src.corrections, src.review.flags)
}

export { beatToSeconds, bpmAt } from './tempo'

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
