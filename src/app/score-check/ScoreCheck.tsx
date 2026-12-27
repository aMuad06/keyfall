import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Flag, Play, Square, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { audioContext, resumeAudio } from '@/audio/context'
import { applyXmlFixes, beatToSeconds, buildSong, loadSongSource, type Review, type ReviewStatus, type SongSource } from '@/songs/load'
import type { AppliedOp } from '@/songs/corrections'
import type { Song } from '@/songs/types'
import { navigate, piano } from '../runtime'
import { OsmdPane } from './OsmdPane'
import { PagePane } from './PagePane'
import { MeasureRoll } from './MeasureRoll'

type Loaded = { src: SongSource; song: Song; results: AppliedOp[]; displayXml: string }

/**
 * Dev-only review screen: the printed page (left) against the OMR engraving (right, top)
 * and the chart Keyfall will actually play (right, bottom), one measure at a time.
 */
export function ScoreCheck({ songId }: { songId: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState(1)
  const [review, setReview] = useState<Review>({ measures: {} })
  const [playing, setPlaying] = useState(false)
  const stopTimer = useRef<number | null>(null)

  useEffect(() => {
    loadSongSource(songId)
      .then((src) => {
        const built = buildSong(src)
        setData({ src, ...built, displayXml: applyXmlFixes(src.xml, src.corrections.parse) })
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
  const flagged = useMemo(() => {
    const s = new Set<number>()
    for (const r of data?.results ?? []) if (r.op.op === 'flag') s.add(r.op.measure)
    return s
  }, [data])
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
    async (fromMeasure: number, toMeasure: number) => {
      if (!song) return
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
      setPlaying(true)
      stopTimer.current = window.setTimeout(() => setPlaying(false), (beatToSeconds(song, end) - offset + 0.6) * 1000)
    },
    [song, stop],
  )

  // Keyboard: ←/→ measures, Space plays the measure, Enter marks it right, I flags an issue.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('textarea, input')) return
      if (e.key === 'ArrowRight') setSelected((s) => Math.min(count, s + 1))
      else if (e.key === 'ArrowLeft') setSelected((s) => Math.max(1, s - 1))
      else if (e.key === ' ') {
        e.preventDefault()
        if (playing) stop()
        else play(selected, selected)
      } else if (e.key === 'Enter') mark('ok')
      else if (e.key.toLowerCase() === 'i') {
        e.preventDefault()
        mark('issue')
        document.getElementById('issue-note')?.focus()
      } else if (e.key === 'Escape') navigate('connect')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [count, selected, playing, play, stop, mark])

  useEffect(() => stop, [stop])

  const approve = async () => {
    if (!song || !window.keyfall) return
    const approvedAt = new Date().toISOString()
    const chart = { ...song, verified: { approvedAt, measures: count } }
    await window.keyfall.songs.write(songId, 'song.json', JSON.stringify(chart, null, 1) + '\n')
    saveReview({ ...review, approvedAt })
    toast.success('Chart approved and saved as song.json')
  }

  if (error) return <p className="m-auto text-destructive">{error}</p>
  if (!data || !song || !measure) return <p className="m-auto text-muted-foreground">Loading score…</p>

  const status = review.measures[selected]?.status
  const allOk = reviewed === count
  const canApprove = allOk && failed.length === 0 && flagged.size === 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-4 border-b px-4 py-2.5">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => navigate('connect')}>
          <ArrowLeft /> Back
        </Button>
        <div className="min-w-0">
          <p className="truncate font-semibold">Score Check · {song.title}</p>
          <p className="text-[13px] text-muted-foreground tabular">
            {song.keySignature} · {song.timeSignature.join('/')} · ♩ = {song.tempoMap[0]?.bpm} · {count} parsed measures ·{' '}
            {song.notes.length} notes
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-muted-foreground tabular">
            {reviewed}/{count} reviewed
          </span>
          <Button size="sm" disabled={!canApprove} onClick={approve} title={canApprove ? '' : 'Review every measure and resolve flags first'}>
            <Check /> Looks right: approve chart
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-2">
        <PagePane
          base={data.src.base}
          layout={data.src.layout}
          selected={selected}
          onSelect={setSelected}
          review={review}
          flagged={flagged}
        />
        <div className="flex min-h-0 flex-col border-l">
          <div className="flex shrink-0 items-center justify-between px-4 pt-3 pb-1.5 text-[13px] text-muted-foreground">
            <span>OMR engraving (false 8va brackets removed; note fixes show below)</span>
          </div>
          <OsmdPane xml={data.displayXml} measure={selected} />

          {/* Measure panel */}
          <div className="flex max-h-[52%] shrink-0 flex-col gap-3 overflow-y-auto border-t p-4">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" aria-label="Previous measure" onClick={() => setSelected(Math.max(1, selected - 1))}>
                <ChevronLeft />
              </Button>
              <div className="min-w-0">
                <p className="text-lg font-semibold tabular">
                  Measure {selected}
                  <span className="ml-2 text-[15px] font-normal text-muted-foreground">
                    printed {measure.number}
                    {measure.segment ? ` (part ${measure.segment + 1})` : ''} · {measure.durationBeats} beats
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
            {song.warnings.length > 0 && selected === 1 && (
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
