/**
 * Engrave a MusicXML file with OpenSheetMusicDisplay and print it to PDF (A4), for the PDF
 * import test fixture.   npx electron scripts/make-score-pdf.cjs in.musicxml out.pdf
 */
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')

const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && /\.(musicxml|xml|pdf)$/.test(a))
const [input, output] = args.map((a) => resolve(a))
if (!input || !output || !output.endsWith('.pdf')) {
  console.error('usage: npx electron scripts/make-score-pdf.cjs in.musicxml out.pdf')
  process.exit(1)
}

app.whenReady().then(async () => {
  const osmd = join(__dirname, '../node_modules/opensheetmusicdisplay/build/opensheetmusicdisplay.min.js')
  const html = `<!doctype html><html><body style="margin:0;background:#fff"><div id="s" style="width:780px"></div>
<script src="file://${osmd}"></script><script>
const o = new opensheetmusicdisplay.OpenSheetMusicDisplay('s', { autoResize: false, drawTitle: true, drawComposer: true, backend: 'svg' })
o.load(${JSON.stringify(readFileSync(input, 'utf8'))}).then(() => { o.zoom = 1.0; o.render(); document.title = 'done' })
</script></body></html>`
  const tmp = join(tmpdir(), `keyfall-score-${process.pid}.html`)
  writeFileSync(tmp, html)
  const win = new BrowserWindow({ show: false, width: 800, height: 1100, webPreferences: { offscreen: true } })
  await win.loadFile(tmp)
  for (let i = 0; i < 100 && win.getTitle() !== 'done'; i++) await new Promise((r) => setTimeout(r, 100))
  const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } })
  writeFileSync(output, pdf)
  console.log(`wrote ${output} (${pdf.length} bytes)`)
  app.quit()
})
