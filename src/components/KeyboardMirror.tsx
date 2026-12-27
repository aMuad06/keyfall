import { useEffect, useRef } from 'react'
import { drawKeyboard, readKeyboardStyle, type KeyHighlight, type LabelMode } from '@/game/keyboard-renderer'
import { keyAt, layoutKeys } from '@/game/keyboard-layout'
import { liveInput } from '@/game/live-input'
import { virtualMidi } from '@/midi/bus'

type Props = {
  lowest: number
  count: number
  labels?: LabelMode
  className?: string
  /** Dev only: clicking keys sends MIDI through the same path as a real keyboard. */
  interactive?: boolean
}

/** Free-play highlight. During songs, keys will light in the hand colour or wrong-note red. */
const PRESSED = '#f2b544'

/**
 * Canvas keyboard mirror. A rAF loop redraws only when the live input snapshot
 * or the canvas size changes. No React state is touched per frame.
 */
export function KeyboardMirror({ lowest, count, labels = 'c-only', className, interactive }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const style = readKeyboardStyle(canvas)
    let size = { w: 0, h: 0 }
    let drawnVersion = -1
    let raf = 0

    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1
      const { width, height } = canvas.getBoundingClientRect()
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = { w: width, h: height }
      drawnVersion = -1
    })
    ro.observe(canvas)

    const pressed = new Map<number, KeyHighlight>()
    const frame = () => {
      if (drawnVersion !== liveInput.version && size.w > 0) {
        pressed.clear()
        for (const [note, velocity] of liveInput.down) {
          pressed.set(note, { color: PRESSED, strength: velocity / 127 })
        }
        drawKeyboard(ctx, { lowest, count, width: size.w, height: size.h, style, labels, pressed })
        drawnVersion = liveInput.version
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    // Dev virtual keyboard: pointer presses inject MIDI. Lower on the key = louder, like a real key strike.
    let held: number | null = null
    const release = () => {
      if (held !== null) virtualMidi.noteOff(held)
      held = null
    }
    const onDown = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const key = keyAt(layoutKeys(lowest, count, r.width), x, y, r.height)
      if (!key) return
      canvas.setPointerCapture(e.pointerId)
      held = key.midi
      virtualMidi.noteOn(key.midi, Math.round(40 + 87 * Math.min(1, y / r.height)))
    }
    if (interactive) {
      canvas.addEventListener('pointerdown', onDown)
      canvas.addEventListener('pointerup', release)
      canvas.addEventListener('pointercancel', release)
    }

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', release)
      canvas.removeEventListener('pointercancel', release)
      release()
    }
  }, [lowest, count, labels, interactive])

  return <canvas ref={canvasRef} className={className} aria-label="On-screen keyboard" role="img" />
}
