# Keyfall: Gameplay Screen and Attempt Grading

This file supplements `KEYFALL_BUILD_PROMPT.md`. Read both. Where they conflict, **this file wins** for the game screen, tile behavior, and grading. Everything else (Electron stack, MIDI connection, audio engine, song pipeline, Score Check) stays as written there.

---

## 1. The core idea in one paragraph

The player sits at a desk with the Nektar Impact GX49 in front of them and the Mac screen directly behind it. The bottom of the screen shows a digital GX49 that matches the physical one key for key, left to right, in the same orientation (matched, not reflected like a mirror image). Tiles fall from the top of the screen straight down onto the digital keys, exactly like Piano Tiles, except each lane belongs to one real key. When a tile touches the top edge of a digital key, the player presses that same key on the physical GX49. A longer tile means hold the key longer. The player never needs to look at their hands: the screen tells them which key, when, and for how long, and the piano sound they hear comes only from what they actually press.

---

## 2. How Piano Tiles works (the reference we are adapting)

Implement the game with these Piano Tiles conventions, translated to a real keyboard:

**Original Piano Tiles ("Don't Tap the White Tile")**
- The screen is divided into 4 vertical columns.
- Black tiles scroll from top to bottom at a constant speed. The player taps each black tile as it reaches the bottom area.
- Touching an empty (white) area is a mistake and ends the run.

**Piano Tiles 2 (the feel we want most)**
- Tiles stream down continuously, synced to a song.
- **Tap tiles:** short tiles. Hit once.
- **Long tiles:** tall tiles. Press and keep holding while the tile slides down; a fill bar climbs up the tile as the hold progresses, and the tile is complete when its top edge passes the bottom.
- **Double tiles:** two tiles side by side at the same height. Hit both at once.
- **Start tile:** the first tile sits still, labeled "Start," and the song begins when the player hits it.
- A score counter at the top, rising with every hit, plus star or crown ratings at the end.

**Our translation**

| Piano Tiles | Keyfall on the GX49 |
|---|---|
| 4 columns | 49 lanes, one per GX49 key, each lane exactly as wide as its key and sitting directly above it |
| Tap a tile with a finger | Press the matching physical key |
| Bottom of screen = tap zone | Top edge of the digital keyboard = the **strike line** |
| Long tile with fill bar | Hold tile: hold the key until the tile's top edge reaches the strike line |
| Double tile | Chord tile: several lanes at the same height, joined by a thin bridge |
| Start tile | First note waits at the strike line until the player plays it |
| Tile triggers the song's next note no matter where you tap | **No.** The pitch you hear is the key you pressed. A wrong key sounds wrong |
| Wrong tap = game over | Optional in Classic mode. Default Flow mode keeps going and records the mistake |
| Speed increases over time | Scroll speed is constant for a run so tile length always means duration |

---

## 3. Screen layout

The game runs fullscreen. From top to bottom:

1. **Top bar (about 6% of height):** song title, current measure, tempo (target BPM and practice %), live Closeness score (Section 7), combo counter, device status dot. Keep it thin and quiet.
2. **Tile highway (about 70% of height):** where tiles fall.
3. **Strike line:** a clearly visible horizontal line sitting exactly on the top edge of the digital keys. This is the only "hit now" reference the player needs.
4. **Digital GX49 (about 22% of height, full window width):**
   - All 49 keys drawn to the physical GX49's proportions: white keys equal width, black keys at their real offsets and about 60% of white-key width and height.
   - A slim left-side strip drawn like the GX49's control area: pitch and mod wheel outlines and the octave LED indicator, showing the current octave shift the app has detected. This makes octave-change prompts obvious.
   - Optional note names on keys (off, C only, all).
   - Key states: idle; **pre-glow** (faint hand-colored glow about one beat before a tile arrives); **pressed correct** (key visually depresses and lights in the hand color); **pressed wrong** (key depresses and flashes red).

Horizontal alignment is the most important requirement in this file. A tile's left and right edges must equal its key's left and right edges to the pixel at every window size. Compute key geometry once in a shared `keyboardLayout.ts` and use it for both the keyboard and the highway. Write a unit test that asserts this for every key at several window widths.

---

## 4. The tile highway in detail

**Lanes**
- Each key has a lane rising straight up from it.
- White-key lanes have a slightly lighter background track; black-key lanes are narrower, darker, and drawn on top, matching the key below.
- A faint vertical divider at every C helps the eye find octaves.
- Faint horizontal lines mark beats; stronger lines mark bar lines, with the measure number at the left edge.

**Movement**
- Tiles move down at a constant `scrollSpeed` in pixels per second during a run (adjustable between runs; default so that about 3 seconds of music is visible).
- Position is computed from the audio clock every frame: `y = strikeLineY - (noteStartTime - now) * scrollSpeed`. Never animate tiles by incrementing positions per frame.

**Tile geometry**
- Tile height = `durationSeconds * scrollSpeed`. The bottom edge is the press moment; the top edge is the release moment.
- Notes shorter than a short threshold (default: an eighth note at the current tempo) are **tap tiles**: drawn at a minimum height so they're visible, judged only on press, no hold required.
- Tied notes in the score render as one continuous hold tile.
- Right-hand and left-hand tiles use two distinct, colorblind-safe colors. Finger numbers, when the score has them, appear centered near the bottom of the tile.

**Tile types and behavior**
- **Tap tile:** on a correct press, it flashes, then shrinks and fades in about 120 ms.
- **Hold tile:** on a correct press, the tile locks to the strike line and appears to feed into the key. A fill bar climbs inside the tile in proportion to hold progress. Releasing at the right time completes it with a bright flash. Releasing early leaves the unfilled part dimmed and marks it short. Holding past the end shows a thin overrun line above the key until release.
- **Chord tile:** all its tiles share the same bottom edge and are joined by a thin translucent bridge, so the player reads them as one gesture. It counts as complete when all notes are pressed.
- **Start tile:** at the beginning (and after any pause), the first tile or chord rests on the strike line with a subtle pulse. Time starts when the player plays it. A metronome count-in is an option for those who prefer it.
- **Missed tile:** if its bottom edge passes the strike line beyond the late window with no press, it turns gray and keeps sliding down behind the keyboard, fading out.
- **Wrong key:** the pressed key flashes red, a short red "ghost" tile appears in that lane at the strike line, and the sound plays. The expected tile stays active until its window closes.

**Octave zone changes** (from `KEYFALL_BUILD_PROMPT.md` Section 8): show a banner in the highway a few seconds early, pointing to the octave LED strip: "Octave +1 at measure 34." Tiles in the next zone appear only after the shift is detected.

**Pedal:** a slim lane at the far right of the highway shows pedal-down regions as long bars. A small pedal icon at the keyboard lights when the player's pedal is down.

---

## 5. Game modes (Piano Tiles feel layered onto the existing modes)

- **Flow (default for Practice and Perform):** mistakes never stop the song. Everything is recorded and graded.
- **Classic:** true Piano Tiles rules. The first wrong key or missed tile ends the run, freezes the screen, and highlights the mistake. Good for drilling a short section.
- **Wait (Learn mode):** tiles stop at the strike line until the correct keys are pressed, then continue. Graded on pitch only, labeled as such.
- **Blind:** tiles hidden; only the keyboard and strike line show. Graded normally.

---

## 6. Recording every attempt

Every run in Flow, Classic, or Blind records a full **performance log**, independent of the live judging:

```ts
type Attempt = {
  id: string; songId: string; createdAt: string;
  mode: "flow" | "classic" | "blind";
  practiceTempoPct: number;             // e.g. 70
  section: { startMeasure: number; endMeasure: number };
  inputOffsetMs: number;                // latency calibration used
  events: PlayedNote[];                 // every key, right or wrong
  pedal: { downAt: number; upAt: number }[];
};
type PlayedNote = {
  midi: number;                         // after octave/transpose calibration
  onMs: number; offMs: number;          // relative to the start tile, latency-corrected
  velocity: number;
};
```

Save attempts to disk per song. Also allow exporting any attempt as a `.mid` file so the player can hear and compare it in other software.

---

## 7. Grading: how close was the attempt to a perfect performance

Live judging during play gives instant feedback (Perfect / Great / Good / Miss labels and combo). The **Closeness report** after the run is a separate, more careful analysis of the whole recording against the reference.

### 7.1 The reference ("perfect playing")

The reference is the verified `Song` from Score Check, rendered at the run's practice tempo: every note's ideal on-time and off-time in milliseconds. The report always shows two tempo targets: the practice tempo the player chose and the real tempo of the piece (quarter note = 80 for Mia & Sebastian's Theme).

### 7.2 Aligning the attempt to the reference

Do this after the run, not live, so early drift doesn't cascade into false errors:

1. **Global fit:** find played notes that clearly match reference notes (same pitch, onset within ±250 ms). Fit a robust linear regression (Theil–Sen or RANSAC) of played onset time against reference onset time. The slope gives the player's actual tempo relative to the target; the intercept gives a constant offset.
2. **Note matching:** after applying that fit, match the onset-sorted played notes and reference notes with a dynamic-programming sequence alignment (like Needleman–Wunsch). Costs: same pitch and close in time = match; different pitch at the same moment = **wrong note** (substitution); reference note with no counterpart = **missed note**; played note with no counterpart = **extra note**. Chords are compared as sets at the same onset.
3. Keep both the raw timing errors (against the exact reference) and the fitted errors (against the player's own steady tempo), so the report can separate "you were steady but slow" from "you rushed and dragged."

### 7.3 Sub-scores (each 0 to 100)

- **Notes (weight 40%):** correct matched notes ÷ reference notes.
- **Timing (weight 25%):** average over matched notes of `max(0, 1 - |onsetError| / 150 ms)`, using raw errors. Chords add a small penalty when their notes start more than 40 ms apart.
- **Duration (weight 20%):** average over matched notes of `max(0, 1 - |log2(heldMs / writtenMs)|)`. Holding exactly the written length scores 1; holding half or double scores 0. Tap tiles are excluded. Notes released early under the pedal are scored normally but labeled "pedal-covered" in the report.
- **Tempo (weight 15%):** half from **tempo accuracy**, `max(0, 1 - |playedBPM - targetBPM| / (0.15 × targetBPM))`, and half from **steadiness**, `max(0, 1 - residualStdMs / 120)`, where the residual is each onset's distance from the fitted line.

**Closeness = 0.40·Notes + 0.25·Timing + 0.20·Duration + 0.15·Tempo − extra-note penalty**, where each extra note costs `50 / referenceNoteCount` points, capped at 15 points. Clamp to 0–100 and show one decimal place.

**Grade bands:** S ≥ 95, A ≥ 88, B ≥ 78, C ≥ 65, D below 65. Map these to Piano Tiles-style stars or crowns on the results screen (S = 3 crowns, A = 3 stars, B = 2 stars, C = 1 star).

Put all weights, windows, and thresholds in one `grading.config.ts` and unit-test every formula with hand-built attempts: perfect, all half a beat late, steady but 10% slow, one wrong note, all notes held half length, and random extra notes.

### 7.4 The Closeness report screen

- **Headline:** the Closeness score, the grade, and the stars or crowns, with the change from the player's best and last attempt.
- **Four sub-score bars:** Notes, Timing, Duration, Tempo, each with a one-line plain explanation ("You held notes 18% shorter than written on average").
- **Piano-roll comparison (centerpiece):** time runs left to right, pitch bottom to top, with a keyboard on the left edge. Reference notes are outlined bars; the player's notes are filled bars on top. Missed notes are outlined only, wrong notes are red, extra notes are hatched. Timing offsets are visible as a gap between outline and fill. Scrollable and zoomable, with play buttons for "reference," "my attempt," and "both" (attempt panned left, reference right).
- **Tempo graph:** the player's local tempo over the run (from inter-onset intervals, smoothed) against flat lines for the practice tempo and the real tempo.
- **Timing histogram:** distribution of onset errors, showing whether the player tends to rush or drag.
- **Measure heatmap:** one cell per measure colored by its local Closeness, each clickable to start a looped Practice run of that measure.
- **Top mistakes in words:** the five costliest, written concretely, for example "Measure 12, beat 2: played E4, written F4" or "Measure 20: held D3 for 0.6 s, written 1.5 s."
- **Progress chart:** Closeness across all attempts for this song and section, with tempo % marked on each point, so the path toward 100% tempo at grade S is visible.

---

## 8. Live feedback during play (lightweight)

- A small judgment label (Perfect / Great / Good / Miss / Wrong) pops above the key that was played and fades within 300 ms.
- A combo counter in the top bar resets on a miss or wrong note.
- The live Closeness value in the top bar updates using a simple running estimate; the post-run report is authoritative.
- Keep all live feedback inside the highway near the strike line, so the player's eyes stay there.

---

## 9. Physical setup guidance (show once on first launch)

A short setup screen with an illustration: screen centered behind the keyboard at eye level, the digital keyboard spanning the screen width so its keys line up with the player's sight line to the physical keys, sustain pedal plugged into the GX49's footswitch jack, and fullscreen mode on. Then run the existing range and latency calibration.

---

## 10. Acceptance checks for this file

1. At any window size, every tile's horizontal edges match its key's edges exactly (unit test plus a visual debug overlay that outlines lanes).
2. With the IAC virtual MIDI replay script from the main prompt, a perfect replay scores 100.0 Closeness and grade S.
3. A replay shifted 100 ms late scores about 33 on Timing and near 100 on Tempo steadiness.
4. A replay at 90% speed shows tempo accuracy about 33, steadiness near 100, and the report says "steady but slow."
5. Classic mode ends on the first wrong key, Flow mode does not.
6. Wrong keys always sound, and no tile ever produces sound by itself in Flow, Classic, or Blind.
7. Each attempt is saved, appears on the progress chart, and exports as a `.mid` file that plays back identically.

Build this as part of Milestones 5 and 6 in `KEYFALL_BUILD_PROMPT.md`. When done, stop and tell me what to test on the GX49.
