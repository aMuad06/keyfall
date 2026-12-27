# Decisions

Choices made on the owner's behalf during the build, newest last. One or two lines each: what, why.

## Milestone 9

- **Third colour scheme built as two themes (Butter Iris, Dragonfruit Night).** The request offered either; both are cheap to keep and the picker has room.
- **Master volume moved to the whole output (Tone destination); piano volume is its own setting.** The spec lists master, piano and metronome separately; previously "master" only changed the piano.
- **Pitch bend implemented by detuning Tone.Sampler's private voices.** Tone has no public per-voice detune; the code fails quietly if Tone's internals change. Off by default (spec §6).
- **Ornament leniency = ornament notes drawn but not judged.** The simplest reading of "ornament strictness" that can't produce unfair misses.

## v1.0.0 run

- **Software octave shifting is the default; manual octave buttons remain a setting.** The owner keeps the GX49 at one octave. Offsets switch at each range zone's start (mid-gap before its first onset); a held key keeps the offset it was pressed with so its release matches.
- **Zone planning keeps its button-press costs in software mode.** Fewer shifts also means the on-screen keyboard jumps less, so the same plan is good for both modes.
- **Real-MIDI tests use a virtual CoreMIDI source ("Keyfall Replay") when the IAC bus is offline.** IAC can only be enabled by hand in Audio MIDI Setup; a virtual source reaches the app through the same Web MIDI input. The script prints the IAC steps and prefers IAC when it is online.
- **Test hooks in packaged builds only with `KEYFALL_TEST=1`, and tests always run on a throwaway profile (`KEYFALL_USER_DATA`).** Lets integration and E2E tests drive the real `.dmg` app without ever touching the owner's progress.
- **Measure numbering: internal = 1-based position in the parsed file; UI = printed number.** Corrections, parts, attempts and progress keep positions (stable). The unmetered cadenza is printed m. 36–38 but charted as 11 segments, shown as "36·1"…"38·2". The two flags previously called "36 and 46" are m. 36·1 and m. 38·2.
- **`scripts/package.json` sets `"type": "module"`.** Lets `node scripts/replay.ts` run with Node's built-in type stripping, without a TS runner dependency.
- **Score second pass: no note changed.** Every measure matched the print, or the existing corrections. The two doubtful readings (m. 36·1 E vs E♯, m. 38·2 F vs F♯) stay as charted, each with a one-note alternative in `corrections.json` that applies only if chosen in the Review queue.
- **Approval needs every flag decided; ticking each measure is optional.** The second pass already covered every measure, and the queue is the part that needs the owner's ear. Before this, the bundled song could never be approved: flags are permanent ops, and approval required zero flags.
- **Changing a flag decision clears the approval.** The chart changed, so the saved `song.json` no longer matches it.
- **The automatic accidental check reads the MusicXML only.** The hand-transcribed cadenza is written as sounding pitches, so written-pitch questions there come from the visual pass.
- **Linter is oxlint, not ESLint.** typescript-eslint needs TypeScript's JS API, and TypeScript 7 (the native compiler this project uses) has none, so npm refuses the install. oxlint parses TS and React itself. It runs the correctness category as errors and suspicious as warnings, and `--deny-warnings` makes any finding fail.
- **React Compiler rules are off (refs, purity, set-state-in-effect and the memo/effect dependency variants).** Keyfall doesn't use the React Compiler, and the game screen reads refs during render on purpose to keep per-frame state out of React. The standard hooks rules (rules-of-hooks, exhaustive-deps) stay on. No inline ignores were added.
- **Hot-plug: losing the keyboard mid-run pauses at the next tile.** On reconnect a toast says to play that tile. This reuses the existing pause, which already waits at the next tile, so nothing is judged while the keyboard is gone.
- **Help opens with `?` or the status-bar icon.** Every error message comes from one catalogue (`src/lib/errors.ts`), so Help → Troubleshooting and the in-app messages always match.
- **Test fixtures are my own encodings of public-domain music.** Ode to Joy (Beethoven, 1824) as MusicXML; a MIDI file and a PDF are generated from it (`scripts/make-score-pdf.cjs` engraves with OSMD). Nothing is downloaded, so there are no licence questions and the tests don't need a network.
- **The replay planner never presses a key that's already down.** A physical key can't be struck twice without a release. Wrong and extra notes move to a free neighbouring key, or the extra is left out. Otherwise the "counted correctly" test compared against an impossible performance.
- **Integration tests calibrate the way a player does.** Re-sync, then press the lowest key over MIDI, rather than setting state directly. That caught a real ordering trap: the range tracker reads the saved lowest key only at start-up.
- **No menu-bar (tray) item.** The monochrome menu-bar mark is delivered (`assets/brand/logo-mono.svg`, `build/trayTemplate*.png`), but Keyfall has nothing useful to put in the menu bar yet. An empty tray icon would just be clutter. Noted in `docs/future.md`.
- **The DMG background is light.** Finder draws the icon labels in black, so they would be unreadable on the dark brand colours.
- **Song files written by the app get `schemaVersion: 1`** (`review.json`, `parts.json`, `meta.json`, `import.json`). Readers ignore the extra field, so older builds still read them.
- **Reset has two scopes.** "Progress" clears attempts, Learning Path progress and Score Check reviews; "Everything" also clears settings and calibration. Both back up first, and both need RESET typed in.
- **The IAC bus is offline on this Mac and was left that way.** Turning it on is a manual Audio MIDI Setup step. Tests and the replay script use a virtual CoreMIDI source, which reaches the app through the same Web MIDI path, and prefer IAC whenever it is online.
- **Soak and frame-rate figures come from the built app on this Mac.** Playwright launches Electron itself, so the packaged-app smoke run covers launching, data and real MIDI; the 30-minute soak runs once on the built app.
- **The latency budget (15 ms) applies to Keyfall's own path; the output device's latency is reported separately.** From MIDI event to audio handed to CoreAudio measures 0.4 ms handling plus a 2.7 ms buffer, about 3 ms. On the MacBook Pro speakers, CoreAudio reports 24 ms of device latency (their speaker DSP), for about 25 ms in total. No app setting can reduce that; wired headphones or an audio interface can. Settings → Timing compensates visually for whatever device is in use.
- **The frame-rate check adapts to the display.** It requires 60 fps on a 60 Hz display and 110+ on a 120 Hz (ProMotion) one. The test display here runs at 60 Hz.
- **LP E2E follows the player's path.** Graded Learning Path steps end on the Report (by design), so the spec presses Enter there for "Next step" instead of expecting a step-result panel on the game screen.
- **RtMidi abort in the test runner.** Opening the virtual "Keyfall Replay" source straight after a previous run once aborted the Playwright worker (uncaught RtMidiError, a native abort that JS can't catch). Rerunning after 5 s passed. This is test-side only; the app's MIDI goes through Web MIDI.
- **Soak result (installed v1.0.0, 30 min, 175 runs).** 0 dropouts. The JS heap saws between 15 and 25 MB with GC and doesn't trend up; renderer RSS settled at ~350 MB and main at ~160 MB, both lower at the end than at the 10-minute baseline. The assertion compares end against a post-warm-up baseline, so a single sample at the top of a GC cycle doesn't count as growth.
