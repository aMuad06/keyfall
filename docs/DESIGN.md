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

## Game screen (Milestones 5–6)

One canvas holds the highway, the strike line, the keyboard, the GX49 control strip (wheels, octave LEDs, pedal icon) and the pedal lane.
`stageLayout()` in `src/game/keyboard-layout.ts` computes the key rectangles once; lanes and tiles use those exact rectangles, which a unit test
checks at eight window sizes (the debug overlay, toggled with the backquote key, outlines every lane). Tile positions are computed from the clock every frame.
Hands: right `#56b4e9`, left `#e69f00`. Wrong: `#c8424c` plus a ✕ on the key. Notes outside the current range: dashed `#8f86b3` chips at the edge, not scored.
Grading weights, windows and thresholds live in `src/grading/grading.config.ts`.
