import { Midi } from '@tonejs/midi'
import { create } from 'zustand'
import { loadSetting, saveSetting } from '@/store/persist'

/** Mirrors electron/songs.ts. */
export type SongKind = 'pdf' | 'musicxml' | 'midi'
export type SongMeta = { id: string; title: string; composer: string; kind: SongKind; sourceName?: string; importedAt?: string }
export type LibraryEntry = { id: string; builtIn: boolean; meta: SongMeta | null; approvedAt: string | null }

/** The song Keyfall opens when nothing else was chosen. */
export const DEFAULT_SONG = 'mia-sebastian'

/**
 * A bundled song is playable as shipped; an import only once its Score Check is approved
 * ("Every import goes through the same Score Check screen before it appears in the library").
 */
export const isPlayable = (e: LibraryEntry) => e.builtIn || !!e.approvedAt

type LibraryState = {
  entries: LibraryEntry[]
  loaded: boolean
  /** The song the Learning Path, Free Practice and reports are about. */
  currentId: string
  /** The song open in Score Check. */
  checkId: string
  importing: { file: string; lines: string[] } | null
}

export const useLibrary = create<LibraryState>(() => ({ entries: [], loaded: false, currentId: DEFAULT_SONG, checkId: DEFAULT_SONG, importing: null }))

export async function loadLibrary() {
  const [entries, currentId] = await Promise.all([window.keyfall?.songs.list() ?? Promise.resolve([]), loadSetting<string>('currentSong', DEFAULT_SONG)])
  const ok = entries.find((e) => e.id === currentId && isPlayable(e))
  useLibrary.setState({ entries, loaded: true, currentId: ok ? currentId : DEFAULT_SONG })
}

export async function refreshLibrary() {
  useLibrary.setState({ entries: (await window.keyfall?.songs.list()) ?? [] })
}

export function selectSong(id: string) {
  useLibrary.setState({ currentId: id })
  void saveSetting('currentSong', id)
}

export function openScoreCheck(id: string) {
  useLibrary.setState({ checkId: id })
}

/** Pick a file, import it (PDF runs OMR in the main process), and return its id. */
export async function importSong(file?: string): Promise<SongMeta | null> {
  const api = window.keyfall?.songs
  if (!api) return null
  const path = file ?? (await api.pick())
  if (!path) return null
  useLibrary.setState({ importing: { file: path.split('/').pop() ?? path, lines: [] } })
  const off = api.onImportProgress(({ line }) =>
    useLibrary.setState((s) => (s.importing ? { importing: { ...s.importing, lines: [...s.importing.lines, line].slice(-6) } } : {})),
  )
  try {
    let meta = await api.import(path)
    if (meta.kind === 'midi') {
      // A MIDI file may carry its own title; the main process doesn't parse MIDI, so read it here.
      const bytes = await fetch(`kfsong://${meta.id}/source.mid`, { cache: 'no-store' }).then((r) => r.arrayBuffer())
      const name = new Midi(bytes).header.name?.trim()
      if (name) {
        meta = { ...meta, title: name }
        await api.write(meta.id, 'meta.json', JSON.stringify(meta, null, 2) + '\n')
      }
    }
    await refreshLibrary()
    return meta
  } finally {
    off()
    useLibrary.setState({ importing: null })
  }
}

export async function deleteSong(id: string) {
  await window.keyfall?.songs.remove(id)
  if (useLibrary.getState().currentId === id) selectSong(DEFAULT_SONG)
  await refreshLibrary()
}

export async function saveMeta(meta: SongMeta) {
  await window.keyfall?.songs.write(meta.id, 'meta.json', JSON.stringify(meta, null, 2) + '\n')
  await refreshLibrary()
}

export const displayTitle = (e: LibraryEntry) => e.meta?.title ?? e.id.replace(/-/g, ' ')
