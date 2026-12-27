# Future

Ideas deliberately left out of 1.0.0.

- **Notarization.** Needs a paid Apple Developer ID. The config is ready (`build/entitlements.mac.plist`, hardened runtime switch in `package.json` → `build.mac`); see README → Signing.
- **Menu-bar (tray) icon.** The monochrome template (`build/trayTemplate*.png`) exists; Keyfall has no menu-bar features yet, so no tray item is shown.
- **Audio dropout counter.** Chromium exposes no underrun count for a Web Audio context; the soak test checks input and frame dropouts instead.
- **Accidental check for hand-written runs.** The cadenza in `corrections.json` is written as sounding pitch, so written-pitch carry can't be checked automatically.
- **Unfolding repeats and endings** in imported scores (they play once today, with a warning).
