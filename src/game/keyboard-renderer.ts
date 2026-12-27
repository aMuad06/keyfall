import { BLACK_KEY_HEIGHT, layoutKeys, noteName, type KeyRect } from './keyboard-layout'
import { P } from '@/theme/palette'

export type LabelMode = 'none' | 'c-only' | 'all'

/** A lit key: colour plus strength 0..1 (from velocity), so soft notes glow softer. */
export type KeyHighlight = { color: string; strength: number }

export type KeyboardStyle = { bed: string; hit: string }

/** Live view of the theme palette: read once, it still follows theme changes. */
export function readKeyboardStyle(_el?: Element): KeyboardStyle {
  return {
    get bed() {
      return P.keyBed
    },
    get hit() {
      return P.hitLine
    },
  }
}

// --- colour helpers -------------------------------------------------------------

type RGB = [number, number, number]
const hexToRgb = (hex: string): RGB => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB
const css = ([r, g, b]: RGB, alpha = 1) => `rgba(${r},${g},${b},${alpha})`
const WHITE: RGB = [255, 255, 255]
const BLACK: RGB = [0, 0, 0]

// --- palette (ivory whites, graphite blacks) ------------------------------------

const IVORY_SHADE: RGB = [214, 210, 201]
const IVORY: RGB = [244, 242, 236]
const IVORY_FRONT: RGB = [250, 249, 245]
const LIP_TOP: RGB = [205, 200, 190]
const LIP_BOTTOM: RGB = [176, 171, 160]
const GRAPHITE_TOP: RGB = [52, 54, 64]
const GRAPHITE: RGB = [24, 25, 31]
const GRAPHITE_EDGE: RGB = [12, 13, 17]
const BEVEL_TOP: RGB = [70, 72, 84]
const BEVEL_BOTTOM: RGB = [40, 42, 51]

/**
 * Draws the keyboard mirror with physical depth: keys tucked under a fallboard,
 * a front lip on white keys, a raised top face and bevel on black keys. Pressed keys
 * sink (the lip shrinks) and light up. Called imperatively from a render loop.
 */
export function drawKeyboard(
  ctx: CanvasRenderingContext2D,
  opts: {
    lowest: number
    count: number
    width: number
    height: number
    style: KeyboardStyle
    labels: LabelMode
    pressed?: ReadonlyMap<number, KeyHighlight>
    /** Faint hand-coloured glow on keys about to be played (strength 0..1). */
    glow?: ReadonlyMap<number, KeyHighlight>
    /** Keys pressed wrong: drawn with a ✕ so the cue doesn't rely on colour alone. */
    wrong?: ReadonlySet<number>
    /** Skip the built-in hit line (the game draws its own strike line). */
    noHitLine?: boolean
  },
): KeyRect[] {
  const { lowest, count, width, height: H, style, labels, pressed, glow, wrong } = opts
  const keys = layoutKeys(lowest, count, width)
  const whiteW = keys.find((k) => !k.black)?.w ?? width / 29
  const gap = Math.max(1.5, whiteW * 0.045)
  const top = 3 // space for the hit line
  const r = Math.min(8, whiteW * 0.16)

  ctx.clearRect(0, 0, width, H)
  ctx.fillStyle = style.bed
  ctx.fillRect(0, 0, width, H)

  // White keys
  for (const k of keys) {
    if (k.black) continue
    const hl = pressed?.get(k.midi)
    const x = k.x + gap / 2
    const w = k.w - gap
    const h = H - top - 2
    const lip = hl ? H * 0.018 : H * 0.06

    const tint = hl ? hexToRgb(hl.color) : null
    const s = hl ? 0.72 + 0.28 * hl.strength : 0
    const shade = tint ? mix(IVORY_SHADE, mix(tint, BLACK, 0.12), s) : IVORY_SHADE
    const body = tint ? mix(IVORY, tint, s * 0.92) : IVORY
    const front = tint ? mix(IVORY_FRONT, tint, s * 0.7) : IVORY_FRONT

    // Lip (front face), drawn first so the body overlaps its top edge
    const lipG = ctx.createLinearGradient(0, top + h - lip, 0, top + h)
    lipG.addColorStop(0, css(tint ? mix(LIP_TOP, tint, s * 0.6) : LIP_TOP))
    lipG.addColorStop(1, css(tint ? mix(LIP_BOTTOM, tint, s * 0.5) : LIP_BOTTOM))
    ctx.fillStyle = lipG
    ctx.beginPath()
    ctx.roundRect(x, top, w, h, [0, 0, r, r])
    ctx.fill()

    // Key top surface: shaded where it disappears under the fallboard, brighter toward the player
    const g = ctx.createLinearGradient(0, top, 0, top + h - lip)
    g.addColorStop(0, css(shade))
    g.addColorStop(0.22, css(body))
    g.addColorStop(1, css(front))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(x, top, w, h - lip, [0, 0, r * 0.5, r * 0.5])
    ctx.fill()

    // Edge highlight where top surface meets the lip
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.fillRect(x + r * 0.5, top + h - lip - 1, w - r, 1)

    if (hl && tint) {
      // Light spilling down from the hit line
      const spill = ctx.createLinearGradient(0, top, 0, top + h * 0.55)
      spill.addColorStop(0, css(mix(tint, WHITE, 0.35), 0.75 * s))
      spill.addColorStop(1, css(tint, 0))
      ctx.fillStyle = spill
      ctx.fillRect(x, top, w, h * 0.55)
    }

    const gl = !hl ? glow?.get(k.midi) : undefined
    if (gl) {
      const gg = ctx.createLinearGradient(0, top, 0, top + h * 0.7)
      gg.addColorStop(0, css(hexToRgb(gl.color), 0.55 * gl.strength))
      gg.addColorStop(1, css(hexToRgb(gl.color), 0))
      ctx.fillStyle = gg
      ctx.fillRect(x, top, w, h * 0.7)
    }
    if (wrong?.has(k.midi)) drawCross(ctx, x + w / 2, top + h * 0.78, Math.min(w * 0.28, 10))

    const showLabel = labels === 'all' || (labels === 'c-only' && k.midi % 12 === 0)
    if (showLabel) {
      ctx.fillStyle = hl ? 'rgba(30,24,10,0.75)' : 'rgba(70,68,60,0.7)'
      ctx.font = `600 ${Math.max(11, Math.round(whiteW * 0.3))}px -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(noteName(k.midi), x + w / 2, top + h - lip - Math.max(7, whiteW * 0.22))
    }
  }

  // Black keys
  const bh = (H - top) * BLACK_KEY_HEIGHT
  const br = Math.min(5, r * 0.6)
  for (const k of keys) {
    if (!k.black) continue
    const hl = pressed?.get(k.midi)
    const tint = hl ? hexToRgb(hl.color) : null
    const s = hl ? 0.72 + 0.28 * hl.strength : 0
    const bevel = hl ? bh * 0.035 : bh * 0.1
    const keyH = hl ? bh - bh * 0.015 : bh

    // Soft shadow cast onto the white keys
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = whiteW * 0.18
    ctx.shadowOffsetX = whiteW * 0.04
    ctx.shadowOffsetY = whiteW * 0.06
    ctx.fillStyle = css(GRAPHITE_EDGE)
    ctx.beginPath()
    ctx.roundRect(k.x, top, k.w, keyH, [0, 0, br, br])
    ctx.fill()
    ctx.restore()

    // Body (sides)
    const edge = tint ? mix(GRAPHITE_EDGE, tint, s * 0.45) : GRAPHITE_EDGE
    ctx.fillStyle = css(edge)
    ctx.beginPath()
    ctx.roundRect(k.x, top, k.w, keyH, [0, 0, br, br])
    ctx.fill()

    // Top face, inset from the sides
    const inset = k.w * 0.1
    const faceTop = tint ? mix(GRAPHITE_TOP, tint, s * 0.85) : GRAPHITE_TOP
    const face = tint ? mix(GRAPHITE, mix(tint, BLACK, 0.25), s * 0.85) : GRAPHITE
    const fg = ctx.createLinearGradient(0, top, 0, top + keyH - bevel)
    fg.addColorStop(0, css(face))
    fg.addColorStop(0.75, css(faceTop))
    fg.addColorStop(1, css(mix(faceTop, WHITE, 0.08)))
    ctx.fillStyle = fg
    ctx.beginPath()
    ctx.roundRect(k.x + inset, top, k.w - inset * 2, keyH - bevel, [0, 0, br * 0.6, br * 0.6])
    ctx.fill()

    // Front bevel
    const bg = ctx.createLinearGradient(0, top + keyH - bevel, 0, top + keyH)
    bg.addColorStop(0, css(tint ? mix(BEVEL_TOP, tint, s * 0.7) : BEVEL_TOP))
    bg.addColorStop(1, css(tint ? mix(BEVEL_BOTTOM, tint, s * 0.5) : BEVEL_BOTTOM))
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(k.x + inset * 0.4, top + keyH - bevel, k.w - inset * 0.8, bevel - 1, [0, 0, br * 0.7, br * 0.7])
    ctx.fill()

    // Specular line along the top face
    ctx.fillStyle = hl ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.09)'
    ctx.fillRect(k.x + inset + 1, top + bh * 0.08, 1, keyH - bevel - bh * 0.14)

    const gl = !hl ? glow?.get(k.midi) : undefined
    if (gl) {
      ctx.fillStyle = css(hexToRgb(gl.color), 0.5 * gl.strength)
      ctx.beginPath()
      ctx.roundRect(k.x + inset, top, k.w - inset * 2, keyH - bevel, [0, 0, br * 0.6, br * 0.6])
      ctx.fill()
    }
    if (wrong?.has(k.midi)) drawCross(ctx, k.x + k.w / 2, top + keyH * 0.75, Math.min(k.w * 0.3, 8))
    if (labels === 'all') {
      ctx.fillStyle = 'rgba(230,230,240,0.7)'
      ctx.font = `600 ${Math.max(9, Math.round(whiteW * 0.22))}px -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText(noteName(k.midi), k.x + k.w / 2, top + keyH - bevel - 6)
    }
  }

  // Fallboard shadow: keys disappear under the lid
  const fall = ctx.createLinearGradient(0, top, 0, top + H * 0.09)
  fall.addColorStop(0, P.shade(P.dark ? 0.55 : 0.22))
  fall.addColorStop(1, P.shade(0))
  ctx.fillStyle = fall
  ctx.fillRect(0, top, width, H * 0.09)

  if (opts.noHitLine) return keys
  // Hit line
  ctx.fillStyle = style.bed
  ctx.fillRect(0, 0, width, top)
  ctx.fillStyle = style.hit
  ctx.fillRect(0, 0, width, 2)
  return keys
}

function drawCross(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(2, r * 0.35)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(cx - r, cy - r)
  ctx.lineTo(cx + r, cy + r)
  ctx.moveTo(cx + r, cy - r)
  ctx.lineTo(cx - r, cy + r)
  ctx.stroke()
  ctx.restore()
}
