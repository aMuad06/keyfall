import { inputBus, type BusEvent } from './bus'
import { CC_SUSTAIN } from './messages'
import { useSettings, updateSettings, type MidiAction, type MidiBinding } from '@/store/settings'

/**
 * MIDI Learn (spec §5.4): physical buttons, knobs or pads mapped to app controls.
 * A control is a CC (button press = value rising past 64, or any value for a button that
 * only sends 127) or a program change. Sustain (CC64) always goes to the piano: it can
 * never be learned. Notes are never controls either: they are the music.
 */
export const ACTIONS: { id: MidiAction; label: string; key: string }[] = [
  { id: 'playPause', label: 'Play / pause', key: 'Space' },
  { id: 'restart', label: 'Restart section', key: 'R' },
  { id: 'toggleLoop', label: 'Toggle loop', key: 'L' },
  { id: 'slower', label: 'Slow down', key: '←' },
  { id: 'faster', label: 'Speed up', key: '→' },
  { id: 'toggleWait', label: 'Toggle wait mode', key: 'W' },
]

type Handler = (action: MidiAction) => void
const handlers = new Set<Handler>()
let learning: { action: MidiAction; done: (b: MidiBinding | null) => void } | null = null
const ccHigh = new Map<string, boolean>() // per channel:cc, whether the last value was >= 64

export function bindingFor(e: BusEvent): MidiBinding | null {
  if (e.type === 'program') return { kind: 'program', channel: e.channel, number: e.program }
  if (e.type === 'cc' && e.controller !== CC_SUSTAIN) return { kind: 'cc', channel: e.channel, number: e.controller }
  return null
}

export const sameBinding = (a: MidiBinding, b: MidiBinding) => a.kind === b.kind && a.channel === b.channel && a.number === b.number

export function describeBinding(b: MidiBinding | undefined): string {
  if (!b) return 'Not set'
  return b.kind === 'cc' ? `CC ${b.number} · ch ${b.channel}` : `Program ${b.number + 1} · ch ${b.channel}`
}

/** Is this event a "press" of its control? CCs fire on the rising edge so a held button acts once. */
function isPress(e: BusEvent): boolean {
  if (e.type === 'program') return true
  if (e.type !== 'cc') return false
  const key = `${e.channel}:${e.controller}`
  const high = e.value >= 64
  const was = ccHigh.get(key) ?? false
  ccHigh.set(key, high)
  return high && !was
}

/** Wait for the next CC or program change and assign it to `action`. Resolves null on cancel. */
export function learn(action: MidiAction): Promise<MidiBinding | null> {
  learning?.done(null)
  return new Promise((resolve) => {
    learning = { action, done: resolve }
  })
}

export function cancelLearn() {
  learning?.done(null)
  learning = null
}

export function assign(action: MidiAction, b: MidiBinding | null) {
  const map = { ...useSettings.getState().midiLearn }
  // One control, one action: a control learned again moves to the new action.
  for (const k of Object.keys(map) as MidiAction[]) if (b && map[k] && sameBinding(map[k]!, b)) delete map[k]
  if (b) map[action] = b
  else delete map[action]
  updateSettings({ midiLearn: map })
}

/** The game screen listens here while it is open. Returns an unsubscribe. */
export function onControl(fn: Handler): () => void {
  handlers.add(fn)
  return () => handlers.delete(fn)
}

let installed = false
export function installControls() {
  if (installed) return
  installed = true
  inputBus.subscribe((e) => {
    const b = bindingFor(e)
    if (!b) return
    if (learning) {
      if (e.type === 'cc' && e.value === 0) return // a button's release: wait for its press
      const l = learning
      learning = null
      ccHigh.set(`${b.channel}:${b.number}`, e.type === 'cc' && e.value >= 64)
      assign(l.action, b)
      l.done(b)
      return
    }
    if (!isPress(e)) return
    const map = useSettings.getState().midiLearn
    for (const k of Object.keys(map) as MidiAction[]) {
      if (sameBinding(map[k]!, b)) for (const h of handlers) h(k)
    }
  })
}
