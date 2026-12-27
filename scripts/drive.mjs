#!/usr/bin/env node
/**
 * Drive a running dev build over the Chrome DevTools protocol.
 *   KEYFALL_DEBUG_PORT=9333 npm run dev        (in one terminal)
 *   node scripts/drive.mjs eval "window.__keyfall.state().audioStatus"
 *   node scripts/drive.mjs shot out.png
 *   node scripts/drive.mjs run steps.mjs       (a module exporting default async ({ evaluate, shot, sleep }) => {})
 */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const port = process.env.KEYFALL_DEBUG_PORT ?? '9333'
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = targets.find((t) => t.type === 'page' && /localhost:5173|app:\/\/keyfall/.test(t.url))
if (!page) throw new Error('Keyfall dev window not found')

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
let seq = 0
const pending = new Map()
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
}
const send = (method, params = {}) => new Promise((r) => {
  const id = ++seq
  pending.set(id, r)
  ws.send(JSON.stringify({ id, method, params }))
})

export async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails))
  return res.result?.result?.value
}
export async function shot(file) {
  const res = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(file, Buffer.from(res.result.data, 'base64'))
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const [cmd, arg] = process.argv.slice(2)
if (cmd === 'eval') console.log(JSON.stringify(await evaluate(arg), null, 2))
else if (cmd === 'shot') await shot(arg)
else if (cmd === 'run') await (await import(pathToFileURL(resolve(arg)).href)).default({ evaluate, shot, sleep })
ws.close()
