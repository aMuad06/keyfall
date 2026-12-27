import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Flag, GraduationCap, Play, Square, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { audioContext, resumeAudio } from '@/audio/context'
import { applyXmlFixes, beatToSeconds, buildSong, loadSongSource, type Review, type ReviewStatus, type SongSource } from '@/songs/load'
import { midiHandSource, DEFAULT_SPLIT } from '@/songs/midi'
import { refreshLibrary, saveMeta, selectSong, useLibrary } from '@/songs/library'
import { invalidateLearning } from '@/store/learning'
import { noteName } from '@/game/keyboard-layout'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flagId, type AppliedOp, type FlagChoice, type FlagOp } from '@/songs/corrections'
import type { Song } from '@/songs/types'
import { navigate, piano } from '../runtime'
import { OsmdPane } from './OsmdPane'
import { PagePane } from './PagePane'
import { MeasureRoll } from './MeasureRoll'
import { ReviewQueue } from './ReviewQueue'
import { measureLabel } from '@/songs/measures'

type Loaded = { src: SongSource; song: Song; results: AppliedOp[]; displayXml: string }

/**
 * Review screen for every song: the printed page (left, when the import was a PDF) against the
 * engraving (MusicXML) and the chart Keyfall will actually play, one measure at a time. An
 * import reaches the library only after "Looks right" here. A song with flagged readings
 * opens on the Review queue, which walks just those measures; approval needs every flag
 * decided (marking each measure stays available but optional).
 */
export function ScoreCheck({ songId }: { songId: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState(1)
  const [review, setReview] = useState<Review>({ measures: {} })
  const [playing, setPlaying] = useState<false | 'reading' | 'alternative'>(false)
  const [queueIndex, setQueueIndex] = useState(0)
  const stopTimer = useRef<number | null>(null)

  useEffect(() => {
    loadSongSource(songId)
      .then((src) => {
        const built = buildSong(src)
        setData({ src, ...built, displayXml: src.xml ? applyXmlFixes(src.xml, src.corrections.parse) : '' })
        setReview(src.review)
      })
      .catch((e) => setError(String(e)))
  }, [songId])

  const song = data?.song
  const count = song?.measures.length ?? 0
  const measure = song?.measures[selected - 1]

  const opsFor = useCallback(
    (m: number) => data?.results.filter((r) => ('measure' in r.op && r.op.measure === m) || (r.op.op === 'clear' && m >= r.op.from && m <= r.op.to)) ?? [],
    [data],
  )
  const flags = useMemo(() => (data?.src.corrections.ops.filter((o) => o.op === 'flag') ?? []) as FlagOp[], [data])
  const flagged = useMemo(() => new Set(flags.map((f) => f.measure)), [flags])
  const choices = useMemo(() => review.flags ?? {}, [review])
  const undecided = flags.filter((f) => !choices[flagId(f)]).length
  const failed = data?.results.filter((r) => !r.ok) ?? []
  const reviewed = Object.values(review.measures).filter((m) => m.status === 'ok').length

  const saveReview = useCallback(
    (next: Review) => {
      setReview(next)
      window.keyfall?.songs.write(songId, 'review.json', JSON.stringify(next, null, 2) + '\n')
    },
    [songId],
  )

  const mark = useCallback(
    (status: ReviewStatus, note?: string) => {
      const prev = review.measures[selected]
      saveReview({
        ...review,
        measures: { ...review.measures, [selected]: { status, note: note ?? (status === 'issue' ? prev?.note : undefined) } },
      })
      if (status === 'ok' && selected < count) setSelected(selected + 1)
    },
    [review, selected, count, saveReview],
  )

  const stop = useCallback(() => {
    piano.stopAll()
    if (stopTimer.current) clearTimeout(stopTimer.current)
    setPlaying(false)
  }, [])

  const play = useCallback(
    async (fromMeasure: number, toMeasure: number, chart: Song | undefined = song, as: 'reading' | 'alternative' = 'reading') => {
      if (!chart) return
      const song = chart
      stop()
      await resumeAudio()
      const start = song.measures[fromMeasure - 1].startBeat
      const endM = song.measures[toMeasure - 1]
      const end = endM.startBeat + endM.durationBeats
      const t0 = audioContext().currentTime + 0.15
      const offset = beatToSeconds(song, start)
      for (const n of song.notes) {
        if (n.startBeat < start - 1e-6 || n.startBeat >= end - 1e-6) continue
        const when = t0 + beatToSeconds(song, n.startBeat) - offset
        const dur = beatToSeconds(song, n.startBeat + n.durationBeats) - beatToSeconds(song, n.startBeat)
        piano.playAt(n.midi, n.velocityHint ?? 72, when, Math.max(0.05, dur))
      }
      setPlaying(as)
      stopTimer.current = window.setTimeout(() => setPlaying(false), (beatToSeconds(song, end) - offset + 0.6) * 1000)
    },
    [song, stop],
  )

  useEffect(() => stop, [stop])

  /** Record a Review-queue decision and rebuild the chart with it (an approved chart must be re-approved). */
  const decide = useCallback(
    (flag: FlagOp, choice: FlagChoice) => {
      if (!data) return
      const id = flagId(flag)
      const changed = choices[id] !== choice
      const next: Review = { ...review, flags: { ...choices, [id]: choice }, ...(changed ? { approvedAt: undefined } : {}) }
      saveReview(next)
      const src = { ...data.src, review: next }
      setData({ ...data, src, ...buildSong(src) })
      invalidateLearning(songId)
      if (changed && review.approvedAt) refreshLibrary()
      const nextOpen = flags.findIndex((f, i) => i > queueIndex && !next.flags![flagId(f)])
      if (nextOpen >= 0) setQueueIndex(nextOpen)
    },
    [data, review, choices, saveReview, songId, flags, queueIndex],
  )

  const playFlag = useCallback(
    (flag: FlagOp, which: 'reading' | 'alternative') => {
      if (!data) return
      const choice: FlagChoice = which === 'alternative' ? 'alternative' : 'approved'
      const chart = buildSong({ ...data.src, review: { ...review, flags: { ...choices, [flagId(flag)]: choice } } }).song
      play(flag.measure, flag.measure, chart, which)
    },
    [data, review, choices, play],
  )

  // The queue follows the selected flag's measure in the page and engraving panes.
  const queueFlag = flags[queueIndex]
  useEffect(() => {
    if (queueFlag) setSelected(queueFlag.measure)
  }, [queueFlag])

  // Keyboard: ←/→ measures, Space plays the measure (or the flag's reading), Enter marks it right,
  // I flags an issue; in the Review queue A approves, U uses the alternative, O plays it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('textarea, input')) return
      const k = e.key.toLowerCase()
      if (queueFlag && (k === 'a' || k === 'u' || k === 'o')) {
        if (k === 'a') decide(queueFlag, 'approved')
        else if (k === 'u' && queueFlag.alternative) decide(queueFlag, 'alternative')
        else if (k === 'o' && queueFlag.alternative) playFlag(queueFlag, 'alternative')
        return
      }
      if (e.key === 'ArrowRight') setSelected((s) => Math.min(count, s + 1))
      else if (e.key === 'ArrowLeft') setSelected((s) => Math.max(1, s - 1))
      else if (e.key === ' ') {
        e.preventDefault()
        if (playing) stop()
        else if (queueFlag && queueFlag.measure === selected) playFlag(queueFlag, 'reading')
        else play(selected, selected)
      } else if (e.key === 'Enter') mark('ok')
      else if (e.key.toLowerCase() === 'i') {
        e.preventDefault()
        mark('issue')
        document.getElementById('issue-note')?.focus()
      } else if (e.key === 'Escape') navigate('library')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [count, selected, playing, play, stop, mark, queueFlag, decide, playFlag])

  const entry = useLibrary((s) => s.entries.find((e) => e.id === songId))
  const builtIn = entry?.builtIn ?? true

  const approve = async () => {
    if (!song || !window.keyfall) return
    const approvedAt = new Date().toISOString()
    const chart = { ...song, verified: { approvedAt, measures: count } }
    await window.keyfall.songs.write(songId, 'song.json', JSON.stringify(chart, null, 1) + '\n')
    saveReview({ ...review, approvedAt })
    await refreshLibrary()
    invalidateLearning(songId)
    toast.success(builtIn ? 'Chart approved and saved as song.json' : `${song.title} is in your library`)
  }

  /** Rebuild the chart after an import setting changes (MIDI hand split). */
  const setSplit = async (splitAt: number) => {
    if (!data) return
    const importSettings = { ...data.src.importSettings, splitAt }
    await window.keyfall?.songs.write(songId, 'import.json', JSON.stringify(importSettings, null, 2) + '\n')
    const src = { ...data.src, importSettings }
    setData({ ...data, src, ...buildSong(src) })
    invalidateLearning(songId)
  }

  const saveTitle = async (title: string, composer: string) => {
    const meta = data?.src.meta
    if (!meta || (title === meta.title && composer === meta.composer) || !title.trim()) return
    const next = { ...meta, title: title.trim(), composer: composer.trim() }
    await saveMeta(next)
    const src = { ...data.src, meta: next }
    setData({ ...data, src, ...buildSong(src) })
    invalidateLearning(songId)
  }

  if (error) return <p className="m-auto text-destructive">{error}</p>
  if (!data || !song || !measure) return <p className="m-auto text-muted-foreground">Loading score…</p>

  const status = review.measures[selected]?.status
  // Approval: every correction applied and every flag decided in the Review queue.
  const canApprove = failed.length === 0 && undecided === 0
  const hands = data.src.midi ? midiHandSource(data.src.midi) : null
  const hasPages = !!data.src.layout

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-4 border-b px-4 py-2.5">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => navigate('library')}>
          <ArrowLeft /> Library
        </Button>
        <div className="min-w-0">
          {data.src.meta && !builtIn ? (
            <TitleFields key={data.src.meta.title + data.src.meta.composer} title={data.src.meta.title} composer={data.src.meta.composer} onSave={saveTitle} />
          ) : (
            <p className="truncate font-semibold">Score Check · {song.title}</p>
          )}
          <p className="text-[13px] text-muted-foreground tabular">
            {song.keySignature} · {song.timeSignature.join('/')} · ♩ = {song.tempoMap[0]?.bpm} · {count} parsed measures ·{' '}
            {song.notes.length} notes
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {hands?.kind === 'split' && (
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Right hand from
              <Select value={String(data.src.importSettings.splitAt ?? DEFAULT_SPLIT)} onValueChange={(v) => setSplit(Number(v))}>
                <SelectTrigger size="sm" className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 25 }, (_, i) => 48 + i).map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {noteName(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          )}
          <span className="text-sm text-muted-foreground tabular">
            {reviewed}/{count} reviewed
          </span>
          {review.approvedAt ? (
            <Button size="sm" onClick={() => (selectSong(songId), navigate('learn'))}>
              <GraduationCap /> Learning Path
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!canApprove}
              onClick={approve}
              title={canApprove ? '' : failed.length ? 'A correction failed to apply' : 'Decide every flag in the Review queue first'}
            >
              <Check /> Looks right{builtIn ? ': approve chart' : ''}
            </Button>
          )}
        </div>
      </div>

      <div className={`grid min-h-0 flex-1 ${hasPages ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {hasPages && (
          <PagePane base={data.src.base} layout={data.src.layout} selected={selected} onSelect={setSelected} review={review} flagged={flagged} labelFor={(i) => measureLabel(song, i)} />
        )}
        <div className={`flex min-h-0 flex-col ${hasPages ? 'border-l' : 'mx-auto w-full max-w-5xl'}`}>
          {data.displayXml ? (
            <>
              <div className="flex shrink-0 items-center justify-between px-4 pt-3 pb-1.5 text-[13px] text-muted-foreground">
                <span>{data.src.meta?.kind === 'musicxml' ? 'The imported score' : 'OMR engraving (false 8va brackets removed; note fixes show below)'}</span>
              </div>
              <OsmdPane xml={data.displayXml} measure={selected} />
            </>
          ) : (
            <div className="shrink-0 px-4 pt-4 text-[14px] text-muted-foreground">
              <p>
                A MIDI file has no engraving: check the notes below against your printed score, measure by measure, and play them to listen.
                {hands?.kind === 'tracks' && ` Right hand from “${hands.right}”, left hand from “${hands.left}”.`}
                {hands?.kind === 'split' && ' One track: choose where the right hand starts (top right).'}
              </p>
            </div>
          )}

          {/* Measure panel */}
          <div className={`flex shrink-0 flex-col gap-3 overflow-y-auto border-t p-4 ${data.displayXml ? 'max-h-[52%]' : 'mt-3'}`}>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" aria-label="Previous measure" onClick={() => setSelected(Math.max(1, selected - 1))}>
                <ChevronLeft />
              </Button>
              <div className="min-w-0">
                <p className="text-lg font-semibold tabular">
                  Measure {measureLabel(song, selected)}
                  <span className="ml-2 text-[15px] font-normal text-muted-foreground">
                    {measureLabel(song, selected).includes('·') ? `cadenza segment ${measure.segment + 1} of printed m. ${measure.number} · ` : ''}
                    {+measure.durationBeats.toFixed(3)} beats
                  </span>
                </p>
              </div>
              <Button variant="ghost" size="icon" aria-label="Next measure" onClick={() => setSelected(Math.min(count, selected + 1))}>
                <ChevronRight />
              </Button>
              <div className="ml-auto flex gap-2">
                {playing ? (
                  <Button variant="outline" size="sm" onClick={stop}>
                    <Square /> Stop
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => play(selected, selected)}>
                      <Play /> Measure
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => play(selected, count)}>
                      <Play /> From here
                    </Button>
                  </>
                )}
              </div>
            </div>

            {flags.length > 0 && (
              <ReviewQueue
                flags={flags}
                choices={choices}
                index={queueIndex}
                onIndex={setQueueIndex}
                labelFor={(i) => measureLabel(song, i)}
                playing={playing}
                onPlay={playFlag}
                onStop={stop}
                onDecide={decide}
                approved={!!review.approvedAt}
                canApprove={canApprove}
                onApprove={approve}
              />
            )}

            <MeasureRoll song={song} measure={measure} />

            {opsFor(selected).length > 0 && (
              <ul className="flex flex-col gap-1.5 text-[14px]">
                {opsFor(selected).map((r, i) => (
                  <li key={i} className="flex gap-2">
                    {r.op.op === 'flag' ? (
                      <Flag className="mt-0.5 size-4 shrink-0 text-secondary-foreground" />
                    ) : r.ok ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                    )}
                    <span className={r.op.op === 'flag' ? 'text-secondary-foreground' : 'text-muted-foreground'}>
                      {describeOp(r)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant={status === 'ok' ? 'default' : 'outline'} onClick={() => mark('ok')}>
                <Check /> Matches the score <kbd className="ml-1 text-[12px] opacity-70">Enter</kbd>
              </Button>
              <Button
                size="sm"
                variant={status === 'issue' ? 'destructive' : 'outline'}
                onClick={() => {
                  mark('issue')
                  setTimeout(() => document.getElementById('issue-note')?.focus())
                }}
              >
                <TriangleAlert /> Something's wrong <kbd className="ml-1 text-[12px] opacity-70">I</kbd>
              </Button>
              <span className="text-[13px] text-muted-foreground">Space plays · ←/→ moves</span>
            </div>
            {status === 'issue' && (
              <textarea
                id="issue-note"
                className="min-h-16 rounded-md border bg-background p-2 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                placeholder="What's different from the printed score? e.g. ‘bass chord should be C♯ not C’"
                defaultValue={review.measures[selected]?.note ?? ''}
                key={selected}
                onBlur={(e) => mark('issue', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur()
                }}
              />
            )}
            {song.warnings.length > 0 && (selected === 1 || !builtIn) && (
              <p className="text-[13px] text-muted-foreground">Parser notes: {song.warnings.join(' ')}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function describeOp({ op, ok, message }: AppliedOp): string {
  const why = 'reason' in op && op.reason ? `: ${op.reason}` : ''
  switch (op.op) {
    case 'flag':
      return op.note
    case 'remove':
      return `Removed note ${op.midi} at beat ${op.beat}${why}${ok ? '' : ` (failed: ${message})`}`
    case 'add':
      return `Added note ${op.midi} at beat ${op.beat}${why}`
    case 'change':
      return `Changed note ${op.midi} at beat ${op.beat}${why}${ok ? '' : ` (failed: ${message})`}`
    case 'tempo':
      return `Tempo ♩ = ${op.bpm}${why}`
    case 'clear':
      return `Cleared measures ${op.from}–${op.to}${why}${message ? ` (${message})` : ''}`
    case 'length':
      return `Length set to ${op.beats} beats${why}`
    case 'run':
      return `Wrote ${op.hand === 'R' ? 'right' : 'left'}-hand notes from beat ${op.beat}: ${op.notes.join(' ')}${why}${ok ? '' : ` (failed: ${message})`}`
    case 'shift':
      return `Shifted ${op.semitones > 0 ? '+' : ''}${op.semitones} semitones${why}${message ? ` (${message})` : ''}`
  }
}

function TitleFields({ title, composer, onSave }: { title: string; composer: string; onSave: (title: string, composer: string) => void }) {
  const [t, setT] = useState(title)
  const [c, setC] = useState(composer)
  const save = () => onSave(t, c)
  const cls = 'rounded-md border border-transparent bg-transparent px-1 -mx-1 outline-none hover:border-ink/10 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40'
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-semibold text-muted-foreground">Score Check ·</span>
      <input aria-label="Title" className={`${cls} min-w-0 font-semibold`} value={t} onChange={(e) => setT(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} size={Math.max(8, t.length)} />
      <input aria-label="Composer" placeholder="Composer" className={`${cls} min-w-0 text-[14px] text-muted-foreground`} value={c} onChange={(e) => setC(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} size={Math.max(9, c.length)} />
    </div>
  )
}
