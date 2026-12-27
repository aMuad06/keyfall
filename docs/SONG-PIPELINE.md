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
5. **Review.** Score Check (dev builds: "Score Check" in the title bar). Mark each measure
   "matches" (Enter) or "something's wrong" (I, with a note). Marks save to `review.json`.
   Approving needs every measure marked and no open flags; it writes `song.json`.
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
