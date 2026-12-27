/** Canonical song format. Times are in quarter-note beats, never seconds. */
export type Hand = 'L' | 'R'

export type Note = {
  id: string
  /** Concert (sounding) pitch, with ottava shifts applied. */
  midi: number
  startBeat: number
  durationBeats: number
  hand: Hand
  voice: number
  /** 1-based index into Song.measures. */
  measure: number
  staff: number
  finger?: 1 | 2 | 3 | 4 | 5
  /** Set when this note merged tied continuations; ids of the merged parts. */
  tiedFrom?: string
  ornament?: 'trill' | 'mordent' | 'turn' | 'grace'
  velocityHint?: number
}

export type Measure = {
  index: number
  startBeat: number
  durationBeats: number
  /** Number printed in the score (cadenza segments share one), plus segment within it. */
  number: number
  segment: number
  timeSignature: [number, number]
}

export type Song = {
  id: string
  title: string
  composer: string
  arranger?: string
  source: { kind: 'pdf' | 'musicxml' | 'midi'; file: string }
  timeSignature: [number, number]
  tempoMap: { beat: number; bpm: number }[]
  keySignature: string
  measures: Measure[]
  notes: Note[]
  pedal: { startBeat: number; endBeat: number }[]
  sections: { name: string; startMeasure: number; endMeasure: number }[]
  /** Parser notes worth showing in Score Check (unsupported elements, defaults applied). */
  warnings: string[]
}
