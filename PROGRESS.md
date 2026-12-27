# Progress

The three specs this app is built from are in `docs/specs/`.

## Milestone 8: Import UI (done)

- **Library screen** (status bar → Library). It has an **Import a score** button for PDF (read with Audiveris), MusicXML (.musicxml, .xml, .mxl) or MIDI. Each card opens that song's Learning Path, Free Practice or Score Check. Imports can be deleted, along with their progress and recorded attempts.
- **Every import goes through Score Check** and waits under "Waiting for Score Check" until **Looks right**. Title and composer are editable there.
  - A PDF import shows the page beside the engraving.
  - A MusicXML import shows only the engraving.
  - A MIDI import shows the note roll. A single-track file has a "Right hand from" control (default C4), saved to `import.json`.
- **MIDI parsing:** with `@tonejs/midi` (listed in the spec), in `src/songs/midi.ts`, with 4 tests.
- **Storage:** imports live in `userData/songs/<id>/`. Every song file is served at `kfsong://<id>/<file>`, from userData first, then bundled. This also fixes packaged builds never reading back a saved review or parts.
- **App:** the current song is remembered. The Learning Path, Free Practice, the reports and the Parts Editor all follow it.
- **Checked in the app:**
  - imported a two-track MIDI, a one-track MIDI, a MusicXML file and a PDF (Audiveris took 15 s);
  - changed the hand split;
  - approved a song, opened its Learning Path and played steps on it with the replay;
  - deleted the imports.
  - Typecheck clean, 128 tests, build OK.
- **Limits:**
  - corrections for an import are not editable in the app; "Something's wrong" notes are saved in `review.json`;
  - repeats in MIDI or MusicXML are not unfolded (as before).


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
- **Pair link and session:** Part 2 linked to Part 1 (60 → 100%), then the cumulative run for Parts 1–2 (70 → 90%). A 15-minute session ran on a sped-up clock: review Part 1, new work on Part 3, the cumulative run, a memory check of Part 1, then the summary.
- **Octave detection (commit 3024310):** Keyfall now works out the GX49's octave from each press against the notes due. A left-hand octave doubling can't fool it, and the wrong-octave banner and the red ring on the lights wait for a note after a change line. Checked with the dev replay on mm. 36·5–37 and 37–37·3, both playing correctly and with a player who never presses octave.
- **Display fixes:**
  - on the game screen, the banners no longer sit behind the pre-run card;
  - a repeat part shows its skipped stages as "not needed";
  - the session summary says "next run at X%" and lists reviews still due today separately from those due tomorrow.
- Test progress and attempts were reset afterwards.

## Next

1. The user tests octave changes on the GX49 in Free Practice, measures 36·5 → 37 and then 37 → 37·3, and walks through Part 1. Fix what they report.
2. Watch for a one-off seen once in testing: the detected range jumped to C5 (lowest note 72) and straight back at the end of a run. It hasn't happened since.
3. The user confirms the flagged cadenza readings (mm. 36 and 46) and approves the chart in Score Check.
4. Open questions for the user:
   - stage order after Together in time (currently Memory → pair link → cumulative);
   - parts that start mid-measure in the cadenza;
   - the repeat threshold (70%);
   - 15-minute sessions get only one warm-up review.
5. Milestone 9 (polish and packaging): Magic UI accents, a complete Settings screen, a universal `.dmg`. The build must ship `scripts/omr.sh` and `omr-layout.py` as resources for PDF import. Audiveris and python3 stay external requirements.
