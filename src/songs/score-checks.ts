import type { Corrections } from './corrections'
import type { Song } from './types'
import { child, children, numOf, parseXml, textOf, type XmlEl } from './xml'

/**
 * Automatic consistency checks for a chart, run alongside the visual review. They read the
 * MusicXML as written (durations, ties, accidentals, ottava brackets) and the built song as
 * played (hand spans). They report; they never change notes.
 */
export type CheckKind = 'duration' | 'tie' | 'accidental' | 'ottava' | 'span'
export type CheckFinding = { kind: CheckKind; measure: number; message: string; corrected?: boolean }

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B']
const ACCIDENTAL_ALTER: Record<string, number> = {
  sharp: 1, natural: 0, flat: -1, 'double-sharp': 2, 'sharp-sharp': 2, 'flat-flat': -2, 'natural-sharp': 1, 'natural-flat': -1,
}
/** A tenth (major) is 16 semitones; a chord wider than that can't be reached by one hand. */
export const MAX_SPAN = 16

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const name = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`

function keyAlter(fifths: number, step: string): number {
  const i = SHARP_ORDER.indexOf(step)
  if (fifths > 0) return i < fifths ? 1 : 0
  if (fifths < 0) return 6 - i < -fifths ? -1 : 0
  return 0
}

/** Measures whose notes are replaced or edited by corrections.json (findings there are moot or already handled). */
export function correctedMeasures(c: Corrections): Set<number> {
  const out = new Set<number>()
  for (const op of c.ops) {
    if (op.op === 'clear') for (let m = op.from; m <= op.to; m++) out.add(m)
    else if (op.op === 'shift') for (let m = op.from.measure; m <= op.to.measure; m++) out.add(m)
    else if ('measure' in op && op.op !== 'flag' && op.op !== 'tempo' && op.op !== 'length') out.add(op.measure)
  }
  return out
}

export function checkXml(xml: string, corrections: Corrections = { version: 1, ops: [] }): CheckFinding[] {
  const root = parseXml(xml)
  const score = root.children.find((c) => c.name === 'score-partwise')
  const parts = children(score, 'part')
  const ignored = corrections.parse?.ignoreOctaveShifts ?? []
  const findings: CheckFinding[] = []

  parts.forEach((part) => {
    let divisions = 1
    let time: [number, number] = [4, 4]
    let fifths = 0
    const openTies = new Map<string, { measure: number; label: string }>()
    const openOttava = new Map<number, { measure: number; size: number }>()

    children(part, 'measure').forEach((measure: XmlEl, mi) => {
      const m = mi + 1
      const voiceSum = new Map<string, number>()
      const carried = new Map<string, number>() // staff:step:octave -> alter
      for (const el of measure.children) {
        if (el.name === 'attributes') {
          divisions = numOf(el, 'divisions') ?? divisions
          const t = child(el, 'time')
          if (t && numOf(t, 'beats') && numOf(t, 'beat-type')) time = [numOf(t, 'beats')!, numOf(t, 'beat-type')!]
          const k = child(el, 'key')
          if (k && numOf(k, 'fifths') !== undefined) fifths = numOf(k, 'fifths')!
        } else if (el.name === 'forward') {
          const v = textOf(el, 'voice')
          if (v) voiceSum.set(v, (voiceSum.get(v) ?? 0) + (numOf(el, 'duration') ?? 0))
        } else if (el.name === 'direction') {
          const staff = numOf(el, 'staff') ?? 1
          for (const d of children(el, 'direction-type').flatMap((dt) => dt.children)) {
            if (d.name !== 'octave-shift') continue
            const skip = ignored.find((x) => x.measure === m && x.staff === staff)
            if (d.attrs.type === 'stop') {
              if (!openOttava.has(staff) && !skip)
                findings.push({ kind: 'ottava', measure: m, message: `Ottava stop on staff ${staff} with no start.` })
              openOttava.delete(staff)
            } else if (skip) {
              findings.push({
                kind: 'ottava', measure: m, corrected: true,
                message: `Ottava bracket on staff ${staff} is ignored by corrections.json (${skip.reason ?? 'no reason given'}).`,
              })
            } else {
              const prev = openOttava.get(staff)
              if (prev) findings.push({ kind: 'ottava', measure: m, message: `Ottava on staff ${staff} starts again before the one from m. ${prev.measure} stops.` })
              openOttava.set(staff, { measure: m, size: Number(d.attrs.size ?? 8) })
            }
          }
        } else if (el.name === 'note') {
          if (child(el, 'cue')) continue
          const isChord = !!child(el, 'chord')
          const isGrace = !!child(el, 'grace')
          const voice = textOf(el, 'voice') ?? '1'
          if (!isChord && !isGrace) voiceSum.set(voice, (voiceSum.get(voice) ?? 0) + (numOf(el, 'duration') ?? 0))
          const pitch = child(el, 'pitch')
          if (!pitch) continue
          const staff = numOf(el, 'staff') ?? 1
          const step = textOf(pitch, 'step') ?? 'C'
          const octave = numOf(pitch, 'octave') ?? 4
          const alter = Math.round(numOf(pitch, 'alter') ?? 0)
          const midi = (octave + 1) * 12 + STEP_PC[step] + alter
          const label = name(midi)

          // Accidentals: a printed accidental holds for that line or space until the barline.
          const slot = `${staff}:${step}${octave}`
          const printed = textOf(el, 'accidental')
          const tiedIn = children(el, 'tie').some((t) => t.attrs.type === 'stop')
          if (printed && printed in ACCIDENTAL_ALTER) {
            if (ACCIDENTAL_ALTER[printed] !== alter)
              findings.push({ kind: 'accidental', measure: m, message: `${step}${octave} prints a ${printed} but is stored as ${label}.` })
            carried.set(slot, ACCIDENTAL_ALTER[printed])
          } else if (!tiedIn) {
            const expected = carried.get(slot) ?? keyAlter(fifths, step)
            if (expected !== alter) {
              const source = carried.has(slot) ? 'an accidental earlier in the bar' : 'the key signature'
              findings.push({
                kind: 'accidental', measure: m,
                message: `${label} on staff ${staff}: no accidental printed, but ${source} makes it ${name(midi - alter + expected)}.`,
              })
            }
          }

          // Ties join the same pitch on the same staff.
          const key = `${staff}:${midi}`
          const types = children(el, 'tie').map((t) => t.attrs.type)
          if (types.includes('stop')) {
            if (!openTies.delete(key)) {
              const other = [...openTies.entries()].find(([k]) => k.startsWith(`${staff}:`))
              findings.push({
                kind: 'tie', measure: m,
                message: other
                  ? `Tie into ${label} on staff ${staff}, but the open tie is on ${other[1].label}.`
                  : `Tie ends on ${label} on staff ${staff} with no tie starting on that pitch.`,
              })
            }
          }
          if (types.includes('start')) openTies.set(key, { measure: m, label })
        }
      }
      // Ties left open for more than a bar never found their note.
      for (const [k, t] of openTies) {
        if (t.measure < m) {
          findings.push({ kind: 'tie', measure: t.measure, message: `Tie from ${t.label} on staff ${k.split(':')[0]} never reaches a note of the same pitch.` })
          openTies.delete(k)
        }
      }
      const expected = (time[0] * 4 * divisions) / time[1]
      const pickup = mi === 0 && measure.attrs.implicit === 'yes'
      for (const [voice, sum] of voiceSum) {
        if (pickup || Math.abs(sum - expected) < 1e-6) continue
        findings.push({
          kind: 'duration', measure: m,
          message: `Voice ${voice} adds up to ${+(sum / divisions).toFixed(3)} beats; the ${time[0]}/${time[1]} bar holds ${+(expected / divisions).toFixed(3)}.`,
        })
      }
    })
    for (const [staff, o] of openOttava) findings.push({ kind: 'ottava', measure: o.measure, message: `Ottava on staff ${staff} never stops.` })
  })
  return findings
}

/** Chords one hand can't reach (wider than a tenth), on the chart as played. */
export function checkSpans(song: Song): CheckFinding[] {
  const groups = new Map<string, number[]>()
  for (const n of song.notes) {
    const k = `${n.hand}:${Math.round(n.startBeat * 1000)}:${n.measure}`
    groups.set(k, [...(groups.get(k) ?? []), n.midi])
  }
  const out: CheckFinding[] = []
  for (const [k, ms] of groups) {
    const span = Math.max(...ms) - Math.min(...ms)
    if (span <= MAX_SPAN) continue
    const [hand, , measure] = k.split(':')
    out.push({
      kind: 'span', measure: Number(measure),
      message: `${hand === 'R' ? 'Right' : 'Left'} hand chord ${ms.sort((a, b) => a - b).map(name).join(' ')} spans ${span} semitones (more than a tenth).`,
    })
  }
  return out.sort((a, b) => a.measure - b.measure)
}

/**
 * All checks. Duration findings are skipped in unmetered measures (the cadenza, given a
 * length in corrections.json); findings in measures that corrections.json edits are marked
 * `corrected` so the reviewer can see they are already handled.
 */
export function runScoreChecks(xml: string, corrections: Corrections, song: Song): CheckFinding[] {
  const unmetered = new Set(corrections.ops.flatMap((o) => (o.op === 'length' ? [o.measure] : [])))
  const fixed = correctedMeasures(corrections)
  const xmlFindings = xml ? checkXml(xml, corrections) : []
  return [...xmlFindings.filter((f) => !(f.kind === 'duration' && unmetered.has(f.measure))), ...checkSpans(song)]
    .map((f) => (fixed.has(f.measure) && f.kind !== 'span' ? { ...f, corrected: true } : f))
    .sort((a, b) => a.measure - b.measure || a.kind.localeCompare(b.kind))
}
