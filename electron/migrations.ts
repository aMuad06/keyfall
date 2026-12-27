/**
 * Versioned save-file formats. Every file Keyfall writes is an envelope
 * `{ schemaVersion, data }`. Files written before versioning (schema 0) were the bare data.
 * Pure functions, no I/O: unit-tested in tests/migrations.test.ts.
 */
export type FileKind = 'store' | 'attempts' | 'learning'

export const CURRENT_SCHEMA: Record<FileKind, number> = { store: 1, attempts: 1, learning: 1 }

export type Envelope<T = unknown> = { schemaVersion: number; data: T }

type Migration = (data: unknown) => unknown

/** MIGRATIONS[kind][n] turns schema n into schema n + 1. */
const MIGRATIONS: Record<FileKind, Migration[]> = {
  // 0 → 1: wrap in an envelope; content unchanged.
  store: [(d) => (d && typeof d === 'object' && !Array.isArray(d) ? d : {})],
  attempts: [(d) => (Array.isArray(d) ? d : [])],
  learning: [(d) => d ?? null],
}

export function isEnvelope(x: unknown): x is Envelope {
  return !!x && typeof x === 'object' && !Array.isArray(x) && typeof (x as Envelope).schemaVersion === 'number' && 'data' in (x as object)
}

export const schemaOf = (raw: unknown): number => (isEnvelope(raw) ? raw.schemaVersion : 0)

/**
 * Bring a parsed file up to the current schema. Throws for a file from a newer Keyfall
 * (never guess at a format we don't know; the caller keeps the file untouched).
 */
export function migrate(kind: FileKind, raw: unknown): { envelope: Envelope; migrated: boolean } {
  const target = CURRENT_SCHEMA[kind]
  let version = schemaOf(raw)
  if (version > target) throw new Error(`This ${kind} file was written by a newer Keyfall (schema ${version}; this version reads up to ${target}).`)
  let data = isEnvelope(raw) ? raw.data : raw
  const from = version
  while (version < target) {
    data = MIGRATIONS[kind][version](data)
    version++
  }
  return { envelope: { schemaVersion: target, data }, migrated: version !== from }
}

/** The single-file export: everything needed to restore progress on this or another Mac. */
export type ExportBundle = {
  format: 'keyfall-export'
  formatVersion: 1
  appVersion: string
  exportedAt: string
  store: Record<string, unknown>
  attempts: Record<string, unknown[]>
  learning: Record<string, unknown>
  /** Small per-song files (review/approval, parts, metadata), by song id then file name. */
  songFiles: Record<string, Record<string, string>>
}

export function validateBundle(x: unknown): string | null {
  if (!x || typeof x !== 'object') return 'Not a Keyfall export file.'
  const b = x as Partial<ExportBundle>
  if (b.format !== 'keyfall-export') return 'Not a Keyfall export file.'
  if (b.formatVersion !== 1) return `Export format ${String(b.formatVersion)} is not supported by this version.`
  if (!b.store || typeof b.store !== 'object') return 'The export has no settings section.'
  if (!b.attempts || typeof b.attempts !== 'object') return 'The export has no attempts section.'
  if (!b.learning || typeof b.learning !== 'object') return 'The export has no progress section.'
  for (const id of [...Object.keys(b.attempts), ...Object.keys(b.learning), ...Object.keys(b.songFiles ?? {})]) {
    if (!/^[a-z0-9-]+$/.test(id)) return `Bad song id in export: ${id}`
  }
  for (const files of Object.values(b.songFiles ?? {})) {
    for (const name of Object.keys(files)) if (!SONG_DATA_FILES.includes(name)) return `Unexpected song file in export: ${name}`
  }
  return null
}

/** Per-song files that hold the player's own data (not the score itself). */
export const SONG_DATA_FILES = ['review.json', 'parts.json', 'meta.json', 'import.json']
