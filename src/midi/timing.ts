/**
 * Convert a raw MIDI event timestamp into the time the player meant to play,
 * by removing their calibrated input offset. All judging uses corrected times.
 */
export const correctedTime = (eventTime: number, inputOffsetMs: number) => eventTime - inputOffsetMs
