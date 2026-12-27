# Song pipeline

```
source.pdf ──scripts/omr.sh──▶ parsed.musicxml + pages/*.png + layout.json
                                     │
             corrections.json ───────┤   (parse fixes, metadata, note ops, flags)
                                     ▼
                          Song (beats)  ──Score Check review──▶ review.json
                                     │                              │
                                     └──── "Looks right" approve ───┴──▶ song.json
```

1. **Source.** If a song folder has a `.musicxml`/`.mxl`/`.mid`, use it and skip OMR.
2. **OMR.** `scripts/omr.sh assets/songs/<id>/source.pdf` runs Audiveris (installed from its
   GitHub release into `~/Applications/Audiveris.app`; it bundles its own Java). It writes
   `parsed.musicxml`, the page images and `layout.json` (measure boxes, via `omr-layout.py`).
3. **Parse.** `src/songs/musicxml.ts` keeps measures, voices, staves, ties (merged), ottava
   (applied to pitch), tempo, meter, key, pedal, fingering, ornaments, grace notes and
   dynamics. It also merges unisons and ends a held note when the same key is struck again,
   because one key can't be pressed twice at once.
4. **Corrections.** `corrections.json` (see `src/songs/corrections.ts`): positions are the
   parsed measure index (as Score Check shows it) and the musician's beat count (1 = downbeat,
   2.5 = the "and" of 2). Ops: `remove`, `add`, `change`, `shift` (range transpose, e.g. a
   missed 8va), `tempo`, `flag` (review note). `parse.ignoreOctaveShifts` drops false 8va
   brackets. Every op reports whether it matched; nothing fails silently.
5. **Review.** Score Check (Library → Score Check, or the Learning Path's "Chart not yet
   approved" badge). Mark measures "matches" (Enter) or "something's wrong" (I, with a note).
   Doubtful readings are `flag` ops, which can carry an `alternative` (ops applied only if
   chosen). The **Review queue** walks just the flagged measures: play the reading or the
   alternative, then Approve (A) or Use alternative (U). Decisions save to `review.json`.
   "Approve chart" needs every flag decided and every correction applied; it writes
   `song.json`. Changing a decision afterwards clears the approval.
   `node scripts/score-check.ts` runs the automatic checks (durations, ties, accidentals,
   ottava, hand spans); see `docs/score-review.md`.
6. **Report.** `node scripts/song-report.mjs assets/songs/<id> [--raw] [--measures a-b]`
   prints the chart as text, measure by measure.

Never fill in notes OMR couldn't read: flag the measure and transcribe from the score with review.

## Hand transcription (cadenzas and other OMR failures)

When OMR drops a passage, re-transcribe it in `corrections.json` instead of patching notes one by one:

- `{"op": "clear", "from": 36, "to": 46}` deletes every note starting in those parsed measures.
- `{"op": "length", "measure": 36, "beats": "13.5"}` sets an unmetered measure's length; everything after it moves.
- `{"op": "run", "measure": 36, "beat": 5.5, "hand": "R", "step": "1/2", "notes": ["B3", "C#4", "E#4", "A3+C#4", "r", "Ab4:1/4"]}`
  writes notes as printed: sharps/flats (`E#4` sounds F4), chords with `+`, rests `r`, and `:<beats>` to override one token's length.
  `step` and `duration` take fractions, so tuplets are exact (`"step": "16/7", "duration": "8/7"`).

Write sounding pitch (apply 8va yourself) and say so in `reason`. The Mia & Sebastian cadenza (parsed measures 36–46) is transcribed this way,
with one `reason` per segment describing what's on the page and any reading that needs a second look.

## Learning Path parts (`parts.json`)

`node scripts/propose-parts.mjs assets/songs/<song> [--write]` prints the parts Keyfall proposes and with `--write` saves them as
`parts.json`. Proposal: phrase-sized groups of ordinary measures (2–8, 4 preferred; cuts favour held notes and rests at the bar
line and the 4-bar grid), the cadenza as its own runs (each parsed segment, split to at most 28 notes, tiny pieces merged), and any
part split again inside the measure until each hand fits 49 keys at one octave setting. Each part stores its octave setting for
the right hand, the left hand and both together (the hands use the together setting whenever they fit there), and `repeatOf` for
parts at least 70% identical to an earlier one. The Parts Editor (Learning Path → Edit parts) edits the bar-line cuts and saves the
file in development (and always to the player's own store).

## Importing songs (Library)

**Library → Import a score** takes a PDF, MusicXML (`.musicxml`, `.xml`, `.mxl`) or MIDI (`.mid`) file.

- **Where songs live.** Bundled songs ship in `assets/songs/<id>/`. Imports go to `~/Library/Application Support/keyfall/songs/<id>/`, which holds:
  - `meta.json`: title, composer, kind, source file name;
  - the source file;
  - `parsed.musicxml` (PDF and MusicXML imports);
  - for PDFs, also `pages/` and `layout.json`;
  - `review.json`, `parts.json` and `import.json` once they're written.
- **How the app reads them.** The main process serves every song file at `kfsong://<id>/<file>`. It looks in userData first, then in the bundled folder, so reviews and parts saved by a packaged build are read back.
- **PDF.** The main process runs `scripts/omr.sh` (Audiveris, then `omr-layout.py`) and shows its output as progress.
- **`.mxl`.** Unzipped with the system `unzip`, following `META-INF/container.xml`.
- **MIDI.** Parsed with `@tonejs/midi` (`src/songs/midi.ts`):
  - beats are ticks ÷ PPQ, snapped to a 1/96-beat grid;
  - measures come from the time signatures; tempo, key and CC64 pedal are kept;
  - with two or more note tracks, the two busiest are the hands, and the higher one is the right hand;
  - with one track, hands split at a note (default C4). The split can be changed in Score Check and is saved in `import.json`.
- **Score Check gate.** Every import opens in Score Check and stays under "Waiting for Score Check" until **Looks right**. The title and composer can be edited there.
  - The bundled song still needs every measure marked and every flag resolved.
  - An import needs no failed or flagged corrections, then one confirmation.
- **Deleting.** Deleting an import removes its folder, its Learning Path progress and its recorded attempts.

## Testing without the keyboard

`node scripts/iac-replay.mjs assets/songs/<song> --measures 1-4 --tempo 50 --hands R [--late 100] [--jitter 30] [--speed 0.9]
[--hold 0.5] [--wrong-every 5]` plays the song as MIDI into the macOS IAC bus (enable it in Audio MIDI Setup → MIDI Studio →
IAC Driver → "Device is online"), or into a virtual port with `--virtual`. Pick that port under MIDI input in Keyfall, start a
run, then run the script. Dev-only: it uses the `@julusian/midi` devDependency, never bundled into the app.
