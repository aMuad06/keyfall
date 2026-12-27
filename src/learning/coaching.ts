import type { Hand, Note, Song } from '@/songs/types'
import { measureLabel } from '@/game/chart'
import { noteName } from '@/game/keyboard-layout'
import { beatToSeconds, bpmAt } from '@/songs/tempo'
import { settingLabel } from '@/songs/zones'
import { notesIn, type Device, type LearningPlan, type Part } from './parts'

export type CoachingCard = { title: string; lines: { label: string; text: string }[] }

const DUR_NAMES: [number, string][] = [
  [4, 'whole notes'],
  [3, 'dotted halves'],
  [2, 'half notes'],
  [1.5, 'dotted quarters'],
  [1, 'quarter notes'],
  [0.75, 'dotted eighths'],
  [0.5, 'eighth notes'],
  [0.25, 'sixteenths'],
]
const durName = (d: number) => DUR_NAMES.find(([v]) => Math.abs(v - d) < 0.02)?.[1] ?? `${+d.toFixed(2)}-beat notes`

const INTERVALS = ['unison', 'minor 2nd', 'major 2nd', 'minor 3rd', 'major 3rd', 'perfect 4th', 'tritone', 'perfect 5th', 'minor 6th', 'major 6th', 'minor 7th', 'major 7th', 'octave']
const interval = (st: number) => (st <= 12 ? INTERVALS[st] : st % 12 === 0 ? `${st / 12} octaves` : `${st} semitones`)

function onsets(ns: Note[]) {
  const m = new Map<number, Note[]>()
  for (const n of ns) (m.get(n.startBeat) ?? m.set(n.startBeat, []).get(n.startBeat)!).push(n)
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([beat, notes]) => ({ beat, notes: notes.sort((a, b) => a.midi - b.midi) }))
}

function where(song: Song, n: Note) {
  const m = song.measures[n.measure - 1]
  return `m. ${measureLabel(song, n.measure)}, beat ${+(n.startBeat - m.startBeat + 1).toFixed(2)}`
}

function handLine(song: Song, ns: Note[]): string {
  if (!ns.length) return 'Nothing to play in this part.'
  const groups = onsets(ns)
  const chords = groups.filter((g) => g.notes.length > 1).length
  const singles = groups.length - chords
  const durs = new Map<string, number>()
  for (const n of ns) durs.set(durName(n.durationBeats), (durs.get(durName(n.durationBeats)) ?? 0) + 1)
  const common = [...durs.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const lo = Math.min(...ns.map((n) => n.midi))
  const hi = Math.max(...ns.map((n) => n.midi))
  const longest = ns.reduce((a, b) => (b.durationBeats > a.durationBeats ? b : a))
  const shape =
    chords === 0 ? 'single notes' : singles === 0 ? `${chords} chord${chords > 1 ? 's' : ''}` : `${singles} single note${singles > 1 ? 's' : ''} and ${chords} chord${chords > 1 ? 's' : ''}`
  const held = longest.durationBeats >= 2 ? `; longest note ${noteName(longest.midi)} held ${+longest.durationBeats.toFixed(2)} beats (${where(song, longest)})` : ''
  return `${ns.length} notes: ${shape}, mostly ${common}, from ${noteName(lo)} to ${noteName(hi)}${held}.`
}

function largestLeap(song: Song, ns: Note[], hand: Hand): string | null {
  const g = onsets(ns)
  let best: { st: number; from: Note; to: Note } | null = null
  for (let i = 1; i < g.length; i++) {
    // The outer voice of each hand: top of the right hand, bottom of the left.
    const a = hand === 'R' ? g[i - 1].notes.at(-1)! : g[i - 1].notes[0]
    const b = hand === 'R' ? g[i].notes.at(-1)! : g[i].notes[0]
    const st = Math.abs(b.midi - a.midi)
    if (!best || st > best.st) best = { st, from: a, to: b }
  }
  if (!best || best.st < 5) return null
  const name = interval(best.st)
  return `${hand === 'R' ? 'Right' : 'Left'} hand ${noteName(best.from.midi)} → ${noteName(best.to.midi)}, ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name} (${best.st} keys), at ${where(song, best.to)}.`
}

function densestBeat(song: Song, ns: Note[]): string | null {
  const counts = new Map<string, { n: number; note: Note }>()
  for (const n of ns) {
    const m = song.measures[n.measure - 1]
    const k = `${n.measure}:${Math.floor(n.startBeat - m.startBeat)}`
    const c = counts.get(k) ?? { n: 0, note: n }
    c.n++
    counts.set(k, c)
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0]
  if (!best || best.n < 3) return null
  const m = song.measures[best.note.measure - 1]
  return `m. ${measureLabel(song, best.note.measure)}, beat ${Math.floor(best.note.startBeat - m.startBeat) + 1}: ${best.n} notes start within that beat.`
}

function repeats(song: Song, plan: LearningPlan, part: Part): string | null {
  const out: string[] = []
  if (part.repeatOf) {
    const src = plan.parts.find((p) => p.id === part.repeatOf)
    if (src) out.push(`This part nearly repeats ${src.name.split(' · ')[0]} (${src.name.split(' · ')[1]}); it's treated as review once that part is learned.`)
  }
  // Measures inside the part that repeat an earlier measure exactly.
  const sig = (m: number) =>
    song.notes
      .filter((n) => n.measure === m)
      .map((n) => `${(n.startBeat - song.measures[m - 1].startBeat).toFixed(3)}:${n.midi}:${n.hand}`)
      .sort()
      .join('|')
  for (let m = part.startMeasure; m <= part.endMeasure; m++) {
    const s = sig(m)
    if (!s) continue
    for (let e = 1; e < m; e++)
      if (sig(e) === s) {
        out.push(`m. ${measureLabel(song, m)} is the same as m. ${measureLabel(song, e)}.`)
        break
      }
  }
  return out.length ? out.join(' ') : null
}

/**
 * The coaching card: facts read from the score only (measures, what each hand plays, range and
 * octave settings, leaps, the busiest beat, repeats, printed fingering). No invented fingering
 * or interpretation.
 */
export function coachingCard(song: Song, plan: LearningPlan, part: Part, d: Device): CoachingCard {
  const ns = notesIn(song, part.fromBeat, part.toBeat)
  const R = ns.filter((n) => n.hand === 'R')
  const L = ns.filter((n) => n.hand === 'L')
  const secs = beatToSeconds(song, part.toBeat) - beatToSeconds(song, part.fromBeat)
  const meas = part.startMeasure === part.endMeasure ? `m. ${measureLabel(song, part.startMeasure)}` : `mm. ${measureLabel(song, part.startMeasure)}–${measureLabel(song, part.endMeasure)}`
  const sub = part.fromBeat > song.measures[part.startMeasure - 1].startBeat + 1e-6 || part.toBeat < song.measures[part.endMeasure - 1].startBeat + song.measures[part.endMeasure - 1].durationBeats - 1e-6
  const lines: CoachingCard['lines'] = []
  lines.push({
    label: 'Measures',
    text: `${meas}${sub ? ' (part of the measure: the run was split to fit the keyboard)' : ''}. ${+(part.toBeat - part.fromBeat).toFixed(2)} beats, about ${Math.round(secs)} s at ${bpmAt(song, part.fromBeat)} BPM.`,
  })
  lines.push({ label: 'Right hand', text: handLine(song, R) })
  lines.push({ label: 'Left hand', text: handLine(song, L) })
  const os = part.octaveSetting
  const rangeText =
    os.L === os.R && os.R === os.both
      ? `${settingLabel(os.both)} for everything (lowest key ${noteName(d.base + 12 * os.both)}).`
      : `Right hand alone: ${settingLabel(os.R).toLowerCase()}. Left hand alone: ${settingLabel(os.L).toLowerCase()}. Together: ${settingLabel(os.both).toLowerCase()} (lowest key ${noteName(d.base + 12 * os.both)}).`
  lines.push({
    label: 'Range',
    text: `${rangeText}${part.bothOutside ? ` With both hands, ${part.bothOutside} note${part.bothOutside > 1 ? 's' : ''} won't fit on 49 keys: shown at the edge and not scored.` : ''}`,
  })
  const leaps = [largestLeap(song, R, 'R'), largestLeap(song, L, 'L')].filter(Boolean) as string[]
  if (leaps.length) lines.push({ label: 'Largest leaps', text: leaps.join(' ') })
  const dense = densestBeat(song, ns)
  if (dense) lines.push({ label: 'Busiest beat', text: dense })
  const rep = repeats(song, plan, part)
  if (rep) lines.push({ label: 'Repeats', text: rep })
  const fingered = ns.filter((n) => n.finger).length
  lines.push({
    label: 'Fingering',
    text: fingered ? `Printed for ${fingered} of ${ns.length} notes; shown as numbers on the tiles.` : 'None printed in the score for this part, so none is shown.',
  })
  const pedal = song.pedal.filter((p) => p.endBeat > part.fromBeat && p.startBeat < part.toBeat).length
  if (pedal) lines.push({ label: 'Pedal', text: `${pedal} pedal marking${pedal > 1 ? 's' : ''} in this part (the amber lane on the right).` })
  return { title: part.name, lines }
}
