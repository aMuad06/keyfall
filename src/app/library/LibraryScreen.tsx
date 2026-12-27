import { useEffect, useState } from 'react'
import { FileMusic, FileText, GraduationCap, LoaderCircle, Music, Play, Plus, ScanSearch, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { deleteSong, displayTitle, importSong, isPlayable, openScoreCheck, refreshLibrary, selectSong, useLibrary, type LibraryEntry, type SongKind } from '@/songs/library'
import { setActiveStep } from '@/store/learning'
import { navigate } from '../runtime'
import { Logo } from '@/components/Logo'

const KIND: Record<SongKind, { label: string; icon: typeof FileText }> = {
  pdf: { label: 'PDF', icon: FileText },
  musicxml: { label: 'MusicXML', icon: FileMusic },
  midi: { label: 'MIDI', icon: Music },
}

/** Every song: bundled ones, approved imports, and imports still waiting for their Score Check. */
export function LibraryScreen() {
  const { entries, currentId, importing } = useLibrary()
  useEffect(() => {
    void refreshLibrary()
  }, [])
  const ready = entries.filter(isPlayable)
  const review = entries.filter((e) => !isPlayable(e))

  const onImport = async () => {
    try {
      const meta = await importSong()
      if (!meta) return
      toast.success(`Imported ${meta.title}. Check it against the score before playing.`)
      openScoreCheck(meta.id)
      navigate('score-check')
    } catch (e) {
      toast.error(`Import failed: ${String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, { duration: 12000 })
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <section className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Library</h1>
          <p className="text-[14px] text-muted-foreground">
            Import a PDF score (read with Audiveris), MusicXML (.musicxml, .mxl) or a MIDI file. Every import opens in Score Check first.
          </p>
        </div>
        <Button onClick={onImport} disabled={!!importing}>
          {importing ? <LoaderCircle className="animate-spin" /> : <Plus />} Import a score
        </Button>
      </section>

      {importing && (
        <section className="rounded-xl border border-primary/30 bg-primary/5 p-4" role="status">
          <p className="font-medium">Importing {importing.file}…</p>
          {importing.lines.length > 0 && (
            <pre className="mt-2 max-h-32 overflow-hidden whitespace-pre-wrap text-[12px] leading-5 text-muted-foreground">{importing.lines.join('\n')}</pre>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted-foreground">Songs</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {ready.map((e) => (
            <SongCard key={e.id} entry={e} current={e.id === currentId} />
          ))}
        </div>
      </section>

      {review.length === 0 && ready.length <= 1 && !importing && (
        <section className="flex items-center gap-4 rounded-xl border border-dashed p-6 text-muted-foreground">
          <Logo size={36} className="opacity-80" />
          <p className="text-[15px]">
            No imported scores yet. Import a PDF, MusicXML or MIDI file to practise more than Mia &amp; Sebastian's Theme: Keyfall opens it in Score Check so you
            can confirm the notes first.
          </p>
        </section>
      )}

      {review.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted-foreground">Waiting for Score Check</h2>
          <p className="-mt-1 text-[13px] text-muted-foreground">Compare each import with the printed score and confirm it looks right; then it moves up to Songs.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {review.map((e) => (
              <SongCard key={e.id} entry={e} current={false} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function SongCard({ entry, current }: { entry: LibraryEntry; current: boolean }) {
  const [confirm, setConfirm] = useState(false)
  const kind = KIND[entry.meta?.kind ?? 'pdf']
  const Icon = kind.icon
  const playable = isPlayable(entry)
  const open = (route: 'learn' | 'play') => {
    selectSong(entry.id)
    if (route === 'play') setActiveStep(null)
    navigate(route)
  }
  const check = () => {
    openScoreCheck(entry.id)
    navigate('score-check')
  }
  return (
    <div className={`flex flex-col gap-3 rounded-xl border p-4 ${current ? 'border-primary/50 bg-ink/[0.04]' : 'border-ink/8 bg-ink/[0.02]'}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 rounded-md bg-ink/[0.06] p-2 text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{displayTitle(entry)}</p>
          <p className="truncate text-[13px] text-muted-foreground">
            {[entry.meta?.composer, entry.meta?.sourceName].filter(Boolean).join(' · ') || entry.id}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {current && <Badge>Current</Badge>}
            <Badge variant="secondary">{kind.label}</Badge>
            {entry.builtIn && !entry.approvedAt && <Badge variant="outline">Score Check pending</Badge>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {playable ? (
          <>
            <Button size="sm" onClick={() => open('learn')}>
              <GraduationCap /> Learning Path
            </Button>
            <Button size="sm" variant="secondary" onClick={() => open('play')}>
              <Play /> Free Practice
            </Button>
            <Button size="sm" variant="ghost" onClick={check}>
              <ScanSearch /> Score Check
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={check}>
            <ScanSearch /> Open Score Check
          </Button>
        )}
        {!entry.builtIn &&
          (confirm ? (
            <span className="ml-auto flex items-center gap-2 text-[13px]">
              Delete it, with its progress and recorded runs?
              <Button size="sm" variant="destructive" onClick={() => deleteSong(entry.id).then(() => toast.success(`Deleted ${displayTitle(entry)}`))}>
                Delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" aria-label={`Delete ${displayTitle(entry)}`} onClick={() => setConfirm(true)}>
              <Trash2 />
            </Button>
          ))}
      </div>
    </div>
  )
}
