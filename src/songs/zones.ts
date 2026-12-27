/**
 * Fitting a piano score onto a 49-key keyboard (build spec §8).
 *
 * The GX49's octave buttons move its C-to-C window in whole octaves, so an "octave setting"
 * k means the lowest key sends base + 12k (base = the profile's default lowest note).
 * Notes are never transposed: a note outside the window is shown at the keyboard's edge and
 * isn't scored. A song wider than the window is split into range zones; before each change
 * the game tells the player to press octave up or down, ideally during a rest or held note.
 */

export const MIN_SETTING = -3
export const MAX_SETTING = 4

export type Pitched = { midi: number; startBeat: number; durationBeats: number }

export type Zone = {
  /** Song beats; the first zone starts at the range start, the last ends at its end. */
  fromBeat: number
  toBeat: number
  setting: number
  lowest: number
  /** Notes in this zone that don't fit the window (shown at the edge, unscored). */
  outside: number
  /** First onset that needs this zone (where the change must have happened). */
  firstOnsetBeat: number
}

export const lowestFor = (setting: number, base: number) => base + 12 * setting
export const settingFor = (lowest: number, base: number) => Math.round((lowest - base) / 12)

const fits = (midi: number, lowest: number, count: number) => midi >= lowest && midi <= lowest + count - 1

/** Every octave setting at which all these notes are on the keyboard. */
export function feasibleSettings(midis: number[], base: number, count: number): number[] {
  const out: number[] = []
  for (let k = MIN_SETTING; k <= MAX_SETTING; k++) {
    const lo = lowestFor(k, base)
    if (midis.every((m) => fits(m, lo, count))) out.push(k)
  }
  return out
}

export const fitsOneSetting = (midis: number[], base: number, count: number) => !midis.length || feasibleSettings(midis, base, count).length > 0

/**
 * The single setting for a set of notes: one that fits them all, centred on them; otherwise
 * the one that leaves the fewest out. Among equals, the one nearest `prefer` (fewest octave
 * presses from e.g. the previous part's setting), then the most centred.
 */
export function bestSetting(midis: number[], base: number, count: number, prefer?: number): { setting: number; outside: number } {
  if (!midis.length) return { setting: prefer ?? 0, outside: 0 }
  const lo = Math.min(...midis)
  const hi = Math.max(...midis)
  let best = { setting: 0, outside: Infinity, off: Infinity }
  for (let k = MIN_SETTING; k <= MAX_SETTING; k++) {
    const low = lowestFor(k, base)
    const outside = midis.filter((m) => !fits(m, low, count)).length
    // Fewest button presses from `prefer` first, then centring (notes' middle vs the window's).
    const off = (prefer !== undefined ? Math.abs(k - prefer) * 1000 : 0) + Math.abs((lo + hi) / 2 - (low + (count - 1) / 2))
    if (outside < best.outside || (outside === best.outside && off < best.off)) best = { setting: k, outside, off }
  }
  return { setting: best.setting, outside: best.outside }
}

export type ZoneCosts = {
  /** Cost of leaving one note off the keyboard. */
  outsideNote: number
  /** Cost of one octave-button press. */
  change: number
  /** Extra cost per press when the gap before the change is under `fastGapBeats`. */
  fastChange: number
  fastGapBeats: number
}

export const ZONE_COSTS: ZoneCosts = { outsideNote: 3, change: 4, fastChange: 6, fastGapBeats: 1 }

/**
 * Split notes into range zones with as few octave changes as sense allows (Viterbi over onsets).
 * Each change sits in the widest gap available, so it lands on a rest or a held note; a stray
 * note or two outside the window is cheaper than switching twice within a phrase.
 */
export function planZones(
  notes: Pitched[],
  range: { fromBeat: number; toBeat: number },
  base: number,
  count: number,
  opts: { prefer?: number; costs?: ZoneCosts } = {},
): Zone[] {
  const costs = opts.costs ?? ZONE_COSTS
  const onsets = groupOnsets(notes)
  if (!onsets.length) {
    const k = opts.prefer ?? 0
    return [{ fromBeat: range.fromBeat, toBeat: range.toBeat, setting: k, lowest: lowestFor(k, base), outside: 0, firstOnsetBeat: range.fromBeat }]
  }
  const K = MAX_SETTING - MIN_SETTING + 1
  const outsideAt = (i: number, k: number) => {
    const lo = lowestFor(k, base)
    return onsets[i].midis.filter((m) => !fits(m, lo, count)).length
  }
  // Tie-breakers: stay near the preferred setting, and near the centre of the notes.
  const lo = Math.min(...notes.map((n) => n.midi))
  const hi = Math.max(...notes.map((n) => n.midi))
  const centre = bestSetting([lo, hi], base, count, opts.prefer).setting
  const bias = (k: number) => 0.01 * Math.abs(k - (opts.prefer ?? centre))

  const cost: number[][] = []
  const from: number[][] = []
  cost[0] = Array.from({ length: K }, (_, j) => costs.outsideNote * outsideAt(0, j + MIN_SETTING) + bias(j + MIN_SETTING))
  from[0] = Array(K).fill(-1)
  for (let i = 1; i < onsets.length; i++) {
    cost[i] = []
    from[i] = []
    const gap = onsets[i].beat - onsets[i - 1].beat
    for (let j = 0; j < K; j++) {
      let best = Infinity
      let arg = j
      for (let p = 0; p < K; p++) {
        const presses = Math.abs(j - p)
        const t = presses ? presses * (costs.change + (gap < costs.fastGapBeats ? costs.fastChange : 0)) : 0
        const c = cost[i - 1][p] + t
        if (c < best - 1e-9) {
          best = c
          arg = p
        }
      }
      cost[i][j] = best + costs.outsideNote * outsideAt(i, j + MIN_SETTING) + bias(j + MIN_SETTING)
      from[i][j] = arg
    }
  }
  // Backtrack.
  const path: number[] = Array(onsets.length)
  let j = cost[onsets.length - 1].indexOf(Math.min(...cost[onsets.length - 1]))
  for (let i = onsets.length - 1; i >= 0; i--) {
    path[i] = j + MIN_SETTING
    j = from[i][j]
  }

  const zones: Zone[] = []
  for (let i = 0; i < onsets.length; i++) {
    const k = path[i]
    const cur = zones.at(-1)
    if (cur && cur.setting === k) {
      cur.outside += outsideAt(i, k)
      continue
    }
    // The change happens halfway through the gap before this onset.
    const switchBeat = i === 0 ? range.fromBeat : (onsets[i - 1].beat + onsets[i].beat) / 2
    if (cur) cur.toBeat = switchBeat
    zones.push({ fromBeat: switchBeat, toBeat: range.toBeat, setting: k, lowest: lowestFor(k, base), outside: outsideAt(i, k), firstOnsetBeat: onsets[i].beat })
  }
  zones[0].fromBeat = range.fromBeat
  return zones
}

function groupOnsets(notes: Pitched[]): { beat: number; midis: number[] }[] {
  const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat)
  const out: { beat: number; midis: number[] }[] = []
  for (const n of sorted) {
    const last = out.at(-1)
    if (last && Math.abs(last.beat - n.startBeat) < 1e-4) last.midis.push(n.midi)
    else out.push({ beat: n.startBeat, midis: [n.midi] })
  }
  return out
}

/** "Octave +1" / "Octave 0" / "Octave −2". */
export const settingLabel = (k: number) => (k > 0 ? `Octave +${k}` : k < 0 ? `Octave −${-k}` : 'Octave 0')

/** What to press to get from one setting to another. */
export function pressInstruction(from: number | null, to: number): string {
  if (from === null) return `Set your GX49 to ${settingLabel(to).toLowerCase()}, then press any key`
  const d = to - from
  if (d === 0) return `Keep your GX49 at ${settingLabel(to).toLowerCase()}`
  const n = Math.abs(d)
  return `Press octave ${d > 0 ? '+' : '−'} ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`} (to ${settingLabel(to).toLowerCase()})`
}
