import { useEffect, useRef } from 'react'
import { drawKeyboard, readKeyboardStyle, type LabelMode } from '@/game/keyboard-renderer'

type Props = { lowest: number; count: number; labels?: LabelMode; className?: string }

/** Canvas keyboard. Redraws on resize only; live key state will be drawn by the game loop. */
export function KeyboardMirror({ lowest, count, labels = 'c-only', className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const style = readKeyboardStyle(canvas)
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const { width, height } = canvas.getBoundingClientRect()
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawKeyboard(ctx, { lowest, count, width, height, style, labels })
    }
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [lowest, count, labels])

  return <canvas ref={canvasRef} className={className} aria-label="On-screen keyboard" role="img" />
}
