import { BLACK_KEY_HEIGHT, layoutKeys, noteName, type KeyRect } from './keyboard-layout'

export type LabelMode = 'none' | 'c-only' | 'all'

export type KeyboardStyle = {
  white: string; whitePressed: string; black: string; blackPressed: string
  gap: string; label: string; hit: string
}

export function readKeyboardStyle(el: Element): KeyboardStyle {
  const cs = getComputedStyle(el)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  return {
    white: v('--key-white'), whitePressed: v('--key-white-pressed'),
    black: v('--key-black'), blackPressed: v('--key-black-pressed'),
    gap: v('--background'), label: '#5b5e6e', hit: v('--hit-line'),
  }
}

/** Draws the keyboard mirror. Called imperatively from a render loop, never from React state. */
export function drawKeyboard(
  ctx: CanvasRenderingContext2D,
  opts: {
    lowest: number; count: number; width: number; height: number
    style: KeyboardStyle; labels: LabelMode
    pressed?: ReadonlyMap<number, string> // midi -> highlight colour
  },
): KeyRect[] {
  const { lowest, count, width, height, style, labels, pressed } = opts
  const keys = layoutKeys(lowest, count, width)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = style.gap
  ctx.fillRect(0, 0, width, height)

  const r = Math.min(6, width / 200)
  for (const k of keys) {
    if (k.black) continue
    const hl = pressed?.get(k.midi)
    ctx.fillStyle = hl ?? style.white
    ctx.beginPath()
    ctx.roundRect(k.x + 1, 0, k.w - 2, height - 1, [0, 0, r, r])
    ctx.fill()
    const showLabel = labels === 'all' || (labels === 'c-only' && k.midi % 12 === 0)
    if (showLabel) {
      ctx.fillStyle = style.label
      ctx.font = `500 ${Math.max(11, Math.round(k.w * 0.32))}px -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(noteName(k.midi), k.x + k.w / 2, height - Math.max(8, k.w * 0.25))
    }
  }
  const bh = height * BLACK_KEY_HEIGHT
  for (const k of keys) {
    if (!k.black) continue
    const hl = pressed?.get(k.midi)
    ctx.fillStyle = hl ?? style.black
    ctx.beginPath()
    ctx.roundRect(k.x, 0, k.w, bh, [0, 0, r * 0.6, r * 0.6])
    ctx.fill()
    if (!hl) {
      ctx.fillStyle = 'rgba(255,255,255,0.07)'
      ctx.fillRect(k.x + k.w * 0.15, bh - bh * 0.07, k.w * 0.7, bh * 0.04)
    }
  }
  // Hit line along the top edge of the keyboard
  ctx.fillStyle = style.hit
  ctx.fillRect(0, 0, width, 2)
  return keys
}
