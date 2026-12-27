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
