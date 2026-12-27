import { child, children, find, numOf, parseXml, textOf } from './xml'
import type { Hand, Measure, Note, Song } from './types'

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const MAJOR_KEYS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
const MINOR_KEYS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']
const DYNAMICS: Record<string, number> = { ppp: 20, pp: 33, p: 49, mp: 64, mf: 80, f: 96, ff: 112, fff: 124, sf: 100, sfz: 104, fp: 96 }
const BEAT_UNIT: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }
/** Grace notes have no written duration; each gets this many beats, taken from before the main note. */
const GRACE_BEATS = 0.125

type ParseOptions = {
  id: string
  sourceFile: string
  sourceKind?: Song['source']['kind']
  /** Octave-shift brackets to drop (OMR false positives), by 1-based measure and staff. */
  ignoreOctaveShifts?: { measure: number; staff: number }[]
}

/**
 * MusicXML (score-partwise) to Song. Keeps measures, voices, staves, ties (merged into one
 * held note), ottava (applied to pitch, so midi is what sounds), tempo, time and key
 * signatures, pedal, fingering, ornaments, grace notes and dynamics (as velocity hints).
 */
export function parseMusicXml(xml: string, opts: ParseOptions): Song {
  const root = parseXml(xml)
  const score = child(root, 'score-partwise')
  if (!score) {
    if (child(root, 'score-timewise')) throw new Error('score-timewise MusicXML is not supported; export partwise')
    throw new Error('Not a MusicXML score')
  }
  const warnings: string[] = []
  const parts = children(score, 'part')
  if (!parts.length) throw new Error('MusicXML has no parts')

  const ident = child(score, 'identification')
  const creators = children(ident, 'creator')
  const title = textOf(child(score, 'work'), 'work-title') || textOf(score, 'movement-title') || opts.id
  const composer = creators.find((c) => c.attrs.type === 'composer')?.text.trim() ?? ''
  const arranger = creators.find((c) => c.attrs.type === 'arranger')?.text.trim()

  // Measure grid from all parts: start = running sum of the longest part's measure.
  const measureCount = Math.max(...parts.map((p) => children(p, 'measure').length))
  const durations = Array.from({ length: measureCount }, () => 0)
  const timeSigs: ([number, number] | undefined)[] = Array.from({ length: measureCount }, () => undefined)
  const labels: (string | undefined)[] = Array.from({ length: measureCount }, () => undefined)

  const notes: Note[] = []
  const pedal: Song['pedal'] = []
  const tempoMap: Song['tempoMap'] = []
  let firstKey: string | undefined
  let idCounter = 0
  const staffOrder: string[] = [] // "part:staff" in first-seen order, for hand assignment

  // First pass per part to compute measure durations needs note parsing too, so we parse
  // each part once with measure-local times, then place them on the grid afterwards.
  type LocalNote = Note & { local: number; part: number; staffKey: string; tiedParts?: { m: number; t: number; len: number }[] }
  const local: LocalNote[] = []
  const localPedal: { m: number; t: number; type: string }[] = []
  const localTempo: { m: number; t: number; bpm: number }[] = []

  parts.forEach((part, pi) => {
    let divisions = 1
    let time: [number, number] = [4, 4]
    const ottava = new Map<number, number>() // staff -> semitones
    const dyn = new Map<number, number>() // staff -> velocity hint
    const openTies = new Map<string, LocalNote>() // staff:midi -> note being extended
    const pendingGrace = new Map<string, LocalNote[]>() // staff:voice -> grace notes

    children(part, 'measure').forEach((measure, mi) => {
      let cursor = 0
      let maxCursor = 0
      let lastOnset = 0
      labels[mi] ??= measure.attrs.number
      const beats = (d: number) => d / divisions

      for (const el of measure.children) {
        switch (el.name) {
          case 'attributes': {
            divisions = numOf(el, 'divisions') ?? divisions
            const t = child(el, 'time')
            if (t && numOf(t, 'beats') && numOf(t, 'beat-type')) {
              time = [numOf(t, 'beats')!, numOf(t, 'beat-type')!]
              timeSigs[mi] ??= time
            }
            const key = child(el, 'key')
            if (key && firstKey === undefined && numOf(key, 'fifths') !== undefined) {
              const f = Math.max(-7, Math.min(7, numOf(key, 'fifths')!))
              firstKey = textOf(key, 'mode') === 'minor' ? `${MINOR_KEYS[f + 7]} minor` : `${MAJOR_KEYS[f + 7]} major`
            }
            break
          }
          case 'backup':
            cursor -= numOf(el, 'duration') ?? 0
            break
          case 'forward':
            cursor += numOf(el, 'duration') ?? 0
            maxCursor = Math.max(maxCursor, cursor)
            break
          case 'direction': {
            const staff = numOf(el, 'staff') ?? 1
            const at = beats(cursor + (numOf(el, 'offset') ?? 0))
            for (const dt of children(el, 'direction-type')) {
              for (const d of dt.children) {
                if (d.name === 'octave-shift') {
                  if (opts.ignoreOctaveShifts?.some((x) => x.measure === mi + 1 && x.staff === staff)) continue
                  const size = Number(d.attrs.size ?? 8)
                  const octaves = size >= 15 ? 2 : 1
                  // "down": notes are written lower than they sound (8va); "up": 8vb.
                  if (d.attrs.type === 'down') ottava.set(staff, 12 * octaves)
                  else if (d.attrs.type === 'up') ottava.set(staff, -12 * octaves)
                  else if (d.attrs.type === 'stop') ottava.delete(staff)
                } else if (d.name === 'pedal') {
                  if (d.attrs.type) localPedal.push({ m: mi, t: at, type: d.attrs.type })
                } else if (d.name === 'dynamics') {
                  const v = d.children[0] && DYNAMICS[d.children[0].name]
                  if (v) dyn.set(staff, v)
                } else if (d.name === 'metronome') {
                  const unit = BEAT_UNIT[textOf(d, 'beat-unit') ?? 'quarter'] ?? 1
                  const pm = numOf(d, 'per-minute')
                  const dotted = !!child(d, 'beat-unit-dot')
                  if (pm) localTempo.push({ m: mi, t: at, bpm: pm * unit * (dotted ? 1.5 : 1) })
                }
              }
            }
            const sound = child(el, 'sound')
            if (sound?.attrs.tempo) localTempo.push({ m: mi, t: at, bpm: Number(sound.attrs.tempo) })
            break
          }
          case 'sound':
            if (el.attrs.tempo) localTempo.push({ m: mi, t: beats(cursor), bpm: Number(el.attrs.tempo) })
            break
          case 'barline':
            if (child(el, 'repeat') || child(el, 'ending'))
              warnings.push(`Measure ${mi + 1}: repeats/endings are not unfolded; the chart plays them once.`)
            break
          case 'note': {
            if (child(el, 'cue')) break
            const isChord = !!child(el, 'chord')
            const isGrace = !!child(el, 'grace')
            const dur = isGrace ? 0 : (numOf(el, 'duration') ?? 0)
            const onset = isChord ? lastOnset : cursor
            if (!isChord) {
              lastOnset = cursor
              cursor += dur
              maxCursor = Math.max(maxCursor, cursor)
            }
            const pitch = child(el, 'pitch')
            if (child(el, 'rest') || !pitch) break

            const staff = numOf(el, 'staff') ?? 1
            const voice = numOf(el, 'voice') ?? 1
            const staffKey = `${pi}:${staff}`
            if (!staffOrder.includes(staffKey)) staffOrder.push(staffKey)
            const step = textOf(pitch, 'step') ?? 'C'
            const midi =
              (numOf(pitch, 'octave')! + 1) * 12 + STEP_PC[step] + Math.round(numOf(pitch, 'alter') ?? 0) + (ottava.get(staff) ?? 0)
            const ties = children(el, 'tie').map((t) => t.attrs.type)
            const tieKey = `${staffKey}:${midi}`
            const start = beats(onset)
            const length = beats(dur)

            const open = openTies.get(tieKey)
            if (ties.includes('stop') && open) {
              // Continuation of a tied note: extend the held note instead of adding one.
              // Times are measure-local, so extension is resolved when placing on the grid.
              open.tiedParts = [...(open.tiedParts ?? []), { m: mi, t: start, len: length }]
              if (!ties.includes('start')) openTies.delete(tieKey)
              break
            }

            const n: LocalNote = {
              id: `n${++idCounter}`,
              midi,
              startBeat: start,
              durationBeats: isGrace ? GRACE_BEATS : length,
              hand: 'R',
              voice,
              measure: mi + 1,
              staff,
              local: mi,
              part: pi,
              staffKey,
            }
            const fingering = find(child(el, 'notations'), 'fingering')[0]?.text.trim()
            if (fingering && /^[1-5]$/.test(fingering)) n.finger = Number(fingering) as Note['finger']
            const orn = child(child(el, 'notations'), 'ornaments')
            if (orn) {
              if (child(orn, 'trill-mark')) n.ornament = 'trill'
              else if (child(orn, 'mordent') || child(orn, 'inverted-mordent')) n.ornament = 'mordent'
              else if (child(orn, 'turn') || child(orn, 'inverted-turn')) n.ornament = 'turn'
            }
            if (isGrace) n.ornament = 'grace'
            if (dyn.has(staff)) n.velocityHint = dyn.get(staff)

            const voiceKey = `${staffKey}:${voice}`
            if (isGrace) {
              pendingGrace.set(voiceKey, [...(pendingGrace.get(voiceKey) ?? []), n])
            } else {
              const graces = pendingGrace.get(voiceKey)
              if (graces?.length) {
                graces.forEach((g, k) => {
                  g.startBeat = start - (graces.length - k) * GRACE_BEATS
                  g.local = mi
                })
                local.push(...graces)
                pendingGrace.delete(voiceKey)
              }
              local.push(n)
              if (ties.includes('start')) openTies.set(tieKey, n)
            }
            break
          }
        }
      }
      durations[mi] = Math.max(durations[mi], beats(maxCursor))
    })
    for (const g of pendingGrace.values()) local.push(...g) // grace notes with no main note
  })

  // Lay measures end to end.
  const measures: Measure[] = []
  let at = 0
  let currentTime: [number, number] = timeSigs.find(Boolean) ?? [4, 4]
  for (let i = 0; i < measureCount; i++) {
    currentTime = timeSigs[i] ?? currentTime
    const label = parseInt(labels[i] ?? '', 10)
    measures.push({
      index: i + 1,
      startBeat: at,
      durationBeats: durations[i],
      number: Number.isFinite(label) ? label : i + 1,
      segment: 0,
      timeSignature: currentTime,
    })
    at += durations[i]
  }
  const abs = (m: number, t: number) => measures[m].startBeat + t

  // Hands: first staff seen is the right hand, every other staff the left. A single-staff
  // score is split by pitch (middle C and above = right hand).
  const singleStaff = staffOrder.length === 1
  for (const ln of local) {
    const startAbs = abs(ln.local, ln.startBeat)
    let end = startAbs + ln.durationBeats
    const tiedIds: string[] = []
    for (const part of ln.tiedParts ?? []) {
      end = Math.max(end, abs(part.m, part.t) + part.len)
      tiedIds.push(`${part.m + 1}:${part.t}`)
    }
    const hand: Hand = singleStaff ? (ln.midi >= 60 ? 'R' : 'L') : ln.staffKey === staffOrder[0] ? 'R' : 'L'
    const note: Note = {
      id: ln.id,
      midi: ln.midi,
      startBeat: round(startAbs),
      durationBeats: round(end - startAbs),
      hand,
      voice: ln.voice,
      measure: ln.measure,
      staff: ln.part * 10 + ln.staff,
    }
    if (tiedIds.length) note.tiedFrom = tiedIds.join(',')
    if (ln.finger) note.finger = ln.finger
    if (ln.ornament) note.ornament = ln.ornament
    if (ln.velocityHint) note.velocityHint = ln.velocityHint
    notes.push(note)
  }
  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)

  // Two voices in one hand sharing a pitch at the same moment are one key press on a piano.
  // Keep the longer note so the judge never waits for a second press of the same key.
  const merged = mergeUnisons(notes)
  if (merged.removed) warnings.push(`Merged ${merged.removed} unison note(s) shared by two voices.`)
  const keyed = resolveKeyOverlaps(merged.notes)
  if (keyed.shortened) warnings.push(`Shortened ${keyed.shortened} held note(s) so the same key can be struck again.`)
  notes.length = 0
  notes.push(...keyed.notes)

  // Pedal spans.
  let down: number | null = null
  for (const p of localPedal.sort((a, b) => abs(a.m, a.t) - abs(b.m, b.t))) {
    const t = abs(p.m, p.t)
    if ((p.type === 'stop' || p.type === 'change') && down !== null) {
      pedal.push({ startBeat: round(down), endBeat: round(t) })
      down = null
    }
    if (p.type === 'start' || p.type === 'change') down = t
  }
  if (down !== null) pedal.push({ startBeat: round(down), endBeat: round(at) })

  for (const t of localTempo.sort((a, b) => abs(a.m, a.t) - abs(b.m, b.t))) {
    const beat = round(abs(t.m, t.t))
    if (tempoMap.at(-1)?.beat === beat) tempoMap[tempoMap.length - 1].bpm = t.bpm
    else if (tempoMap.at(-1)?.bpm !== t.bpm) tempoMap.push({ beat, bpm: t.bpm })
  }
  if (!tempoMap.length) {
    tempoMap.push({ beat: 0, bpm: 120 })
    warnings.push('No tempo marking found; using ♩ = 120 until corrected.')
  }

  return {
    id: opts.id,
    title,
    composer,
    arranger,
    source: { kind: opts.sourceKind ?? 'musicxml', file: opts.sourceFile },
    timeSignature: measures[0]?.timeSignature ?? [4, 4],
    tempoMap,
    keySignature: firstKey ?? 'C major',
    measures,
    notes,
    pedal,
    sections: [],
    warnings: [...new Set(warnings)],
  }
}

const round = (x: number) => Math.round(x * 10000) / 10000

/**
 * One key can't be pressed while it is already held. When a note starts while the same
 * pitch is still held (often the other hand, as written in the score), the earlier note
 * ends at that moment; two hands striking the same key together become one press.
 */
export function resolveKeyOverlaps(sorted: Note[]): { notes: Note[]; shortened: number } {
  const last = new Map<number, Note>()
  const out: Note[] = []
  let shortened = 0
  for (const n of sorted) {
    const prev = last.get(n.midi)
    if (prev && Math.abs(prev.startBeat - n.startBeat) < 1e-6) {
      prev.durationBeats = Math.max(prev.durationBeats, n.durationBeats)
      shortened++
      continue
    }
    if (prev && prev.startBeat + prev.durationBeats > n.startBeat + 1e-6) {
      prev.durationBeats = round(n.startBeat - prev.startBeat)
      shortened++
    }
    last.set(n.midi, n)
    out.push(n)
  }
  return { notes: out, shortened }
}

export function mergeUnisons(sorted: Note[]): { notes: Note[]; removed: number } {
  const keep = new Map<string, Note>()
  const out: Note[] = []
  let removed = 0
  for (const n of sorted) {
    const key = `${n.hand}:${n.midi}:${n.startBeat}`
    const prev = keep.get(key)
    if (!prev) {
      keep.set(key, n)
      out.push(n)
    } else {
      removed++
      if (n.durationBeats > prev.durationBeats) prev.durationBeats = n.durationBeats
    }
  }
  return { notes: out, removed }
}
