import { app, BrowserWindow, net, protocol, session, shell } from 'electron'
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { prepareData, registerAttemptIpc, registerDataIpc, registerLearningIpc, registerStoreIpc } from './store'
import { registerSongs, SONG_SCHEME } from './songs'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const APP_ORIGIN = 'app://keyfall'
const RENDERER_DIR = join(__dirname, '../renderer')

// Dev/test automation: KEYFALL_DEBUG_PORT=9333 npm run dev exposes the Chrome DevTools protocol.
if (process.env['KEYFALL_DEBUG_PORT'] && DEV_URL) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['KEYFALL_DEBUG_PORT'])
}

// Tests run against a throwaway profile so they never touch the player's progress or settings.
if (process.env['KEYFALL_USER_DATA']) app.setPath('userData', process.env['KEYFALL_USER_DATA'])

// A MIDI key press is not a "user gesture", so let audio start without a click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

// Packaged builds serve the renderer from app://keyfall: a secure origin with working fetch().
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  SONG_SCHEME,
])

function registerAppProtocol() {
  protocol.handle('app', (req) => {
    const { host, pathname } = new URL(req.url)
    const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
    const target = normalize(join(RENDERER_DIR, rel))
    if (host !== 'keyfall' || !target.startsWith(RENDERER_DIR + sep)) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(target).toString())
  })
}

/** True only for documents served by this app (Vite dev server or app://keyfall). */
function isOwnOrigin(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    // Compare protocol + host: Node's URL reports origin "null" for custom schemes like app:.
    const own = new URL(DEV_URL ?? APP_ORIGIN)
    return u.protocol === own.protocol && u.host === own.host
  } catch {
    return false
  }
}

// Grant Web MIDI to our renderer and nothing else.
// Electron (45) routes every requestMIDIAccess() through the 'midiSysex' permission, even with
// { sysex: false }, and gives no way to tell them apart. So both names are granted for our own
// origin only; the renderer itself always requests sysex: false.
const MIDI_PERMISSIONS = new Set(['midi', 'midiSysex'])

function installPermissionHandlers(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl ?? wc.getURL()
    callback(MIDI_PERMISSIONS.has(permission) && isOwnOrigin(origin))
  })
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return MIDI_PERMISSIONS.has(permission) && isOwnOrigin(requestingOrigin)
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#0B0D1A',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    title: 'Keyfall',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // keep the audio-clocked render loop steady
    },
  })

  win.once('ready-to-show', () => win.show())

  // External links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOwnOrigin(url)) e.preventDefault()
  })

  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadURL(`${APP_ORIGIN}/index.html`)
}

app.setAboutPanelOptions({
  applicationName: 'Keyfall',
  applicationVersion: app.getVersion(),
  copyright: '© 2026 Keyfall',
  credits: 'Falling-notes piano practice for the Nektar Impact GX49. Piano samples: Salamander Grand Piano (CC BY 3.0).',
})

app.whenReady().then(() => {
  // Packaged builds take the icon from the app bundle; in development, show it in the Dock too.
  if (DEV_URL && process.platform === 'darwin') app.dock?.setIcon(join(__dirname, '../../build/icon.png'))
  registerAppProtocol()
  prepareData()
  registerStoreIpc()
  registerDataIpc()
  registerSongs({ isDev: !!DEV_URL, rendererDir: RENDERER_DIR })
  registerAttemptIpc()
  registerLearningIpc()
  installPermissionHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
