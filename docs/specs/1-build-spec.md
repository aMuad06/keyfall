# Build Prompt: "Keyfall", a falling-notes piano trainer for macOS

Paste this whole file into Claude Code at the root of an empty repo (or save it as `PROMPT.md` and tell Claude Code to read it). Work through the milestones in order. Do not skip the verification steps.

---

## 1. What we are building

A native-feeling macOS desktop app that connects to a **Nektar Impact GX49** USB MIDI keyboard, shows a 1:1 mirror of its 49 keys on screen, and drops notes toward that keyboard like Piano Tiles / Synthesia / Guitar Hero. Each falling bar tells the player **which key**, **when to press it**, and **how long to hold it** (bar length = note duration).

The first song is **"Mia & Sebastian's Theme" from La La Land** (Justin Hurwitz, transcription by Joachim Valente, pianounchained.com). The sheet music PDF is in the repo at `assets/songs/mia-sebastian/source.pdf`.

The goal is real skill transfer. After enough practice, the player should be able to play this piece correctly on any piano or MIDI setup. That means:

- Every note the player presses produces sound immediately through the app's piano engine. The app never plays the song's notes for the player while they are playing. Wrong notes are audible as wrong notes.
- Pitch, onset timing, and hold duration are judged against the score, not loosely.
- The written score is the source of truth. No simplification unless the player chooses a difficulty that explicitly does so.

The longer-term goal: anyone can import sheet music (PDF, MusicXML, or MIDI) and the app generates a playable chart automatically. Build the import pipeline generically from day one even though v1 ships with one song.

---

## 2. Tech stack (decided, with reasons)

- **Electron + Vite + React + TypeScript.** Electron is required because it ships Chromium, which supports the Web MIDI API natively. Do **not** use Tauri: on macOS Tauri renders in WKWebView, which has no Web MIDI, so we would need a Rust MIDI bridge for no benefit.
- **Tailwind CSS + shadcn/ui** for app chrome (menus, dialogs, settings, song library).
- **Magic UI** for a small number of motion accents (see Section 3 for limits).
- **Rendering of the note highway and keyboard:** a single `<canvas>` (2D context, or PixiJS if 2D canvas can't hold 120fps with many notes). Do not render falling notes as React DOM elements.
- **Audio:** Web Audio API via **Tone.js** `Sampler` with a multi-velocity sampled acoustic grand piano (Salamander Grand Piano samples, bundled locally in `assets/samples/`, not fetched from a CDN at runtime). `AudioContext` with `latencyHint: "interactive"`.
- **Score parsing:** MusicXML as the canonical import format. Use `@tonejs/midi` for MIDI files. For MusicXML, write a parser (or use an established library) that preserves measures, ties, voices, staves, tempo, time signature, ottava (8va) markings, pedal markings, and fingerings if present.
- **Score display for verification:** OpenSheetMusicDisplay (OSMD) to render the parsed MusicXML so it can be compared visually against the PDF.
- **Packaging:** electron-builder, producing a signed-if-possible `.dmg` for Apple Silicon and Intel (universal build).
- **State:** Zustand. **Persistence:** a JSON store in the app's userData directory (settings, per-song progress, calibration).
- **Tests:** Vitest for logic (parsing, judging, range mapping), Playwright for Electron smoke tests.

---

## 3. UI and design system

Use these three repos:

1. `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git` is a Claude Code skill. Install it per its README before writing any UI, and consult it for palette, typography, spacing, and component choices. Ask it for a direction suited to a dark, focused music-practice app.
2. `https://github.com/shadcn-ui/ui.git`: install shadcn/ui via its CLI into the Vite + React renderer. Use its components for all standard UI.
3. `https://github.com/magicuidesign/magicui.git`: use sparingly. Good candidates: the "connected" state of the device card, the results screen after a run, and a subtle accent on hit feedback. Nothing animated should compete with the note highway during play.

Design direction:

- Dark theme by default, high contrast, calm. The game screen is the product; chrome should recede.
- The aesthetic can nod to La La Land's palette (deep night blue, warm amber, muted purple) without becoming a themed costume. Song-specific theming is a per-song optional accent, not the app's identity.
- It should look like a carefully made indie app, not a template. No gratuitous gradients, glassmorphism stacks, or emoji.
- Everything readable from about 60 cm away, since the player's eyes are on the screen and hands on the keyboard.
- Full keyboard and MIDI control of the app during practice so the player never needs the mouse mid-session (see Section 5.4).

---

## 4. Hardware model: Nektar Impact GX49

Build a `devices/gx49.ts` profile. Facts to encode (verified from Nektar's specs and user guide):

- 49 full-size, velocity-sensitive, semi-weighted keys (4 octaves, C to C).
- Octave buttons shift the range from -3 to +4 octaves; their LEDs change color by shift amount. Transpose buttons shift by semitones (up to ±12). The MkIII revision moves transpose to a secondary function of the octave buttons.
- 4 velocity curves plus 3 fixed-velocity settings, chosen in the keyboard's Setup menu.
- Pitch bend wheel, modulation wheel, one assignable knob, and transport buttons that can send MIDI messages.
- 1/4" footswitch input, used as sustain (CC 64) by default.
- USB class-compliant and bus-powered. No driver needed on macOS. Default output on the global MIDI channel (channel 1 unless changed in Setup).
- In Nektar DAW Integration mode the transport buttons talk to DAWs; in generic mode they send MIDI. Do not hardcode their CC numbers. Use MIDI Learn (Section 5.4).

Because of octave and transpose buttons, the physical key the player presses and the MIDI note number that arrives are not fixed. The app must always know the current mapping (Section 5.3).

Also create a generic `devices/generic.ts` profile (configurable key count and lowest note) so other keyboards work later. Device profiles live behind one interface: `{ id, displayName, portNameMatchers, keyCount, defaultLowestNote, hasSustainInput, controls }`.

---

## 5. MIDI connection

### 5.1 Permissions and access

- In the Electron main process, use `session.setPermissionRequestHandler` and `setPermissionCheckHandler` to grant `midi` (not `midiSysex`, which we don't need) to the app's own renderer origin only.
- In the renderer, call `navigator.requestMIDIAccess({ sysex: false })`.

### 5.2 Device detection and connection flow

- On launch, enumerate `midiAccess.inputs`. Match port names case-insensitively against the GX49 profile (`/impact\s*gx\s*49/i`, plus `/nektar/i` as a fallback). If the keyboard exposes more than one port, prefer the one that sends note messages and confirm by listening.
- Listen to `midiAccess.onstatechange` for hot-plug. Connect and disconnect without a restart, and pause a running song immediately on disconnect.
- First-run connection screen (shadcn Card): shows detected devices, connection status, and a live "press any key" indicator that lights the matching on-screen key. If nothing is found, show concrete troubleshooting: check the USB cable, try another port, avoid unpowered hubs, quit other apps that may hold the port exclusively, and open Audio MIDI Setup to confirm macOS sees the device.
- Allow manual port selection when auto-detect is wrong.

### 5.3 Calibration (range and offsets)

- **Range calibration:** ask the player to press the lowest key on the GX49. That note number becomes `lowestNote`; the on-screen keyboard spans `lowestNote` to `lowestNote + 48`. Re-run automatically if notes arrive outside the expected range (the player pressed an octave or transpose button), and show a non-blocking toast: "Keyboard range changed. Press your lowest key to re-sync."
- Store the GX49's factory-default lowest note as the profile default but never rely on it without calibration.
- **Latency calibration:** a tap-along screen with a metronome click. The player taps a key on each beat for 16 beats; compute the median offset and store it as `inputOffsetMs`. Also allow a manual audio output offset slider. All judging uses the corrected times.

### 5.4 Controlling the app from the keyboard

- MIDI Learn screen: the player assigns physical controls (transport buttons, knob, footswitch) to app actions: play/pause, restart section, toggle loop, slow down, speed up, toggle wait mode.
- Spacebar, arrow keys, and `R` also work on the computer keyboard.
- Sustain pedal (CC 64) is always passed through to the piano engine. It is never captured as an app control.

### 5.5 Message handling

- Parse note on, note off (including note on with velocity 0), CC 64, pitch bend, and mod wheel.
- Timestamps: use `event.timeStamp` from the MIDI event (high-resolution, same clock as `performance.now()`) rather than the time the handler runs.
- Route every incoming note to the audio engine first, synchronously, before any game logic, to minimize latency.

---

## 6. Audio engine

- Acoustic grand piano sampler, multiple velocity layers, natural release tails. Velocity from the GX49 maps to sample layer and gain.
- Sustain pedal behavior must match a real piano: notes released while the pedal is down keep sounding until the pedal lifts.
- Pitch bend and mod wheel are ignored by default (a real piano has neither). A setting can enable them.
- No auto-playback of the song during Play mode. Optional quiet "guide tone" is off by default and only available in Learn mode.
- Metronome: separate click voice, accented downbeat, follows the song's meter.
- Master, piano, and metronome volume sliders.
- Target: under 15 ms from key press to sound on Apple Silicon. Measure and log it in a debug overlay.

---

## 7. Song data pipeline

### 7.1 Canonical internal format

```ts
type Song = {
  id: string; title: string; composer: string; arranger?: string;
  source: { kind: "pdf" | "musicxml" | "midi"; file: string };
  timeSignature: [number, number];      // e.g. [3, 4]
  tempoMap: { beat: number; bpm: number }[];
  keySignature: string;
  measures: { index: number; startBeat: number }[];
  notes: Note[];
  pedal: { startBeat: number; endBeat: number }[];
  sections: { name: string; startMeasure: number; endMeasure: number }[];
};
type Note = {
  id: string; midi: number;             // concert pitch after ottava applied
  startBeat: number; durationBeats: number;
  hand: "L" | "R";                      // from staff: treble = R, bass = L, overridable
  voice: number; measure: number;
  finger?: 1 | 2 | 3 | 4 | 5;
  tiedFrom?: string;                    // tied notes merge into one held bar
  ornament?: "trill" | "mordent" | "turn" | "grace";
  velocityHint?: number;                // from dynamics, for display only
};
```

Store beats, not seconds, so tempo changes and practice speed scaling work cleanly.

### 7.2 Getting Mia & Sebastian's Theme into that format

The PDF's text layer is unusable (it is engraved glyphs, not text), so the notes must come from optical music recognition or from a clean digital source. Do this in order:

1. Check `assets/songs/mia-sebastian/` for a `.mxl`, `.musicxml`, or `.mid` file. If one exists, use it and skip OMR.
2. Otherwise run **Audiveris** (open-source OMR, CLI) on the PDF to produce MusicXML. Add a script `scripts/omr.sh` that does this, so the same path works for future songs.
3. Parse the MusicXML into the `Song` format.
4. **Verification step (mandatory):** build a dev-only "Score Check" screen that shows the PDF page on the left and the OSMD rendering of the parsed MusicXML on the right, measure-synced, with a playback button. OMR makes mistakes with accidentals, ties, 8va brackets, and rhythms in dense passages. Write a `corrections.json` patch format (add, remove, or change note by measure and beat) so fixes are tracked and reproducible rather than hand-edited into the generated file.
5. Ask me to review the Score Check screen measure by measure before treating the chart as final.

Known facts about this transcription to sanity-check the parse: quarter note = 80, time signature 3/4, piano (grand staff), measure numbers run to about 38, and the closing measures use 8va passages and ornament markings. Apply ottava shifts to pitch so `midi` values are what actually sounds.

### 7.3 General import (build the pipeline, expose it in the UI)

- Import button accepts PDF (runs OMR), MusicXML, or MIDI.
- Every import goes through the same Score Check screen before it appears in the library, with a "looks right" confirmation.
- Imported MIDI files with one track: split hands by a pitch threshold the user can adjust.

---

## 8. Fitting a piano score onto 49 keys

A full piano piece can span more than the GX49's 4 octaves at any one octave setting. Handle this explicitly:

- On load, compute the song's pitch range per section.
- If a section fits in 49 keys, choose the octave shift that centers it and tell the player which octave button setting to use ("Set octave to +1: LED shows X"), then confirm via calibration.
- If the song exceeds 49 keys, split it into **range zones**. Before a zone change, show a countdown banner telling the player to press octave up or down at a specific rest or long-held note, and verify the shift happened by watching incoming note numbers.
- **Never silently transpose individual notes into range.** That would teach the wrong music. The only allowed fallback, shown clearly labeled as "Folded (not authentic)", is a user-enabled option that octave-folds out-of-range notes and marks them in a different color.

---

## 9. Game screen

Layout, top to bottom:

1. **Thin status bar:** song title, section name, measure counter, tempo (with practice %), accuracy, combo, and device status dot.
2. **Note highway:** vertical lanes aligned exactly to the on-screen keys below. Notes fall downward toward the keyboard. Each note is a rounded bar whose width matches its key (narrower for black keys, offset to sit over the black key) and whose length equals its duration at the current scroll speed. Right hand and left hand use two distinct colors, both colorblind-safe, with an optional pattern difference. Tied notes render as one continuous bar. Faint horizontal lines mark beats; stronger lines mark bar lines with measure numbers. An upcoming-chord highlight shows notes that must be struck together.
3. **Hit line:** the boundary between highway and keyboard. A note's leading edge reaching the hit line is the moment to press; its trailing edge reaching it is the moment to release.
4. **Keyboard mirror:** all 49 keys drawn to scale with the GX49 layout, labeled with note names (toggleable: none / C only / all), with optional finger numbers on upcoming notes. Keys depress and light up when the player presses them. Correct presses glow in the hand color; wrong presses flash a neutral red. Held notes show a fill meter rising as the hold progresses.

Rendering requirements:

- One `requestAnimationFrame` loop driven by the audio clock (`Tone.now()` or `audioContext.currentTime`), not by frame count, so visuals never drift from the beat.
- Steady 60 fps minimum, 120 fps on ProMotion displays.
- Scroll speed (look-ahead time) adjustable from 1.5 s to 6 s.
- A small sustain pedal indicator showing when the score wants the pedal down and whether the player's pedal is down.

---

## 10. Modes

1. **Listen:** the app plays the song with the highway moving and keys lighting up, so the player can learn how it should sound. The only mode with automatic playback.
2. **Learn (wait mode):** the song stops at each note or chord and waits until the player presses exactly the right keys, then continues. Hold length is shown but not enforced. Hands: right only, left only, or both. When one hand is selected, the other can optionally be played by the app softly.
3. **Practice:** real time, with tempo from 40% to 100% in 5% steps, A–B section looping (by measure), and an auto-speed-up option (+5% after a clean loop at 95%+ accuracy, up to the target tempo).
4. **Perform:** full song at 100% tempo, no looping, no guides beyond the highway. Scored and saved to history. A "Blind" toggle hides the highway for the last stage of memorization, judging against the score while showing only the keyboard.

---

## 11. Judging and scoring

Use these defaults, all configurable:

- **Onset windows** (after latency correction): Perfect ±35 ms, Great ±70 ms, Good ±110 ms, otherwise Miss. Scale windows inversely with practice tempo so 50% tempo isn't harder.
- **Pitch:** exact MIDI note. A wrong note counts as an error and is recorded with what was played versus what was expected.
- **Hold:** release judged against the written end. Within ±15% of the duration (minimum ±80 ms) counts as correct. Early release and over-hold are tracked separately. If the score has pedal down at that point, an early key release is still logged but flagged as "pedal-covered," because on a real piano the note would keep sounding.
- **Chords:** all chord notes must start within the Good window of each other and of the target.
- **Extra notes:** a press that matches no expected note counts as an extra-note error.
- **Velocity:** shown on hit as a small loudness readout compared with the written dynamic, never scored by default.
- **Ornaments:** trills and grace notes accept any correct alternation within the written span in Practice; Perform mode can require the written note count.

Results screen after each run: overall accuracy, timing histogram (early/late tendency), per-measure heatmap of errors, worst three measures with a one-click "loop this" button, and comparison with the player's best run.

---

## 12. Teaching layer

The app should explain how to play, not just test. Include:

- A song intro panel: tempo, meter, key, character ("gentle, rubato-free in this chart, waltz feel"), and how to set the GX49 (velocity curve recommendation, octave setting, sustain pedal plugged in).
- **Recommended GX49 settings for this song:** sustain footswitch connected, one of the dynamic velocity curves (not a fixed-velocity setting), pitch bend and mod wheel untouched, transpose at 0. Tell the player how to reach the Setup menu on the keyboard to check the velocity curve and global channel.
- Per-section coaching cards that list the measures, what the hands do, tricky spots (hand position shifts, wide left-hand intervals, octave zone changes), and finger numbers when the score provides them.
- A suggested learning path: Listen once, Learn right hand by section, Learn left hand by section, hands together in Learn mode, Practice at 60%, raise tempo, Perform, Blind Perform.
- Progress tracking per section with "mastered" defined as three consecutive Perform-quality runs at 100% tempo with 95%+ accuracy.

---

## 13. Settings

Device (port, calibration, latency), audio (volumes, sample quality, pedal behavior, wheel passthrough), display (note labels, finger numbers, hand colors, scroll speed, colorblind palette, reduce motion), judging (window sizes, hold strictness, ornament strictness), MIDI Learn mappings. Everything persists.

---

## 14. Project structure

```
/electron        main process, permissions, window, menus
/src
  /app           routes: Connect, Library, SongIntro, Play, Results, Settings, ScoreCheck
  /components    shadcn + custom UI
  /game          clock, highway renderer, keyboard renderer, judge, modes
  /midi          access, device matching, calibration, learn, message parsing
  /audio         sampler, pedal logic, metronome
  /songs         parsers (musicxml, midi), corrections, range zoning
  /devices       gx49.ts, generic.ts
  /store         zustand stores + persistence
/assets
  /samples       piano samples
  /songs/mia-sebastian   source.pdf, parsed.musicxml, corrections.json, song.json
/scripts         omr.sh, build helpers
/tests
```

---

## 15. Milestones (with acceptance criteria)

1. **Scaffold:** Electron + Vite + React + TS + Tailwind + shadcn running; ui-ux-pro-max skill installed and a design direction chosen. *Done when:* the app opens a styled empty window via `npm run dev`.
2. **MIDI + sound:** device detection, connection screen, range calibration, piano sampler with pedal. *Done when:* plugging in the GX49 is detected without restart, every key sounds with correct pitch and velocity, the pedal sustains, and the on-screen keyboard lights the right key.
3. **Latency:** tap-along calibration and debug overlay. *Done when:* key-to-sound latency is logged and under target.
4. **Song pipeline:** MusicXML/MIDI parsing, OMR script, Score Check screen, corrections patching. *Done when:* Mia & Sebastian's Theme renders in OSMD next to the PDF and I have confirmed it measure by measure.
5. **Highway:** canvas renderer synced to the audio clock, in Listen mode. *Done when:* the song plays back with bars landing exactly as the matching notes sound.
6. **Judge + modes:** Learn, Practice, Perform with scoring. *Done when:* unit tests cover onset windows, holds, chords, wrong notes, pedal-covered releases, and tempo-scaled windows, and a full run produces a results screen.
7. **Range zones + coaching:** octave-zone handling, song intro, coaching cards, progress tracking.
8. **Import UI:** import PDF/MusicXML/MIDI through Score Check into the library.
9. **Polish + package:** Magic UI accents, settings complete, universal `.dmg`.

After each milestone, stop, summarize what changed, and tell me exactly what to test with the keyboard.

---

## 16. Testing without the keyboard

- Use the macOS **IAC Driver** (Audio MIDI Setup, enable the IAC bus) as a virtual MIDI input so the game can be driven by a script in tests and during development.
- Add a dev-only on-screen "virtual keyboard" that injects MIDI events through the same code path as real input.
- Write a script that replays a `Song` as MIDI into the IAC bus with configurable timing errors, to test the judge end to end.

---

## 17. Non-goals for v1

No accounts, cloud sync, or online leaderboards. No multiplayer. No support for Windows or Linux builds (keep the code portable, but only package for macOS). No auto-generated arrangements or difficulty reductions of the score.

---

## 18. Ground rules

- Ask before adding a dependency not listed here.
- Never fabricate notes to "fill in" an unclear OMR result; flag the measure in Score Check instead.
- Keep the game loop free of React state updates per frame.
- Commit after each milestone with a clear message.
