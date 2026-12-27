# Progress

## Learning Path: done (commit 82d332c)

- **Octave range zones (Milestone 7):**
  - Wide passages are split into zones; changes land in rests or held notes, and notes are never transposed.
  - On the highway: a dashed change line, a countdown, and octave lights showing the needed setting against the detected one.
  - The range tracker takes a note that fits the expected range as the octave change itself.
- **Parts:** proposed automatically and saved to `assets/songs/mia-sebastian/parts.json` (24 parts; the cadenza as 15 runs). The Parts Editor splits, merges and drags boundaries. Repeat detection: Parts 2 and 4 repeat Parts 1 and 3.
- **Stages and ladder:** the 8-stage ladder and the tempo ladder. One-hand display (faint outlines or hidden), with optional soft accompaniment that is never graded.
- **Spot Drill:** a measure that fails in 3 of 4 runs is drilled in Wait, then in 3 clean loops, then with one measure either side.
- **Linking and the finale:** pair links and cumulative runs, forward or backward chaining, a "connected" bar, Full Performance, and mastery.
- **Review and sessions:** reviews at 1, 3, 7, 14 and 30 days. Daily sessions of 15, 30 or 45 minutes, with a timer and an end summary.
- **Screens:** Learning Path home, part detail, coaching cards, pre-run cards, and stage result banners on the report.
- **Tools:** `scripts/iac-replay.mjs` (IAC bus or virtual port) and `scripts/propose-parts.mjs`.
- **Checks:** typecheck clean; 120 unit tests pass, including every §9 acceptance check. In the app, Part 1's Listen and Right hand notes passed; the first Right hand in time run was mixed with live keyboard input, so it isn't a valid result.

## In-app verification (dev replay, no live input)

- **Part 1, start to finish:** every stage passed in order:
  - Listen;
  - Right hand notes; Right hand in time 50 → 80%;
  - Left hand notes; Left hand in time 50 → 80%;
  - Together notes; Together in time 50 → 100%;
  - Memory 80 → 100%;
  - cumulative run 70 → 90%;
  - then on to Part 2.
- **Part 2 (a repeat of Part 1):** starts at Together in time at 80%. Repeated bad runs gave "Try again at 80%". The Spot Drill offer appeared after 3 of the last 4 runs went wrong in m. 5.
- **Spot Drill:** Wait (clean), then 3 clean loops at 60%, then one measure either side at 80%: "Spot fixed. Back to the full part." The next step is Part 2 Together in time at 80% again.
- **Cadenza zones:** Part 11 uses octave +2 with 2 notes outside, shown at the edge and not scored; the left hand alone uses octave −1.
- **Bugs fixed:**
  - a repeated part started at the 50% ladder instead of 80%;
  - the tempo ladder now moves from the step's own tempo;
  - a single-part cumulative run was titled "Part 1–1".
- Test progress and attempts were reset afterwards.

## Next

1. The user walks through Part 1 on the GX49, from Listen to Together in time; fix what they report.
2. Still unchecked in the app: a pair link (needs two non-repeat parts learned), a 15-minute session, and mid-run octave re-sync on real hardware.
3. Small UI issue: on the game screen the octave-mismatch toast sits behind the pre-run card.
4. The user confirms the flagged cadenza readings (mm. 36 and 46) and approves the chart in Score Check.
5. Open questions for the user:
   - stage order after Together in time (currently Memory → pair link → cumulative);
   - parts that start mid-measure in the cadenza;
   - the repeat threshold (70%).
6. Then Milestone 8 (import UI) and Milestone 9 (polish and packaging).
