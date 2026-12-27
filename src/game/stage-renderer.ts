import { drawKeyboard, type KeyboardStyle, type KeyHighlight, type LabelMode } from './keyboard-renderer'
import { isBlack, laneAt, noteName, tileRect, type Stage } from './keyboard-layout'
import { zoneAt, type ChartNote } from './chart'
import { pressInstruction, settingLabel } from '@/songs/zones'
import type { GameSession } from './session'
import { HAND, P, withAlpha } from '@/theme/palette'
import type { JudgmentKind } from './judge'
import { motionReduced, useSettings } from '@/store/settings'

/** The start tile's slow pulse, 0..1; held steady when motion is reduced. */
const breathe = () => (motionReduced() ? 0.6 : Math.sin(performance.now() / 180) ** 2)

export type StageView = {
  session: GameSession
  pxPerMs: number
  labels: LabelMode
  /** The GX49's octave setting as last detected from its notes (null = unknown). */
  deviceSetting: number | null
  /** Software octave mode: Keyfall shifts the keys itself, so no button instructions. */
  autoOctave?: boolean
  /** One-hand runs: hide the other hand's outlines instead of showing them faintly. */
  hideOther?: boolean
  /** A card covers the top of the highway (it shows the octave check itself): no banners. */
  cardOpen?: boolean
  /** Song time of the last note that told us where the keyboard is. */
  rangeSeenAt?: number
  pressed: ReadonlyMap<number, number> // live keys -> velocity
  pedalDown: boolean
  outlines: boolean
  style: KeyboardStyle
}

const LABEL_TEXT: Record<JudgmentKind, string> = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss', wrong: 'Wrong' }
const TAP_FADE_MS = 120
const LABEL_MS = 300
const GHOST_MS = 320
const FLASH_MS = 160

const rgba = withAlpha

/**
 * Draws one frame of the game: highway, tiles, strike line, keyboard and the GX49-style
 * control strip. Everything is derived from the session clock; nothing accumulates per frame.
 */
export function drawStage(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView) {
  const { session } = v
  const now = session.now()
  const { width: W, height: H, strikeY } = stage
  const chart = session.chart
  const judge = session.judge
  const msVisible = strikeY / v.pxPerMs

  ctx.clearRect(0, 0, W, H)

  // --- highway background and lanes ---
  ctx.fillStyle = P.highway
  ctx.fillRect(0, 0, W, strikeY)
  for (const k of stage.keys) {
    if (k.black) continue
    ctx.fillStyle = P.ink(P.dark ? 0.025 : 0.035)
    ctx.fillRect(k.x + 1, 0, k.w - 2, strikeY)
  }
  for (const k of stage.keys) {
    if (!k.black) continue
    ctx.fillStyle = P.shade(P.dark ? 0.38 : 0.06)
    ctx.fillRect(k.x, 0, k.w, strikeY)
  }
  for (const k of stage.keys) {
    if (k.midi % 12 !== 0) continue
    ctx.fillStyle = P.ink(0.09)
    ctx.fillRect(Math.round(k.x), 0, 1, strikeY)
  }

  // --- beat and bar lines, measure numbers at the left edge ---
  const yAt = (t: number) => strikeY - (t - now) * v.pxPerMs
  for (const t of chart.beats) {
    const y = yAt(t)
    if (y < 0 || y > strikeY) continue
    ctx.fillStyle = P.ink(0.05)
    ctx.fillRect(stage.keysX, Math.round(y), stage.keysW, 1)
  }
  ctx.font = '600 12px -apple-system, sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (const b of chart.bars) {
    const y = yAt(b.t)
    if (y < -20 || y > strikeY) continue
    ctx.fillStyle = P.ink(0.16)
    ctx.fillRect(stage.keysX, Math.round(y), stage.keysW, 1.5)
    ctx.fillStyle = P.ink(0.55)
    ctx.fillText(b.label, stage.keysX - 8, y)
  }

  // --- range-zone changes: a dashed line where the octave setting changes ---
  for (let zi = 1; zi < chart.zones.length; zi++) {
    const z = chart.zones[zi]
    const y = yAt(z.start)
    if (y < -20 || y > strikeY) continue
    ctx.strokeStyle = rgba(P.hitLine, 0.75)
    ctx.setLineDash([6, 5])
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(stage.keysX, Math.round(y) + 0.5)
    ctx.lineTo(stage.keysX + stage.keysW, Math.round(y) + 0.5)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.font = '700 11px -apple-system, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = rgba(P.hitLine, 0.95)
    const d = z.setting - chart.zones[zi - 1].setting
    ctx.fillText(
      v.autoOctave ? `${settingLabel(z.setting)} here  (automatic)` : `${settingLabel(z.setting)} here  (octave ${d > 0 ? '+' : '−'}${Math.abs(d) > 1 ? ` ×${Math.abs(d)}` : ''})`,
      stage.keysX + 8,
      y - 3,
    )
  }

  // --- pedal lane ---
  const pl = stage.pedal
  ctx.fillStyle = P.shade(P.dark ? 0.25 : 0.04)
  ctx.fillRect(pl.x, 0, pl.w, strikeY)
  for (const p of chart.pedal) {
    const y0 = yAt(p.end)
    const y1 = Math.min(strikeY, yAt(p.start))
    if (y1 < 0 || y0 > strikeY) continue
    ctx.fillStyle = rgba(P.hitLine, 0.35)
    ctx.beginPath()
    ctx.roundRect(pl.x + 3, Math.max(0, y0), pl.w - 6, y1 - Math.max(0, y0), 3)
    ctx.fill()
  }

  // --- tiles ---
  const visible = chart.notes.filter((n) => n.end >= now - 1500 && n.start <= now + msVisible)
  if (session.mode !== 'blind') {
    drawChordBridges(ctx, stage, v, visible, now)
    for (const n of visible) drawTile(ctx, stage, v, n, now)
  }

  // --- strike line ---
  const glow = ctx.createLinearGradient(0, strikeY - 18, 0, strikeY)
  glow.addColorStop(0, rgba(P.hitLine, 0))
  glow.addColorStop(1, rgba(P.hitLine, 0.22))
  ctx.fillStyle = glow
  ctx.fillRect(stage.keysX, strikeY - 18, stage.keysW, 18)

  // --- wrong-key ghosts ---
  const fx = session.effects
  fx.ghosts = fx.ghosts.filter((g) => now - g.t < GHOST_MS || session.phase !== 'playing')
  for (const g of fx.ghosts) {
    const k = stage.byMidi.get(g.midi)
    if (!k) continue
    const a = session.phase === 'playing' ? 1 - (now - g.t) / GHOST_MS : 0.8
    ctx.fillStyle = rgba(P.wrong, 0.85 * a)
    ctx.beginPath()
    ctx.roundRect(k.x + 1, strikeY - 22, k.w - 2, 20, 4)
    ctx.fill()
  }

  // --- keyboard ---
  const kbLowest = stage.keys[0].midi
  const pressed = new Map<number, KeyHighlight>()
  const wrong = new Set<number>()
  for (const [midi, vel] of v.pressed) {
    const fxKey = fx.keys.get(midi)
    pressed.set(midi, { color: fxKey?.color ?? '#9aa3b8', strength: vel / 127 })
    if (fxKey?.wrong) wrong.add(midi)
  }
  // Pre-glow: about one beat before a tile arrives, its key glows faintly in the hand colour.
  const preGlow = new Map<number, KeyHighlight>()
  if (session.mode !== 'listen') {
    for (const n of visible) {
      if (!n.judged || n.lowest !== kbLowest || judge.state[n.i].status !== 'pending') continue
      const lead = n.start - now
      if (lead > chart.beatMs || lead < -60) continue
      const strength = session.isStartTile(n) ? 0.6 + 0.4 * breathe() : 1 - Math.max(0, lead) / chart.beatMs
      const cur = preGlow.get(n.midi)
      if (!cur || cur.strength < strength) preGlow.set(n.midi, { color: HAND[n.hand], strength })
    }
  } else {
    for (const n of visible) if (n.judged && n.lowest === kbLowest && n.start <= now && now < n.end) pressed.set(n.midi, { color: HAND[n.hand], strength: 0.8 })
  }
  ctx.save()
  ctx.translate(stage.keysX, strikeY)
  drawKeyboard(ctx, {
    lowest: stage.keys[0].midi,
    count: stage.keys.length,
    width: stage.keysW,
    height: stage.keyboardH,
    style: v.style,
    labels: v.labels,
    pressed,
    glow: preGlow,
    wrong,
    noHitLine: true,
  })
  ctx.restore()
  ctx.fillStyle = P.keyBed
  ctx.fillRect(stage.pedal.x, strikeY, stage.pedal.w, stage.keyboardH)
  ctx.fillStyle = P.hitLine
  ctx.fillRect(stage.keysX, strikeY - 1, stage.keysW, 2.5)

  drawControlStrip(ctx, stage, v)

  // --- judgment labels, just above the key that was played ---
  fx.labels = fx.labels.filter((l) => now - l.t < LABEL_MS && now >= l.t - 50)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.font = '700 14px -apple-system, sans-serif'
  for (const l of fx.labels) {
    const k = stage.byMidi.get(l.midi)
    if (!k) continue
    const p = (now - l.t) / LABEL_MS
    const still = motionReduced()
    // Hit accent: a thin ring that opens out from a clean hit at the strike line.
    if (!still && (l.kind === 'perfect' || l.kind === 'great') && p >= 0) {
      ctx.strokeStyle = rgba(P.labels[l.kind], 0.55 * (1 - p))
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.ellipse(k.x + k.w / 2, strikeY, k.w * (0.45 + p * 0.5), 5 + p * 7, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.fillStyle = rgba(P.labels[l.kind], 1 - Math.max(0, p))
    ctx.fillText(LABEL_TEXT[l.kind], k.x + k.w / 2, strikeY - 28 - (still ? 0 : p * 16))
  }

  // --- range banners: an octave change coming up, the keyboard on the wrong octave, notes off the keys ---
  if (session.mode !== 'listen' && !v.cardOpen) {
    const zone = zoneAt(chart, now)
    const next = chart.zones.find((z) => z.start > now)
    const lead = next ? next.start - now : Infinity
    const dev = v.autoOctave ? null : knownSetting(v, now)
    const zi = chart.zones.indexOf(zone)
    const since = now - zone.start
    if (v.autoOctave && zi > 0 && since >= 0 && since < 2000) {
      pill(ctx, stage, 12, `Keys shifted to ${settingLabel(zone.setting).toLowerCase()} for you`, 'muted')
    } else if (v.autoOctave && next && lead < Math.max(3000, chart.beatMs * 3)) {
      pill(ctx, stage, 12, `Keys shift ${next.setting > zone.setting ? 'up' : 'down'} to ${settingLabel(next.setting).toLowerCase()} at the dashed line · no buttons needed`, 'muted')
    } else if (!v.autoOctave && next && lead < Math.max(4000, chart.beatMs * 4)) {
      const secs = Math.max(0, lead / 1000)
      pill(ctx, stage, 12, `${pressInstruction(zone.setting, next.setting)} at the dashed line · ${secs.toFixed(1)} s`, 'amber')
    } else if (dev !== null && dev !== zone.setting && session.phase !== 'finished') {
      pill(ctx, stage, 12, `Your GX49 seems to be at ${settingLabel(dev).toLowerCase()}. ${pressInstruction(dev, zone.setting)}.`, 'amber')
    } else {
      const upcoming = chart.notes.find((n) => n.active && !n.inRange && n.start > now && n.start < now + 3000)
      if (upcoming) {
        const above = upcoming.midi > upcoming.lowest + stage.keys.length - 1
        pill(ctx, stage, 12, `${noteName(upcoming.midi)} is ${above ? 'above' : 'below'} the keyboard here: shown at the ${above ? 'right' : 'left'} edge, not scored`, 'muted')
      }
    }
  }

  // --- start tile hint / failure freeze ---
  if (session.phase === 'ready' && session.mode !== 'listen') {
    const first = judge.nextChord()
    const names = first?.map((n) => noteName(n.midi)).join(' + ') ?? ''
    const text = session.o.countIn ? `Press Space to count in, or play ${names} to start` : `Play ${names} to start`
    ctx.font = '600 16px -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(text).width + 36
    const cx = stage.keysX + stage.keysW / 2
    ctx.fillStyle = rgba(P.chrome, 0.9)
    ctx.beginPath()
    ctx.roundRect(cx - tw / 2, 54, tw, 36, 18)
    ctx.fill()
    ctx.fillStyle = P.foreground
    ctx.fillText(text, cx, 72)
  }
  if (session.phase === 'failed' && fx.failure) {
    ctx.fillStyle = P.shade(0.45)
    ctx.fillRect(0, 0, W, strikeY)
    const k = stage.byMidi.get(fx.failure.midi)
    if (k) {
      ctx.strokeStyle = P.wrong
      ctx.lineWidth = 3
      ctx.strokeRect(k.x + 1.5, 0, k.w - 3, H - 2)
    }
  }

  drawMinimap(ctx, stage, v, now, msVisible)

  if (v.outlines) {
    ctx.lineWidth = 1
    for (const k of stage.keys) {
      ctx.strokeStyle = k.black ? 'rgba(255,80,200,0.7)' : 'rgba(80,255,170,0.6)'
      ctx.strokeRect(k.x + 0.5, 0.5, k.w - 1, H - 1)
    }
  }
}

function drawTile(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView, n: ChartNote, now: number) {
  const { session } = v
  const st = session.judge.state[n.i]
  const minH = Math.max(10, stage.keys[0].w * 0.45)
  if (!n.inRange) return n.active ? drawOutOfRange(ctx, stage, v, n, now, minH) : undefined
  const r = tileRect(stage, n.midi, n.start, n.end, now, v.pxPerMs, minH, n.lowest)
  if (!r) return
  const color = HAND[n.hand]
  if (!n.active) {
    // The hand not being practised: a faint outline so the music's shape stays visible.
    if (v.hideOther) return
    ctx.strokeStyle = rgba(color, 0.32)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(r.x + 2.5, r.y + 0.5, r.w - 5, r.h - 1, Math.min(6, r.w * 0.3))
    ctx.stroke()
    return
  }
  const black = isBlack(n.midi)
  const inset = black ? 1 : 2.5
  const x = r.x + inset
  const w = r.w - inset * 2
  const radius = Math.min(6, w * 0.3)

  if (st.status === 'missed') {
    ctx.fillStyle = rgba(P.missed, Math.max(0, 0.7 - Math.max(0, now - n.start - 130) / 1200))
    ctx.beginPath()
    ctx.roundRect(x, r.y, w, r.h, radius)
    ctx.fill()
    return
  }

  if (st.status === 'hit') {
    const since = now - (st.hitAt ?? now)
    if (n.tap) {
      // Flash, then shrink and fade into the key.
      const p = Math.min(1, since / TAP_FADE_MS)
      if (p >= 1) return
      const h = r.h * (1 - p)
      ctx.fillStyle = rgba('#ffffff', 0.9 * (1 - p))
      ctx.beginPath()
      ctx.roundRect(x, stage.strikeY - h, w, h, radius)
      ctx.fill()
      return
    }
    // Hold: the unplayed part stays on the timeline (its top edge is the release moment)
    // and feeds into the key; a narrow meter locked to the strike line fills with progress.
    const top = Math.min(stage.strikeY, r.y)
    const progress = session.judge.holdProgress(n, now)
    const released = st.releasedAt !== undefined
    const remaining = stage.strikeY - top
    if (remaining > 0) {
      ctx.fillStyle = released ? rgba(color, 0.2) : rgba(color, 0.62)
      ctx.beginPath()
      ctx.roundRect(x, top, w, remaining, [radius, radius, 0, 0])
      ctx.fill()
    }
    // The meter shows while the hold is active, and briefly after an early release (marked short).
    const early = released && st.releasedAt! < n.end - 80
    const showMeter = (!released && now < n.end) || (early && now - st.releasedAt! < 500)
    if (showMeter) {
      const meterH = Math.min(stage.strikeY * 0.5, (n.end - n.start) * v.pxPerMs)
      const mw = Math.max(3, Math.min(6, w * 0.22))
      const mx = x + (w - mw) / 2
      ctx.fillStyle = P.ink(0.14)
      ctx.fillRect(mx, stage.strikeY - meterH, mw, meterH)
      ctx.fillStyle = early ? P.ink(0.4) : P.ink(0.9)
      ctx.fillRect(mx, stage.strikeY - meterH * progress, mw, meterH * progress)
    }
    const ended = now >= n.end
    if (ended && !released) {
      // Completed and still held: overrun line until release.
      ctx.fillStyle = rgba(color, 0.9)
      ctx.fillRect(x, stage.strikeY - 5, w, 2)
    }
    const completedAt = released ? (st.releasedAt! >= n.end - 80 ? st.releasedAt! : null) : ended ? n.end : null
    if (completedAt !== null && now - completedAt < FLASH_MS) {
      ctx.fillStyle = rgba('#ffffff', 0.8 * (1 - (now - completedAt) / FLASH_MS))
      ctx.beginPath()
      ctx.roundRect(x - 2, stage.strikeY - 26, w + 4, 24, radius)
      ctx.fill()
    }
    return
  }

  // Pending tile
  const start = session.isStartTile(n)
  const pulse = start ? 0.75 + 0.25 * breathe() : 1
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  g.addColorStop(0, rgba(color, 0.78 * pulse))
  g.addColorStop(1, rgba(color, 1 * pulse))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.roundRect(x, r.y, w, r.h, radius)
  ctx.fill()
  // Bright bottom edge: the press moment.
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.fillRect(x + 1, r.bottom - 3, w - 2, 2)
  if (!n.tap && r.h > 26) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.fillRect(x + 1, r.y + 1, w - 2, 1.5) // top edge: the release moment
  }
  if (n.finger && w > 12 && r.h > 18 && useSettings.getState().fingerNumbers) {
    ctx.fillStyle = 'rgba(10,14,30,0.85)'
    ctx.font = `700 ${Math.min(14, w * 0.6)}px -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillText(String(n.finger), x + w / 2, r.bottom - 5)
  }
}

function drawChordBridges(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView, notes: ChartNote[], now: number) {
  const byChord = new Map<number, ChartNote[]>()
  for (const n of notes) {
    if (!n.judged || v.session.judge.state[n.i].status !== 'pending') continue
    ;(byChord.get(n.chord) ?? byChord.set(n.chord, []).get(n.chord)!).push(n)
  }
  for (const group of byChord.values()) {
    if (group.length < 2) continue
    const rects = group.map((n) => laneAt(stage, n.midi, n.lowest)!).filter(Boolean)
    if (!rects.length) continue
    const x0 = Math.min(...rects.map((k) => k.x + k.w / 2))
    const x1 = Math.max(...rects.map((k) => k.x + k.w / 2))
    const y = stage.strikeY - (group[0].start - now) * v.pxPerMs
    const hands = new Set(group.map((n) => n.hand))
    ctx.fillStyle = hands.size > 1 ? P.ink(0.22) : rgba(HAND[group[0].hand], 0.35)
    ctx.fillRect(x0, y - 7, x1 - x0, 3)
  }
}

/** Notes outside the current range: a muted chip at the nearest edge with the note name. */
function drawOutOfRange(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView, n: ChartNote, now: number, minH: number) {
  const above = n.midi > n.lowest + stage.keys.length - 1
  const w = Math.max(30, stage.keys[0].w * 1.3)
  const x = above ? stage.keysX + stage.keysW - w - 2 : stage.keysX + 2
  const bottom = stage.strikeY - (n.start - now) * v.pxPerMs
  const h = Math.max(minH, (n.end - n.start) * v.pxPerMs)
  if (bottom < 0 || bottom - h > stage.strikeY) return
  ctx.fillStyle = rgba(P.folded, 0.35)
  ctx.strokeStyle = rgba(P.folded, 0.8)
  ctx.setLineDash([3, 3])
  ctx.beginPath()
  ctx.roundRect(x, bottom - h, w, h, 4)
  ctx.fill()
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = P.foreground
  ctx.font = '600 10px -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillText(`${above ? '▶' : '◀'} ${noteName(n.midi)}`, x + w / 2, bottom - 3)
}

/** Left strip drawn like the GX49's control area: pitch and mod wheels, octave LEDs, pedal icon. */
function drawControlStrip(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView) {
  const { x, w } = stage.strip
  const y = stage.strikeY
  const h = stage.keyboardH
  ctx.fillStyle = P.device
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = P.deviceFace
  ctx.fillRect(x, y, w, 2)

  // Wheels
  const ww = Math.min(14, w * 0.16)
  const wh = h * 0.42
  const wy = y + h * 0.36
  for (const [i, label] of ['PITCH', 'MOD'].entries()) {
    const wx = x + w * 0.2 + i * (ww + w * 0.14)
    ctx.strokeStyle = P.ink(0.35)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(wx, wy, ww, wh, ww / 2)
    ctx.stroke()
    ctx.fillStyle = P.ink(0.45)
    ctx.font = '600 7px -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillText(label, wx + ww / 2, wy + wh + 4)
  }

  // Octave LEDs: -3..+3, lit at the setting this part of the song needs; a ring marks the
  // keyboard's detected setting when it differs.
  const oct = zoneAt(v.session.chart, v.session.now()).setting
  const dev = v.autoOctave ? null : knownSetting(v, v.session.now())
  const ledY = y + h * 0.14
  const span = w * 0.8
  ctx.font = '600 8px -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillStyle = P.ink(0.6)
  ctx.fillText(`${v.autoOctave ? 'AUTO' : 'OCT'} ${oct > 0 ? '+' : ''}${oct}`, x + w / 2, ledY - 4)
  for (let i = -3; i <= 3; i++) {
    const cx = x + w * 0.1 + ((i + 3) / 6) * span
    const lit = i === oct
    ctx.fillStyle = lit ? (i === 0 ? P.ledOn : P.primary) : P.ink(0.14)
    ctx.beginPath()
    ctx.arc(cx, ledY + 3, lit ? 3.2 : 2.4, 0, Math.PI * 2)
    ctx.fill()
    if (dev !== null && dev !== oct && i === dev) {
      ctx.strokeStyle = rgba(P.labels.wrong, 0.9)
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(cx, ledY + 3, 4.6, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // Pedal icon
  const px = x + w / 2
  const py = y + h - 16
  ctx.fillStyle = v.pedalDown ? P.primary : P.ink(0.16)
  ctx.beginPath()
  ctx.roundRect(px - 9, py - 6, 18, 10, [5, 5, 2, 2])
  ctx.fill()
}

/**
 * The keyboard's octave setting as far as the notes show it. Just past a change line nothing
 * has been played in the new zone yet, so the old reading says nothing either way.
 */
function knownSetting(v: StageView, now: number): number | null {
  const chart = v.session.chart
  const zone = zoneAt(chart, now)
  if (v.deviceSetting === null) return null
  return zone.start <= chart.zones[0].start || (v.rangeSeenAt ?? -Infinity) >= zone.start ? v.deviceSetting : null
}

function pill(ctx: CanvasRenderingContext2D, stage: Stage, y: number, msg: string, tone: 'amber' | 'muted') {
  ctx.font = '600 13px -apple-system, sans-serif'
  const w = ctx.measureText(msg).width + 28
  const x = stage.keysX + (stage.keysW - w) / 2
  ctx.fillStyle = tone === 'amber' ? rgba(P.hitLine, P.dark ? 0.16 : 0.22) : rgba(P.folded, 0.2)
  ctx.beginPath()
  ctx.roundRect(x, y, w, 28, 14)
  ctx.fill()
  ctx.fillStyle = tone === 'amber' ? P.pillFg : P.pillMutedFg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(msg, x + w / 2, y + 14)
}

/**
 * 88-key overview at the top right of the highway: the full piano (A0–C8), the 49 keys in play
 * now, and where the notes on screen sit. Static between frames except the note marks.
 */
function drawMinimap(ctx: CanvasRenderingContext2D, stage: Stage, v: StageView, now: number, msVisible: number) {
  const LOW = 21
  const HIGH = 108
  const whites: number[] = []
  for (let m = LOW; m <= HIGH; m++) if (!isBlack(m)) whites.push(m)
  const w = Math.min(300, stage.keysW * 0.28)
  if (w < 120) return
  const kw = w / whites.length
  const h = 16
  const x0 = stage.keysX + stage.keysW - w - 12
  const y0 = 50
  const xOf = (m: number) => {
    const wi = whites.findIndex((x) => x >= m)
    return isBlack(m) ? x0 + wi * kw - kw * 0.3 : x0 + wi * kw
  }
  ctx.fillStyle = P.shade(P.dark ? 0.35 : 0.06)
  ctx.beginPath()
  ctx.roundRect(x0 - 4, y0 - 4, w + 8, h + 8, 6)
  ctx.fill()
  ctx.fillStyle = P.ink(0.22)
  ctx.fillRect(x0, y0, w, h)
  for (let m = LOW; m <= HIGH; m++) {
    if (!isBlack(m)) continue
    ctx.fillStyle = P.shade(P.dark ? 0.7 : 0.35)
    ctx.fillRect(xOf(m), y0, kw * 0.6, h * 0.6)
  }
  // The 49 keys in play (the current zone).
  const zone = zoneAt(v.session.chart, now)
  const lo = zone.lowest
  const hi = lo + stage.keys.length - 1
  const zx0 = xOf(Math.max(LOW, lo))
  const zx1 = xOf(Math.min(HIGH, hi)) + kw
  ctx.strokeStyle = P.primary
  ctx.lineWidth = 1.5
  ctx.strokeRect(zx0 + 0.5, y0 - 1.5, zx1 - zx0 - 1, h + 3)
  // Notes on screen now.
  for (const n of v.session.chart.notes) {
    if (n.end < now || n.start > now + msVisible) continue
    if (n.midi < LOW || n.midi > HIGH) continue
    ctx.fillStyle = n.active ? HAND[n.hand] : P.ink(0.35)
    ctx.fillRect(xOf(n.midi), y0 + h - 5, Math.max(2, isBlack(n.midi) ? kw * 0.6 : kw - 0.5), 4)
  }
}
