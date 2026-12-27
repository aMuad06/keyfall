import { useEffect, useRef } from 'react'
import { noteName, isBlack } from '@/game/keyboard-layout'
import type { Measure, Song } from '@/songs/types'

/** Mini piano roll of one measure: exactly the notes the chart will ask for, by hand. */
export function MeasureRoll({ song, measure }: { song: Song; measure: Measure }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const cs = getComputedStyle(canvas)
    const colors = { R: cs.getPropertyValue('--hand-right').trim(), L: cs.getPropertyValue('--hand-left').trim() }
    const notes = song.notes.filter((n) => n.measure === measure.index)
    const lo = notes.length ? Math.min(...notes.map((n) => n.midi)) - 2 : 55
    const hi = notes.length ? Math.max(...notes.map((n) => n.midi)) + 2 : 79
    // Grow with the pitch range so every bar stays readable (12 px per semitone).
    canvas.style.height = `${Math.max(120, Math.min(420, (hi - lo + 1) * 12 + 8))}px`
    const dpr = window.devicePixelRatio || 1
    const { width: W, height: H } = canvas.getBoundingClientRect()
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const left = 44
    const beats = Math.max(measure.durationBeats, 0.25)
    const x = (b: number) => left + ((b - measure.startBeat) / beats) * (W - left - 6)
    const row = (H - 8) / (hi - lo + 1)
    const y = (m: number) => 4 + (hi - m) * row

    // Pitch rows and beat lines
    for (let m = lo; m <= hi; m++) {
      if (isBlack(m)) {
        ctx.fillStyle = 'rgba(255,255,255,0.03)'
        ctx.fillRect(left, y(m), W - left, row)
      }
      if (m % 12 === 0) {
        ctx.fillStyle = '#a1a7c4'
        ctx.font = '12px -apple-system, sans-serif'
        ctx.textBaseline = 'middle'
        ctx.fillText(noteName(m), 4, y(m) + row / 2)
      }
    }
    for (let b = 0; b <= beats + 1e-6; b += 0.5) {
      ctx.fillStyle = Number.isInteger(b) ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'
      ctx.fillRect(x(measure.startBeat + b), 0, 1, H)
    }

    // Notes
    ctx.font = '600 11px -apple-system, sans-serif'
    for (const n of notes) {
      const x0 = x(n.startBeat) + 1
      const w = Math.max(4, x(n.startBeat + n.durationBeats) - x0 - 2)
      ctx.fillStyle = colors[n.hand]
      ctx.beginPath()
      ctx.roundRect(x0, y(n.midi) + 1, w, row - 2, 3)
      ctx.fill()
      if (w > 26) {
        ctx.fillStyle = '#0b0d1a'
        ctx.fillText(noteName(n.midi), x0 + 4, y(n.midi) + row / 2)
      }
    }
    if (!notes.length) {
      ctx.fillStyle = '#a1a7c4'
      ctx.font = '14px -apple-system, sans-serif'
      ctx.fillText('No notes in this measure', left + 8, H / 2)
    }
  }, [song, measure])

  return (
    <div>
      <canvas ref={ref} className="w-full rounded-md bg-background" aria-label="Notes in this measure" />
      <div className="mt-1 flex gap-4 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-hand-right" /> Right hand
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-hand-left" /> Left hand
        </span>
        <span>What Keyfall will play, after corrections</span>
      </div>
    </div>
  )
}
