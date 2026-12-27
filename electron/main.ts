import { app, BrowserWindow, session, shell } from 'electron'
import { join } from 'node:path'

const DEV_URL = process.env['ELECTRON_RENDERER_URL']

/** True only for documents served by this app (Vite dev server or packaged file://). */
function isOwnOrigin(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (DEV_URL) return u.origin === new URL(DEV_URL).origin
    return u.protocol === 'file:'
  } catch {
    return false
  }
}

// Grant Web MIDI (without SysEx) to our renderer and nothing else.
function installPermissionHandlers(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl ?? wc.getURL()
    const sysex = (details as { sysex?: boolean }).sysex === true
    callback(permission === 'midi' && !sysex && isOwnOrigin(origin))
  })
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return permission === 'midi' && isOwnOrigin(requestingOrigin)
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
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  installPermissionHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
