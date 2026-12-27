/**
 * Every Learning Path threshold in one place. The rules these numbers drive come from the
 * practice research the path is built on: small chunks, hands separately then together,
 * accuracy before speed, fixing errors at the spot, overlapping links, spaced review, and
 * testing from memory.
 */
export const LEARNING = {
  parts: {
    /** Phrase-sized parts: 2–8 measures, 4 preferred. */
    minMeasures: 2,
    maxMeasures: 8,
    targetMeasures: 4,
    /** Penalty per measure away from the target length (against boundary strength). */
    lengthPenalty: 0.45,
    /** Fixed cost per part, so more boundaries alone don't win. */
    partCost: 1.5,
    /** Cadenza runs: at most this many notes in one part, and not shorter than this. */
    cadenzaMaxNotes: 28,
    cadenzaMinNotes: 6,
    /** A part this similar to an earlier one is marked as a repeat (treated as review). */
    repeatSimilarity: 0.7,
  },

  /** Wait stages pass after this many clean runs (no wrong keys) in a row. */
  waitCleanRuns: 2,

  /** Tempo ladder for the "in time" stages and links. */
  ladder: {
    start: 50,
    step: 10,
    floor: 40,
    ceiling: 100,
    /** Up one step after a run with Closeness ≥ upCloseness and Notes ≥ upNotes. */
    upCloseness: 90,
    upNotes: 95,
    /** Down one step after `downAfter` runs in a row below `downBelow`. */
    downBelow: 75,
    downAfter: 2,
  },

  stages: {
    /** Stages 3 and 5 (one hand in time). */
    oneHand: { closeness: 90, tempo: 80 },
    /** Stage 7 (together in time). */
    together: { closeness: 90, tempo: 100 },
    /** Stage 8 (memory, tiles hidden): starts at startTempo, passes at tempo. */
    memory: { closeness: 85, startTempo: 80, tempo: 100 },
    /** A repeat of a part already learned starts stage 7 here. */
    repeatStartTempo: 80,
  },

  drill: {
    /** A spot (one measure) failing in `threshold` of the last `window` runs is a trouble spot. */
    window: 4,
    threshold: 3,
    /** Drill loops run this far below the current ladder tempo. */
    tempoDrop: 20,
    minTempo: 40,
    /** Clean loops (no wrong or missed notes, Closeness ≥ cleanCloseness) before reinserting. */
    cleanLoops: 3,
    cleanCloseness: 85,
    /** The overlap reinsertion (one measure either side) passes at this Closeness. */
    reinsertCloseness: 85,
    /** Onset errors past this many ms count as a timing error at that spot. */
    timingErrorMs: 130,
  },

  link: {
    /** Pair link: this many measures of the neighbouring part, plus the new part. */
    pairMeasures: 2,
    pairStartTempo: 60,
    cumulativeStartTempo: 70,
    /** The cumulative run must pass at this tempo before the plan moves on; 100% is the goal. */
    cumulativeGateTempo: 90,
    passCloseness: 90,
  },

  review: {
    intervalsDays: [1, 3, 7, 14, 30],
    /** ≥ advanceAt moves to the next interval; < resetBelow resets to the first and drops the part to stage 7. */
    advanceAt: 90,
    resetBelow: 75,
    resetTempo: 80,
  },

  mastery: { closeness: 90, tempo: 100, distinctDays: 2 },

  session: {
    lengthsMin: [15, 30, 45] as const,
    /** Seconds per run spent on the pre-run card, the start tile and the report. */
    overheadSec: 15,
    /** Typical runs per step, for planning. Wait runs take longer than the music. */
    runsPerStep: 3,
    waitSlowdown: 2.2,
    warmupReviews: 2,
    newWorkShare: 0.6,
  },
} as const

export type LearningConfig = typeof LEARNING
