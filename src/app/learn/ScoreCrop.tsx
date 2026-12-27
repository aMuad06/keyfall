import type { Layout } from '@/songs/load'

/**
 * The printed score for a range of measures, cropped from the page images by the measure boxes
 * OMR found (one strip per system). Used by Part detail and the Parts Editor.
 */
export function ScoreCrop({ base, layout, startMeasure, endMeasure, height = 120 }: { base: string; layout: Layout | null; startMeasure: number; endMeasure: number; height?: number }) {
  if (!layout) return <p className="text-sm text-muted-foreground">No score layout for this song.</p>
  const boxes = layout.measures.filter((m) => m.index >= startMeasure && m.index <= endMeasure)
  const systems = new Map<string, typeof boxes>()
  for (const b of boxes) (systems.get(`${b.page}:${b.system}`) ?? systems.set(`${b.page}:${b.system}`, []).get(`${b.page}:${b.system}`)!).push(b)
  return (
    <div className="flex flex-col gap-2">
      {[...systems.values()].map((bs) => {
        const page = layout.pages[bs[0].page - 1]
        const x0 = Math.min(...bs.map((b) => b.x0))
        const x1 = Math.max(...bs.map((b) => b.x1))
        const y0 = Math.min(...bs.map((b) => b.y0))
        const y1 = Math.max(...bs.map((b) => b.y1))
        const scale = height / (y1 - y0)
        return (
          <div
            key={`${bs[0].page}:${bs[0].system}`}
            className="relative overflow-hidden rounded-md bg-white"
            style={{ width: (x1 - x0) * scale, height, maxWidth: '100%' }}
            aria-label={`Score, measures ${bs[0].index}–${bs.at(-1)!.index}`}
          >
            <img
              src={`${base}/${page.file}`}
              alt=""
              draggable={false}
              className="absolute max-w-none"
              style={{ width: page.width * scale, left: -x0 * scale, top: -y0 * scale }}
            />
          </div>
        )
      })}
    </div>
  )
}
