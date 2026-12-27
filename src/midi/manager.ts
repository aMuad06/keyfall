import { KNOWN_PROFILES } from '@/devices'
import { useDevice } from '@/store/device'
import { inputBus } from './bus'
import { matchPorts, type PortInfo } from './match'

type Callbacks = { onDisconnect: (port: PortInfo) => void; onConnect: (port: PortInfo) => void }

/**
 * Owns Web MIDI access. Listens to candidate ports (the manual choice, or every port
 * matching a known profile), and locks onto whichever one first sends a note, so a
 * keyboard exposing several ports (e.g. a DAW port) doesn't double up.
 */
export class MidiManager {
  private access: MIDIAccess | null = null
  private listening = new Map<string, MIDIInput>()
  private notePortId: string | null = null
  private connectedId: string | null = null

  constructor(private cb: Callbacks) {}

  async start(): Promise<void> {
    if (!navigator.requestMIDIAccess) {
      useDevice.setState({ midiStatus: 'unsupported' })
      return
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false })
    } catch {
      useDevice.setState({ midiStatus: 'denied' })
      return
    }
    this.access.onstatechange = () => this.refresh()
    this.refresh()
  }

  /** null = automatic detection. */
  selectPort(name: string | null) {
    useDevice.setState({ manualPortName: name })
    this.notePortId = null
    this.refresh()
  }

  private refresh() {
    if (!this.access) return
    const inputs = [...this.access.inputs.values()].filter((i) => i.state === 'connected')
    const ports: PortInfo[] = inputs.map((i) => ({ id: i.id, name: i.name ?? 'Unknown port', manufacturer: i.manufacturer ?? undefined }))
    const { manualPortName } = useDevice.getState()

    const matches = matchPorts(ports, KNOWN_PROFILES)
    const autoPortId = matches[0]?.port.id ?? null
    const candidates = manualPortName
      ? ports.filter((p) => p.name === manualPortName)
      : matches.map((m) => m.port)

    // Attach to candidates, detach from everything else.
    const wanted = new Set(candidates.map((p) => p.id))
    for (const [id, input] of this.listening) {
      if (!wanted.has(id)) {
        input.onmidimessage = null
        this.listening.delete(id)
      }
    }
    for (const input of inputs) {
      if (wanted.has(input.id) && !this.listening.has(input.id)) {
        input.onmidimessage = (e) => this.onMessage(input.id, e)
        this.listening.set(input.id, input)
        // Opening explicitly surfaces a port another app holds exclusively (rare on macOS,
        // where CoreMIDI shares ports, but possible with some drivers).
        input.open().then(
          () => useDevice.getState().busyPort === input.name && useDevice.setState({ busyPort: null }),
          () => useDevice.setState({ busyPort: input.name ?? 'The keyboard' }),
        )
      }
    }
    if (this.notePortId && !wanted.has(this.notePortId)) this.notePortId = null

    // The "active" port: the note-locked one, else the best candidate.
    const active = ports.find((p) => p.id === this.notePortId) ?? candidates[0] ?? null
    const previous = this.connectedId ? useDevice.getState().activePort : null
    // Only a port that physically vanished is a disconnect; switching ports (note lock,
    // manual choice) is not.
    if (previous && !ports.some((p) => p.id === previous.id)) this.cb.onDisconnect(previous)
    if (active && this.connectedId === null) this.cb.onConnect(active)
    this.connectedId = active?.id ?? null

    useDevice.setState({
      ports,
      autoPortId,
      activePort: active,
      midiStatus: active ? 'connected' : 'searching',
    })
  }

  private onMessage(portId: string, e: MIDIMessageEvent) {
    const data = e.data
    if (!data) return
    const isNote = (data[0] & 0xe0) === 0x80 // 0x8n or 0x9n
    if (isNote) {
      if (this.notePortId === null) {
        this.notePortId = portId
        if (this.connectedId !== portId) this.refresh()
      } else if (this.notePortId !== portId) {
        return // notes from a secondary port of the same device
      }
    }
    // event.timeStamp shares the performance.now() clock and marks arrival, not handler time.
    inputBus.receive(data, e.timeStamp, 'midi')
  }
}
