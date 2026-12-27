import { P } from '@/theme/palette'
import { useEffect, useRef, useState } from 'react'
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'

/** Renders MusicXML with OSMD and moves a cursor to the selected measure. */
export function OsmdPane({ xml, measure }: { xml: string; measure: number }) {
  const host = useRef<HTMLDivElement>(null)
  const osmd = useRef<OpenSheetMusicDisplay | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!host.current) return
    const o = new OpenSheetMusicDisplay(host.current, {
      backend: 'svg',
      autoResize: true,
      drawTitle: false,
      drawSubtitle: false,
      drawComposer: false,
      drawLyricist: false,
      drawPartNames: false,
      drawMeasureNumbers: true,
      followCursor: false,
    })
    osmd.current = o
    let cancelled = false
    o.load(xml)
      .then(() => {
        if (cancelled) return
        o.render()
        o.cursor.CursorOptions = { ...o.cursor.CursorOptions, color: P.primary, alpha: 0.45 }
        o.cursor.show()
        setReady(true)
      })
      .catch((e) => setError(String(e)))
    return () => {
      cancelled = true
      o.clear()
      osmd.current = null
    }
  }, [xml])

  useEffect(() => {
    const o = osmd.current
    if (!ready || !o) return
    const c = o.cursor
    c.reset()
    let guard = 0
    while (!c.iterator.EndReached && c.iterator.CurrentMeasureIndex < measure - 1 && guard++ < 500) c.nextMeasure()
    c.update()
    c.cursorElement?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [measure, ready])

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
      {error && <p className="text-destructive">OSMD could not render this file: {error}</p>}
      <div ref={host} className="rounded-md bg-white" />
    </div>
  )
}
