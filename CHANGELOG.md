# Changelog

## 1.0.0 (2026-12-27)

First complete release.

### Playing
- Falling-tile highway lined up with the Nektar Impact GX49. Modes: Listen, Wait, Flow, Classic and Memory.
- **Software octave shifting** (default): the keyboard stays put, and Keyfall shifts each passage's 49 keys automatically. A brief banner marks each shift, and an 88-key minimap above the highway shows where you are. Manual octave buttons remain a setting.
- Hot-plug: unplugging mid-run pauses at the next tile; plugging back in and playing it carries on.
- Keyboard and MIDI-learned controls on every practice screen.

### Learning
- Learning Path: parts, an 8-stage ladder (Listen → hands separately → together → memory), a tempo ladder, spot drills, linking, spaced review and timed sessions.
- Reports: Closeness from four sub-scores (Notes, Timing, Duration, Tempo), per-measure heatmap, playback of your take, the score or both, and `.mid` export.

### Songs
- Mia & Sebastian's Theme (arr. Joachim Valente), checked against the print in a second pass (`docs/score-review.md`).
- **Review queue** in Score Check: walk only the flagged measures, play each reading and its alternative, then Approve or Use alternative, then Approve chart. A "Chart not yet approved" badge shows until then.
- Automatic chart checks: durations, ties, accidental carry, ottava, hand spans.
- Import PDF (via Audiveris), MusicXML and MIDI. Every import opens in Score Check first.
- Printed measure numbers everywhere; the cadenza's segments read 36·1 to 38·2.

### App
- Five themes (Night, Sakura Matcha, Emerald Ink, Butter Iris, Dragonfruit Night), colour-blind hand colours, reduce motion.
- New logo and icon (a falling tile meeting a key at the strike line), DMG background, About panel.
- Help screen: desk setup, tiles, modes, Learning Path, grading, shortcuts and MIDI Learn, troubleshooting.
- Plain error messages, each with a next step: no keyboard, port busy, missing samples, corrupt save, failed import, missing Audiveris.
- Data safety: versioned save files with migrations, automatic backups (last 5), Settings → Data export / import / reset with confirmation.

### Developer
- `scripts/replay.ts` plays a chart, song or saved attempt into the app as real MIDI (IAC or a virtual source), with tempo, offset, jitter, dropped, wrong and extra notes, and hold scaling.
- Playwright + Electron integration and E2E suites, a visual matrix (`docs/screenshots/`), frame-rate, latency and soak tests. oxlint.
