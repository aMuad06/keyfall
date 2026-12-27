/**
 * Minimal Chrome DevTools Protocol client for driving a running Keyfall window
 * (dev: KEYFALL_DEBUG_PORT=9333 npm run dev; packaged: launch with --remote-debugging-port and KEYFALL_TEST=1).
 */
export type AppConnection = { evaluate: (expr: string) => Promise<unknown>; close: () => void }

export async function connectApp(port = 9333): Promise<AppConnection> {
  let targets: { type: string; url: string; webSocketDebuggerUrl: string }[]
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  } catch {
    throw new Error(`No Keyfall window on debug port ${port}. Start it with KEYFALL_DEBUG_PORT=${port} npm run dev.`)
  }
  const page = targets.find((t) => t.type === 'page' && /localhost:5173|app:\/\/keyfall/.test(t.url))
  if (!page) throw new Error('Keyfall window not found on the debug port.')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.onopen = r
    ws.onerror = j
  })
  let id = 0
  const pending = new Map<number, (v: { result?: { result?: { value?: unknown }; exceptionDetails?: unknown } }) => void>()
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data))
    pending.get(msg.id)?.(msg)
    pending.delete(msg.id)
  }
  const evaluate = (expression: string) =>
    new Promise<unknown>((resolve, reject) => {
      const n = ++id
      pending.set(n, (res) => {
        if (res.result?.exceptionDetails) reject(new Error(JSON.stringify(res.result.exceptionDetails)))
        else resolve(res.result?.result?.value)
      })
      ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
    })
  return { evaluate, close: () => ws.close() }
}
