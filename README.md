<p align="center"><img src="docs/brand/icon-128.png" width="96" alt="Keyfall icon"></p>

# Keyfall

A falling-notes piano trainer for macOS, built around the **Nektar Impact GX49**. Tiles fall
towards the keys; you play them as they reach the strike line. A Learning Path takes a piece
apart, part by part and hand by hand, and grades every run on notes, timing, duration and
tempo.

| Learning Path | Playing | Report |
| --- | --- | --- |
| ![Learning Path](docs/screenshots/night/medium/learn.jpg) | ![Game](docs/screenshots/night/medium/play.jpg) | ![Report](docs/screenshots/night/medium/report.jpg) |

| Score Check & Review queue | Settings | Sakura Matcha theme |
| --- | --- | --- |
| ![Score Check](docs/screenshots/night/medium/score-check.jpg) | ![Settings](docs/screenshots/night/medium/settings.jpg) | ![Sakura](docs/screenshots/sakura/medium/learn.jpg) |

Every screen in all five themes at three window sizes: [`docs/screenshots/`](docs/screenshots/).

## Install

1. Open `Keyfall-1.0.0-universal.dmg` and drag **Keyfall** into **Applications**.
2. The build is signed with a development certificate, not notarized. The first time you open
   it, Control-click Keyfall in Applications → **Open** → **Open**. (Or System Settings →
   Privacy & Security → **Open Anyway**.)
3. Plug in the GX49 over USB, sit the Mac behind it at eye level, and follow the setup screen.

Your progress, attempts, settings and calibration live in
`~/Library/Application Support/keyfall/`. Updating the app keeps them; older save files are
backed up (`backups/`, the last 5) before any format upgrade. Settings → Data exports,
imports and resets them.

## Run from source

Needs Node 22 and macOS 12 or later.

```sh
npm install
npm run dev            # the app, with hot reload
npm run build          # production build into out/
npm run dist           # universal .dmg into dist/
```

PDF import needs [Audiveris](https://github.com/Audiveris/audiveris/releases) in
Applications and `python3`. MusicXML and MIDI import need nothing extra.

## Tests

```sh
npm run check                                   # typecheck + lint (oxlint) + unit tests (Vitest)
npm run build && npx playwright test            # integration + E2E against the built app
KEYFALL_APP=/Applications/Keyfall.app npx playwright test   # …against the installed app
npx playwright test --project long              # 30-minute soak (memory, dropouts)
```

The integration tests send real MIDI into the app from a virtual CoreMIDI source called
"Keyfall Replay". If the IAC bus is online, `KEYFALL_IAC=1` uses it instead. They run on a
throwaway profile, so your own data is never touched. The visual test writes
`docs/screenshots/`.

## Replay script

Plays the chart on screen, a song, or a saved attempt into Keyfall as real MIDI:

```sh
node scripts/replay.ts --select                  # the chart on the game screen, perfectly
node scripts/replay.ts --select --offset 100     # 100 ms late
node scripts/replay.ts --select --speed 0.9 --jitter 20 --drop-every 10 --wrong-every 8 --extra-every 12 --hold 0.5
node scripts/replay.ts --song assets/songs/mia-sebastian --measures 1-4 --tempo 60 --hands R --dry-run
node scripts/replay.ts --attempt ~/Library/Application\ Support/keyfall/attempts/mia-sebastian.json --id last
```

The app must be running with a debug port (`KEYFALL_DEBUG_PORT=9333 npm run dev`, or the
installed app with `KEYFALL_TEST=1` and `--remote-debugging-port=9333`). If the IAC bus is
offline, the script prints the steps to enable it (Audio MIDI Setup → Window → Show MIDI
Studio → IAC Driver → Device is online) and uses the virtual source.

## Signing and notarization

`npm run dist` signs with the first valid identity in the keychain (here an Apple Development
certificate). Gatekeeper only opens a downloaded app without a warning if it is **notarized**,
which needs a paid **Developer ID Application** certificate ($99/year Apple Developer
Program). The config is ready for it:

1. Install the Developer ID certificate.
2. In `package.json` → `build.mac`, set `"hardenedRuntime": true` and
   `"notarize": true` (entitlements: `build/entitlements.mac.plist`).
3. Run `APPLE_ID=… APPLE_APP_SPECIFIC_PASSWORD=… APPLE_TEAM_ID=… npm run dist`.

## Docs

- [`docs/architecture.md`](docs/architecture.md): how it fits together
- [`docs/SONG-PIPELINE.md`](docs/SONG-PIPELINE.md): PDF → chart, corrections, Score Check
- [`docs/score-review.md`](docs/score-review.md): the score's second pass and open questions
- [`DECISIONS.md`](DECISIONS.md): choices made along the way
- [`CHANGELOG.md`](CHANGELOG.md)

## Credits

Piano: Salamander Grand Piano by Alexander Holm (CC BY 3.0). Mia & Sebastian's Theme by
Justin Hurwitz, arranged by Joachim Valente (pianounchained.com). PDF reading by Audiveris
(AGPL), installed separately.
