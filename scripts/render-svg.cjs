// Render SVGs to PNGs with Electron's Chromium (no extra dependency).
//   npx electron scripts/render-svg.cjs jobs.json      where jobs.json = [{ "src": "a.svg", "out": "a.png", "w": 512, "h": 512 }]
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync, rmSync } = require('node:fs')
const { resolve, join } = require('node:path')
const { tmpdir } = require('node:os')
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const jobsFile = process.argv.find((a) => a.endsWith('.json'))
  const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'))
  const win = new BrowserWindow({ width: 64, height: 64, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } })
  const tmp = join(tmpdir(), `keyfall-render-${process.pid}.html`)
  for (const j of jobs) {
    if (!j.src.endsWith('.svg') || !j.out.endsWith('.png')) throw new Error(`bad job ${JSON.stringify(j)}`)
    const w = j.w, h = j.h ?? j.w
    win.setContentSize(w, h)
    const svg = readFileSync(resolve(j.src), 'utf8')
    writeFileSync(tmp, `<html><body style="margin:0;background:${j.bg ?? 'transparent'}"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" style="width:${w}px;height:${h}px;display:block"></body></html>`)
    await win.loadFile(tmp)
    await new Promise((r) => setTimeout(r, 250))
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h })
    writeFileSync(resolve(j.out), img.resize({ width: w, height: h, quality: 'best' }).toPNG())
  }
  rmSync(tmp, { force: true })
  app.quit()
})
