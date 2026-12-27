/**
 * Every weight, window and threshold used for judging and grading, in one place.
 * Times are milliseconds on the practice-tempo timeline.
 */
export const GRADING = {
  /** Live judging during play (labels + combo). The post-run report is authoritative. */
  live: {
    perfectMs: 40,
    greatMs: 80,
    goodMs: 130,
    /** A tile is missed once its bottom edge is this far past the strike line with no press. */
    lateMissMs: 130,
    /** Earliest a press can count for a tile. */
    earlyMs: 130,
    /** Per-note credit for the running Closeness estimate in the top bar. */
    credit: { perfect: 1, great: 0.85, good: 0.6 },
  },
  /** Notes strictly shorter than this many beats are tap tiles (no hold, no Duration score). */
  tapMaxBeats: 0.5,
  align: {
    /** Global fit: a played note "clearly matches" a reference note within this window. */
    fitWindowMs: 250,
    /** Wider window used only to find the starting offset (e.g. a player who is consistently late). */
    anchorWindowMs: 1000,
    anchorCount: 8,
    /** Sequence alignment: same pitch within this window (after the fit) can match. */
    matchWindowMs: 300,
    /** Different pitch within this window of a reference note = wrong note rather than miss + extra. */
    simultaneousMs: 150,
    /** Played notes this close together are treated as one chord and compared as a set. */
    chordClusterMs: 40,
    gapCost: 0.8,
    substitutionCost: 1.0,
  },
  weights: { notes: 0.4, timing: 0.25, duration: 0.2, tempo: 0.15 },
  timing: {
    /** Onset error at which a note's timing credit reaches 0. */
    zeroAtMs: 150,
    /** Chords whose notes start further apart than this get a small penalty. */
    chordSpreadMs: 40,
    /** Timing score loses up to this fraction (all chords spread) of its 0..1 value. */
    chordPenalty: 0.1,
  },
  tempo: {
    /** Tempo accuracy reaches 0 at this fractional deviation from the target BPM. */
    accuracyTolerance: 0.15,
    /** Steadiness reaches 0 at this residual standard deviation. */
    steadinessZeroAtMs: 120,
  },
  /** Each extra note costs pointsPerRef / referenceNoteCount points, capped. */
  extraNote: { pointsPerRef: 50, cap: 15 },
  /** Released before this fraction of the written length while the pedal held it: "pedal-covered". */
  pedalCoveredRatio: 0.8,
  grades: [
    { grade: 'S', min: 95 },
    { grade: 'A', min: 88 },
    { grade: 'B', min: 78 },
    { grade: 'C', min: 65 },
    { grade: 'D', min: -Infinity },
  ],
} as const

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'
/** Piano Tiles style rewards: S = 3 crowns, A = 3 stars, B = 2, C = 1. */
export const REWARDS: Record<Grade, { crowns: number; stars: number }> = {
  S: { crowns: 3, stars: 0 },
  A: { crowns: 0, stars: 3 },
  B: { crowns: 0, stars: 2 },
  C: { crowns: 0, stars: 1 },
  D: { crowns: 0, stars: 0 },
}

export function gradeFor(closeness: number): Grade {
  return GRADING.grades.find((g) => closeness >= g.min)!.grade as Grade
}
