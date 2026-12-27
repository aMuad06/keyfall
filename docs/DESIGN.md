# Keyfall design direction

Chosen with the ui-ux-pro-max skill (`.claude/skills/ui-ux-pro-max`). Its whole-product
`--design-system` query returned a landing-page pattern with a light, "vibrant" palette, which
doesn't fit. Narrower domain queries converged on:

- **Style:** Dark Mode + Minimalism (the skill's pairing for focused tool apps: IDEs, practice apps).
  Calm, high contrast, no glassmorphism, no decorative gradients, no emoji. The game canvas is
  the product; chrome recedes.
- **Palette:** night-indigo surfaces (adapted from the skill's Music / Sleep night palettes), with
  warm amber `#F2B544` as the single action colour and muted purple `#262041` for quiet emphasis.
  This nods to La La Land's palette without leaning on it.
- **Hands:** Okabe-Ito sky blue `#56B4E9` (right) and orange `#E69F00` (left), a colorblind-safe
  pair. Wrong notes use a desaturated red `#C8424C` *plus* a non-colour cue (shape/flash), because
  red and orange can be confused under protanopia. "Folded (not authentic)" notes use `#8F86B3`.
- **Type:** the macOS system font (SF Pro). Native-feeling, already on disk, excellent at
  distance. Base 16px; nothing under 13px; tabular numerals for counters. (The skill suggested
  Lexend for readability; it can be bundled later if wanted, which would mean adding a dependency.)
- **Distance:** sized for ~60 cm viewing. Status bar text 15–16px, measure/tempo counters larger.
- **Motion:** 150–250 ms UI transitions; `prefers-reduced-motion` respected globally. Nothing
  animated in chrome during play. Magic UI only on: device-connected card, results screen, a
  subtle hit accent.
- **Checklist (from the skill):** visible focus rings, keyboard-reachable everything, 4.5:1
  minimum contrast (we're at 7:1+ for body text), SVG icons (Lucide), cursor-pointer on clickables.

All tokens live in `src/index.css`. Components use semantic tokens, never raw hex.

## Themes (Milestone 9)

Five colour themes, chosen in Settings → Appearance and stored with the other settings. Each one
is a `[data-theme]` block in `src/index.css` that sets the same tokens: surfaces, text, accents,
`--ink`/`--shade` (RGB triplets for overlays: `bg-ink/5` is "a little foreground"), and the game
colours (`--hand-right/left`, `--note-wrong/folded/missed`, `--hit-line`, `--highway`,
`--key-bed`, the judgment label colours). The canvas can't read CSS, so `src/theme/palette.ts`
copies the values into `P` whenever the theme or hand colours change; renderers read `P` each
frame (no React state).

| Theme | Surfaces | Action | Hands (R / L) |
|---|---|---|---|
| Night (default) | night indigo `#0b0d1a` | amber `#F2B544` | `#56B4E9` / `#E69F00` |
| Sakura Matcha (light) | warm cream `#FFF7F1`, petal `#FFE3EE` | petal pink `#F5A7C1`; matcha `#BFE7C8` / `#5E9E6F` | matcha `#3d8a56` / pink `#df5f95` |
| Emerald Ink | emerald `#064E3B` | champagne `#F8E7C9` | `#9dd3f7` / `#f4b860` |
| Butter Iris | royal iris `#3A0CA3` on `#160640` | butter yellow `#FFF275` | `#fff275` / `#7fd6ff` |
| Dragonfruit Night | night violet `#1E1033` | dragonfruit `#FF4696` | `#5cd0f0` / `#ffb54d` |

The user offered "Butter Yellow with Royal Iris, or Dragonfruit with Night Violet" as the third
scheme; both are built, as separate themes. Hand colours can be overridden in any theme:
colour-blind safe (Okabe-Ito blue/orange) or swapped. Reduce motion (Settings or the system
setting) stops the start-tile pulse, rising labels and hit rings, and UI transitions.

Sakura is the only light theme. The highway stays a pale cream there, and tile highlights that
are white on dark themes use the theme's dark ink instead.

**Magic UI accents** (CSS only, no animation library): a slow shine border on the device card
while connected, a count-up on the results screen's Closeness, and a thin ring on Perfect/Great
hits at the strike line. None of them animate in the chrome during play.

## Game screen (Milestones 5–6)

One canvas holds the highway, the strike line, the keyboard, the GX49 control strip (wheels, octave LEDs, pedal icon) and the pedal lane.
`stageLayout()` in `src/game/keyboard-layout.ts` computes the key rectangles once; lanes and tiles use those exact rectangles, which a unit test
checks at eight window sizes (the debug overlay, toggled with the backquote key, outlines every lane). Tile positions are computed from the clock every frame.
Hands: right `#56b4e9`, left `#e69f00`. Wrong: `#c8424c` plus a ✕ on the key. Notes outside the current range: dashed `#8f86b3` chips at the edge, not scored.
Grading weights, windows and thresholds live in `src/grading/grading.config.ts`.

## Range zones (Milestone 7)

`src/songs/zones.ts`. The GX49's window moves in whole octaves (lowest key = 36 + 12·setting), so a run is split into zones by a small
Viterbi pass over note onsets: leaving a note off the keys costs 3, each octave press costs 4 (plus 6 when the gap before it is under a
beat). A stray note is cheaper than two changes inside a phrase; changes land halfway through the widest gap (a rest or held note).
Notes are never transposed: out-of-zone notes stay dashed edge chips and aren't scored. On the highway a dashed amber line marks
each change, a pill counts down to it, and tiles above the line already sit on the physical key they'll be played on (lane = midi −
zone lowest). The octave LEDs light the setting the music needs, with a red ring on the keyboard's detected setting when they differ.
The range tracker accepts a note that fits an expected zone as the octave change itself, so play never stops for re-calibration.

## Learning Path

Home screen for a song (`src/app/learn/`). Parts on a timeline sized by length, five stage dots each (Listen, RH, LH, Together, Memory),
octave setting, review status, trouble-spot badge. One amber Continue button; any part and any stage can be opened directly. Part
detail: score crop (from the OMR measure boxes), stages with best Closeness, the tempo ladder as a row of steps, trouble spots with
Drill buttons, review date, and a coaching card written only from score facts. Before every step a pre-run card says what to do,
what passes and which octave to set; after it, the existing report (or a small overlay for Listen/Wait) leads with the stage result.
Calm: a pass gets a short fade/zoom accent, nothing more. Free Practice keeps the old mode/section setup.

Engine: `src/learning/` (pure, unit-tested). All thresholds in `learning.config.ts`. Progress and the edited plan persist in
`userData/learning/<song>.json`; Learning Path attempts are ordinary Attempts tagged with `step`, so they count in the progress chart.
One-hand stages show the other hand as faint outlines (or hidden), and can let a soft FM voice (`src/audio/accompaniment.ts`)
play it: off by default, one-hand stages only, never graded.

## Brand (v1.0.0)

- **Mark:** a falling amber tile meets a white key at a glowing strike line, on a night-blue rounded square: the whole game in one picture. No text in the icon.
- **Sizes:** `assets/brand/logo.svg` (128 px and up) and `logo-small.svg` (a 16-unit pixel grid for 16 and 32 px, crisp edges). The app's `<Logo>` picks between them by size.
- **Also:** `logo-wordmark.svg`, `logo-mono.svg` (black template for the macOS menu bar), and `dmg-background.svg` (light, because Finder labels are black).
- **Colours:** night `#1c2142 → #0b0d1a`, tile amber `#f2b544`, strike line `#ffdb90`, key `#f6f2e8`.
- **Renders:** `docs/brand/` (16, 32, 128, 512, 1024). `build/icon.icns` is built with iconutil from these.
