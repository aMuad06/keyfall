# Architecture

Keyfall is an Electron app: a small main process for files, and a React renderer that does
everything musical. Song times are in **beats** everywhere until a chart is built for a run;
the run converts them to milliseconds at the practice tempo.

```
 GX49 ──USB──▶ CoreMIDI ──▶ Web MIDI (renderer)
                               │
                        src/midi/manager.ts      picks the port, locks to the one sending notes
                               │
                        src/midi/bus.ts          one input bus; software octave offset applied here
                     ┌─────────┼───────────────┬───────────────┐
              audio/piano   midi/range       midi/controls   game/session
            (sound now)   (keyboard sync)   (MIDI Learn)    (judging, recording)
                                                                 │
                                                          grading/score ──▶ report
                                                                 │
                                                          learning/engine ──▶ Learning Path
```

## Processes

| Process | Files | Does |
| --- | --- | --- |
| Main | `electron/main.ts` | Window, app menu, About panel, MIDI permission (own origin only), `kfsong://` and `app://` protocols. |
| | `electron/store.ts` | Saved data: settings (`keyfall-store.json`), `attempts/`, `learning/`. Every file is a `{ schemaVersion, data }` envelope with atomic writes; migrations in `electron/migrations.ts`; backups in `userData/backups` (the last 5: daily, and before any migration, import or reset); unreadable files go to `backups/corrupt/` and are reported, never overwritten. Export / import / reset for Settings → Data. |
| | `electron/songs.ts` | Song folders: bundled ones in the app, imports and reviews in `userData/songs/`. Import (PDF through Audiveris + `scripts/omr.sh`, MusicXML, MIDI). |
| Preload | `electron/preload.ts` | The `window.keyfall` API (store, attempts, songs, data, test mode). |
| Renderer | `src/` | Everything else. |

## Renderer modules

- **`app/`**: screens (React). `runtime.ts` owns the long-lived objects (piano, MIDI manager,
  range tracker) and wires the input bus to them at start-up. `App.tsx` routes on
  `useDevice().route`.
- **`songs/`**: MusicXML and MIDI parsing to the canonical `Song` (`types.ts`),
  `corrections.ts` (reproducible fixes and flags), `zones.ts` (49-key range zones),
  `measures.ts` (printed measure numbers), `score-checks.ts` (automatic chart checks).
- **`game/`**: `chart.ts` builds a run's chart (ms, hands, zones, chords) from a song section;
  `session.ts` is the run state machine (ready → count-in → playing → finished/failed);
  `judge.ts` gives live Perfect/Great/Good/Miss; `stage-renderer.ts` and
  `keyboard-renderer.ts` draw the highway and keyboard on canvas every frame, reading the
  session directly. React is not re-rendered per frame.
- **`grading/`**: after a run, `align.ts` matches played notes to the score (global time fit,
  then sequence alignment), and `score.ts` computes the four sub-scores, Closeness, grade,
  per-measure scores and the plain-language explanations. All constants are in
  `grading.config.ts`.
- **`learning/`**: parts (`parts.ts`), the 8-stage ladder and tempo ladder (`engine.ts`,
  `ladder.ts`), spot drills, spaced review (`review.ts`) and session plans. Constants in
  `learning.config.ts`.
- **`midi/`**: Web MIDI port handling, message parsing, the input bus, software octave
  offset (`octave.ts`), keyboard range tracking (`range.ts`), MIDI Learn (`controls.ts`).
- **`audio/`**: a native `AudioContext` (Tone.js on top of it) at the smallest buffer, the
  Salamander piano sampler (`piano.ts`), metronome, accompaniment and the latency monitor.
- **`store/`**: Zustand stores: device, settings, game prefs and results, learning progress.

## Octaves on a 49-key keyboard

A song that spans more than 49 keys is split into **range zones** (`songs/zones.ts`), each a
49-key window. In **software** mode (the default) the keyboard stays put: the input bus adds
the zone's offset to every key (`midi/octave.ts`), the on-screen keyboard and labels move,
and a banner says so. A held key keeps the offset it was pressed with. In **manual** mode
the player presses the GX49's octave buttons at the dashed line and the range tracker
notices.

## Tests

| Suite | Run | Covers |
| --- | --- | --- |
| Unit (Vitest) | `npm test` | Parsing, corrections and flags, zones and offsets, geometry, judging, alignment, grading, ladder, drills, linking, review, MIDI Learn, settings, migrations, score checks. |
| Integration + E2E (Playwright + Electron) | `npm run build && npx playwright test` | Real MIDI from a virtual CoreMIDI source (or IAC) into the real app: grading cases, Classic and Wait, zone offsets, the cadenza, hot-plug, every screen and flow, imports, the screenshot matrix, frame rate and latency. |
| Soak | `npx playwright test --project long` | 30 minutes of runs: memory and dropouts. |
| Packaged app | `KEYFALL_APP=/Applications/Keyfall.app npx playwright test` | The same suites against the installed `.dmg` build. |

Tests always run on a throwaway profile (`KEYFALL_USER_DATA`) with test hooks enabled by
`KEYFALL_TEST=1`; they never touch the owner's data.
