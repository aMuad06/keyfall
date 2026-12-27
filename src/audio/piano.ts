import * as Tone from 'tone'
import { SustainTracker } from './sustain'

type Layer = { id: string; minVelocity: number; maxVelocity: number }
type Manifest = { layers: Layer[]; notes: { name: string; file: string; midi: number }[] }

/** sfz amp_veltrack from the Salamander instrument definition: how much velocity scales loudness. */
const VELTRACK = 0.73
/** Damper release time in seconds (Salamander's sfz uses 1.0; slightly shorter feels tighter). */
const RELEASE = 0.8

const hz = (note: number) => Tone.Frequency(note, 'midi').toFrequency()

export type LoadProgress = { loaded: number; total: number }

/**
 * Sampled grand piano: one Tone.Sampler per velocity layer, pedal handled by SustainTracker.
 * noteOn/noteOff are synchronous and schedule at the current audio time.
 */
export class Piano {
  readonly output: Tone.Volume
  private layers: { layer: Layer; sampler: Tone.Sampler; urls: Record<number, Tone.ToneAudioBuffer> }[] = []
  private players = new Map<number, PlaybackVoice>()
  private voiceLayer = new Map<number, Tone.Sampler>() // note -> sampler currently sounding it
  private sustain = new SustainTracker()
  private loaded = false
  private bendCents = 0

  /** Call after initAudioContext(), so Tone is already on the app's native context. */
  constructor() {
    this.output = new Tone.Volume(0).toDestination()
  }

  get isLoaded() {
    return this.loaded
  }

  get pedalDown() {
    return this.sustain.pedal
  }

  /**
   * quality 'light' loads two of the five velocity layers (soft, loud) for less memory and a
   * faster start; each covers half the velocity range.
   */
  async load(baseUrl: string, onProgress?: (p: LoadProgress) => void, quality: 'full' | 'light' = 'full'): Promise<void> {
    const manifest: Manifest = await (await fetch(`${baseUrl}/manifest.json`)).json()
    if (quality === 'light' && manifest.layers.length > 2) {
      const pick = [manifest.layers[1], manifest.layers[manifest.layers.length - 2]]
      manifest.layers = [
        { ...pick[0], minVelocity: 1, maxVelocity: 74 },
        { ...pick[1], minVelocity: 75, maxVelocity: 127 },
      ]
    }
    this.unload()
    const total = manifest.layers.length * manifest.notes.length
    let loaded = 0
    await Promise.all(
      manifest.layers.map(async (layer) => {
        const urls: Record<number, Tone.ToneAudioBuffer> = {}
        // Load each buffer ourselves so progress is per file, then hand them to the sampler.
        await Promise.all(
          manifest.notes.map(async (n) => {
            const buf = await Tone.ToneAudioBuffer.fromUrl(`${baseUrl}/${layer.id}/${n.file}`)
            urls[n.midi] = buf
            onProgress?.({ loaded: ++loaded, total })
          }),
        )
        const sampler = new Tone.Sampler({ urls, release: RELEASE }).connect(this.output)
        this.layers.push({ layer, sampler, urls })
      }),
    )
    this.layers.sort((a, b) => a.layer.minVelocity - b.layer.minVelocity)
    this.loaded = true
  }

  /** Drop loaded samples (before loading again at another quality). */
  private unload() {
    this.panic()
    for (const { sampler } of this.layers) sampler.dispose()
    for (const p of this.players.values()) p.dispose()
    this.layers = []
    this.players.clear()
    this.voiceLayer.clear()
    this.loaded = false
  }

  private samplerFor(velocity: number): Tone.Sampler | undefined {
    return (this.layers.find((l) => velocity <= l.layer.maxVelocity) ?? this.layers.at(-1))?.sampler
  }

  /** velocity 1..127. Returns the audio-context time the note was scheduled at, or null if silent. */
  noteOn(note: number, velocity: number): number | null {
    if (!this.loaded) return null
    const now = Tone.immediate()
    // Re-striking a ringing note: let the old voice fade with the normal damper release.
    if (this.sustain.keyDown(note)) this.voiceLayer.get(note)?.triggerRelease(hz(note), now)
    const sampler = this.samplerFor(velocity)
    if (!sampler) return null
    const v = Math.max(1, Math.min(127, velocity)) / 127
    const gain = 1 - VELTRACK + VELTRACK * v * v
    sampler.triggerAttack(hz(note), now, gain)
    this.voiceLayer.set(note, sampler)
    if (this.bendCents) this.detuneSources(sampler, note)
    return now
  }

  /**
   * Scheduled playback (Listen mode, Score Check): plays at an exact audio-context time,
   * independent of the player's keys and pedal.
   */
  playAt(note: number, velocity: number, when: number, duration: number): void {
    const sampler = this.samplerFor(velocity)
    if (!this.loaded || !sampler) return
    const v = Math.max(1, Math.min(127, velocity)) / 127
    sampler.triggerAttackRelease(hz(note), duration, when, 1 - VELTRACK + VELTRACK * v * v)
  }

  /** Stop every scheduled and sounding voice (used to cancel playback). */
  stopAll(): void {
    const now = Tone.immediate()
    for (const { sampler } of this.layers) sampler.releaseAll(now)
    for (const p of this.players.values()) p.stopAll()
  }

  /**
   * A separate playback voice panned left (-1) to right (1), sharing this piano's sample
   * buffers (no extra memory). Used to play an attempt and the reference side by side.
   */
  player(pan: number): PlaybackVoice | null {
    if (!this.loaded) return null
    let p = this.players.get(pan)
    if (!p) {
      p = new PlaybackVoice(this.layers.map((l) => ({ layer: l.layer, urls: l.urls })), pan, this.output)
      this.players.set(pan, p)
    }
    return p
  }

  noteOff(note: number): void {
    if (this.sustain.keyUp(note)) this.release(note)
  }

  setPedal(down: boolean): void {
    if (down) this.sustain.pedalDown()
    else for (const n of this.sustain.pedalUp()) this.release(n)
  }

  /** Silence everything (device disconnect, leaving a screen). */
  panic(): void {
    for (const n of this.sustain.reset()) this.release(n)
  }

  setVolumeDb(db: number) {
    this.output.volume.value = db
  }

  /**
   * Pitch bend for the player's own notes, in semitones (off by default: a real piano has none).
   * Tone.Sampler keeps its playing sources privately, so this reaches in and sets the
   * native detune on each one; if Tone's internals change it quietly does nothing.
   */
  setBend(semitones: number) {
    this.bendCents = Math.round(semitones * 100)
    for (const [note, sampler] of this.voiceLayer) this.detuneSources(sampler, note)
  }

  private detuneSources(sampler: Tone.Sampler, note: number) {
    try {
      const active = (sampler as unknown as { _activeSources: Map<number, { _source?: AudioBufferSourceNode }[]> })._activeSources
      for (const src of active.get(note) ?? []) src._source?.detune.setTargetAtTime(this.bendCents, Tone.immediate(), 0.005)
    } catch {
      /* internals moved: bend unavailable */
    }
  }

  private release(note: number) {
    const sampler = this.voiceLayer.get(note)
    if (!sampler) return
    sampler.triggerRelease(hz(note), Tone.immediate())
    this.voiceLayer.delete(note)
  }
}

export class PlaybackVoice {
  private samplers: { layer: Layer; sampler: Tone.Sampler }[]
  private panner: Tone.Panner

  constructor(layers: { layer: Layer; urls: Record<number, Tone.ToneAudioBuffer> }[], pan: number, out: Tone.ToneAudioNode) {
    this.panner = new Tone.Panner(pan).connect(out)
    this.samplers = layers.map(({ layer, urls }) => ({ layer, sampler: new Tone.Sampler({ urls, release: RELEASE }).connect(this.panner) }))
  }

  playAt(note: number, velocity: number, when: number, duration: number) {
    const s = (this.samplers.find((l) => velocity <= l.layer.maxVelocity) ?? this.samplers.at(-1))?.sampler
    if (!s) return
    const v = Math.max(1, Math.min(127, velocity)) / 127
    s.triggerAttackRelease(hz(note), duration, when, 1 - VELTRACK + VELTRACK * v * v)
  }

  stopAll() {
    const now = Tone.immediate()
    for (const { sampler } of this.samplers) sampler.releaseAll(now)
  }

  dispose() {
    for (const { sampler } of this.samplers) sampler.dispose()
    this.panner.dispose()
  }
}
