import { useEffect, useRef } from 'react'
import type { Layout, Review } from '@/songs/load'

type Props = {
  base: string
  layout: Layout | null
  selected: number
  onSelect: (m: number) => void
  review: Review
  flagged: Set<number>
  /** Printed label for a measure position ("36·2"). */
  labelFor: (index: number) => string
}

/** The printed pages with every measure as a clickable box; the selected one is outlined. */
export function PagePane({ base, layout, selected, onSelect, review, flagged, labelFor }: Props) {
  const selRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [selected])

  if (!layout) {
    return <p className="p-6 text-muted-foreground">No layout.json (run scripts/omr.sh) – page view unavailable.</p>
  }
  return (
    <div className="min-h-0 overflow-y-auto bg-muted/40 p-4">
      <div className="mx-auto flex max-w-[900px] flex-col gap-4">
        {layout.pages.map((p, pi) => (
          <div key={p.file} className="relative overflow-hidden rounded-md bg-white shadow-md">
            <img src={`${base}/${p.file}`} alt={`Score page ${pi + 1}`} className="block w-full" draggable={false} />
            {layout.measures
              .filter((m) => m.page === pi + 1)
              .map((m) => {
                const st = review.measures[m.index]?.status
                const isSel = m.index === selected
                return (
                  <button
                    key={m.index}
                    ref={isSel ? selRef : undefined}
                    aria-label={`Measure ${labelFor(m.index)}`}
                    onClick={() => onSelect(m.index)}
                    className={`absolute rounded-sm transition-colors ${
                      isSel
                        ? 'bg-primary/15 ring-2 ring-primary'
                        : st === 'ok'
                          ? 'bg-success/10 hover:bg-success/20'
                          : st === 'issue'
                            ? 'bg-destructive/15 ring-1 ring-destructive/60 hover:bg-destructive/25'
                            : 'hover:bg-primary/10'
                    }`}
                    style={{
                      left: `${(m.x0 / p.width) * 100}%`,
                      width: `${((m.x1 - m.x0) / p.width) * 100}%`,
                      top: `${(m.y0 / p.height) * 100}%`,
                      height: `${((m.y1 - m.y0) / p.height) * 100}%`,
                    }}
                  >
                    <span
                      className={`absolute -top-0.5 left-0.5 rounded px-1 text-[11px] font-semibold tabular ${
                        isSel ? 'bg-primary text-primary-foreground' : 'bg-black/55 text-white'
                      }`}
                    >
                      {labelFor(m.index)}
                      {flagged.has(m.index) ? ' ⚑' : ''}
                    </span>
                  </button>
                )
              })}
          </div>
        ))}
      </div>
    </div>
  )
}
