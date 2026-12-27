/**
 * Every error the player can hit, in plain words with a next step. Shown in toasts, on the
 * Connect screen and in Help → Troubleshooting, so the wording stays the same everywhere.
 */
export type ErrorCopy = { title: string; next: string }

export const ERRORS = {
  noMidi: {
    title: 'No keyboard found.',
    next: 'Plug the GX49 in over USB (straight into the Mac, not through a hub) and switch it on. Keyfall finds it automatically within a second.',
  },
  midiDenied: {
    title: 'MIDI access was blocked.',
    next: 'Quit Keyfall and open it again. If it keeps happening, reinstall Keyfall from the DMG.',
  },
  midiUnsupported: {
    title: 'This build has no MIDI support.',
    next: 'Reinstall Keyfall from the DMG. The on-screen keyboard (Settings → Keyboard) still works without MIDI.',
  },
  portBusy: (port: string): ErrorCopy => ({
    title: `${port} is in use by another app.`,
    next: 'Quit the other music app (a DAW or another trainer), then unplug the keyboard and plug it back in. Or choose a different MIDI input.',
  }),
  disconnected: (port: string): ErrorCopy => ({
    title: `${port} disconnected.`,
    next: 'Plug it back in: the run pauses and resumes from where you were.',
  }),
  samples: {
    title: 'The piano sounds failed to load.',
    next: 'Choose "Try again". If that fails, reinstall Keyfall from the DMG: the samples are inside the app. Settings → Sound → Light uses fewer samples.',
  },
  corruptSave: (file: string, movedTo: string): ErrorCopy => ({
    title: `A save file couldn't be read: ${file}`,
    next: `It was set aside (${movedTo}) and Keyfall started fresh for it. Settings → Data can restore a backup from the last five days.`,
  }),
  audiverisMissing: {
    title: 'PDF import needs Audiveris, which is not installed.',
    next: 'Install the free Audiveris app (github.com/Audiveris/audiveris/releases) into Applications, then import again. MusicXML and MIDI files import without it.',
  },
  pythonMissing: {
    title: 'PDF import needs python3, which was not found.',
    next: 'Install Apple\'s command line tools (run "xcode-select --install" in Terminal), then import again. MusicXML and MIDI files import without it.',
  },
  importFailed: (reason: string): ErrorCopy => ({
    title: 'The import failed.',
    next: `${reason ? `${reason} ` : ''}Check that the file opens in another app. For a PDF, a clean, printed (not scanned at an angle) score reads best; a MusicXML export of the same score always works.`,
  }),
} as const

/** Turn an import failure from the main process into its plain message. */
export function importError(raw: unknown): ErrorCopy {
  const msg = String((raw as Error)?.message ?? raw).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  if (/AUDIVERIS_MISSING|Audiveris not found/i.test(msg)) return ERRORS.audiverisMissing
  if (/PYTHON_MISSING|python3: command not found/i.test(msg)) return ERRORS.pythonMissing
  return ERRORS.importFailed(msg.split('\n')[0].slice(0, 200))
}
