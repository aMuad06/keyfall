import { virtualMidi } from './bus'

/**
 * Dev-only computer-keyboard piano: A W S E D F T G Y H U J K play one octave
 * (white keys on the home row), Z / X shift octave, Shift holds the sustain pedal.
 * Goes through the same input bus as real MIDI.
 */
const LAYOUT = 'awsedftgyhujk'

export function installDevKeys(getBase: () => number): () => void {
  let octave = 0
  const down = new Map<string, number>()
  const onDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return
    if (e.key === 'Shift') return virtualMidi.pedal(true)
    const k = e.key.toLowerCase()
    if (k === 'z') octave--
    else if (k === 'x') octave++
    const i = LAYOUT.indexOf(k)
    if (i < 0 || down.has(k)) return
    const note = getBase() + octave * 12 + i
    down.set(k, note)
    virtualMidi.noteOn(note, 96)
  }
  const onUp = (e: KeyboardEvent) => {
    if (e.key === 'Shift') return virtualMidi.pedal(false)
    const k = e.key.toLowerCase()
    const note = down.get(k)
    if (note === undefined) return
    down.delete(k)
    virtualMidi.noteOff(note)
  }
  const onBlur = () => {
    for (const n of down.values()) virtualMidi.noteOff(n)
    down.clear()
  }
  window.addEventListener('keydown', onDown)
  window.addEventListener('keyup', onUp)
  window.addEventListener('blur', onBlur)
  return () => {
    onBlur()
    window.removeEventListener('keydown', onDown)
    window.removeEventListener('keyup', onUp)
    window.removeEventListener('blur', onBlur)
  }
}
