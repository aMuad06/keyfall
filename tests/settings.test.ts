// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A fake main-process store standing in for window.keyfall.store. */
const disk = new Map<string, unknown>()

describe('settings persistence', () => {
  beforeEach(() => {
    disk.clear()
    vi.resetModules()
    ;(window as unknown as { keyfall: unknown }).keyfall = {
      store: { get: async (k: string) => structuredClone(disk.get(k)), set: async (k: string, v: unknown) => void disk.set(k, structuredClone(v)) },
    }
  })

  it('defaults on first launch, saves every change, and loads them back after a restart', async () => {
    let S = await import('@/store/settings')
    await S.loadSettings()
    expect(S.useSettings.getState()).toMatchObject({ theme: 'night', octaveMode: 'software', pitchBend: false })
    S.updateSettings({ theme: 'sakura', judging: { timing: 'tight', hold: 'relaxed', ornaments: 'lenient' }, octaveMode: 'manual' })
    await Promise.resolve()
    expect(disk.get('settings')).toMatchObject({ theme: 'sakura', octaveMode: 'manual' })
    expect(document.documentElement.dataset.theme).toBe('sakura')

    vi.resetModules() // "restart"
    S = await import('@/store/settings')
    await S.loadSettings()
    expect(S.useSettings.getState()).toMatchObject({ theme: 'sakura', octaveMode: 'manual', judging: { timing: 'tight', hold: 'relaxed', ornaments: 'lenient' } })
    const { judging } = await import('@/grading/judging')
    expect(judging().timing).toBe('tight')
    const { octaveMode } = await import('@/midi/octave')
    expect(octaveMode()).toBe('manual')
  })

  it('fills in settings added in later versions without losing stored ones', async () => {
    disk.set('settings', { theme: 'emerald', judging: { timing: 'forgiving' } })
    const S = await import('@/store/settings')
    await S.loadSettings()
    expect(S.useSettings.getState()).toMatchObject({ theme: 'emerald', judging: { timing: 'forgiving', hold: 'standard', ornaments: 'strict' }, midiLearn: {}, fingerNumbers: true })
  })

  it('colour-blind and swapped hand colours reach the canvas palette', async () => {
    const S = await import('@/store/settings')
    await S.loadSettings()
    S.updateSettings({ handColors: 'colorblind' })
    expect(document.documentElement.dataset.hands).toBe('colorblind')
    S.updateSettings({ reduceMotion: true })
    expect(document.documentElement.dataset.motion).toBe('reduce')
    expect(S.motionReduced()).toBe(true)
  })
})

describe('MIDI Learn', () => {
  beforeEach(() => {
    disk.clear()
    vi.resetModules()
    ;(window as unknown as { keyfall: unknown }).keyfall = {
      store: { get: async (k: string) => disk.get(k), set: async (k: string, v: unknown) => void disk.set(k, v) },
    }
  })

  it('learns a CC or program change, never the sustain pedal, and fires once per press', async () => {
    const S = await import('@/store/settings')
    const C = await import('@/midi/controls')
    const { inputBus } = await import('@/midi/bus')
    await S.loadSettings()
    C.installControls()
    const send = (b: number[]) => inputBus.receive(b, 0, 'midi')

    const p = C.learn('faster')
    send([0xb0, 64, 127]) // sustain: ignored
    send([0x90, 60, 90]) // a key: ignored
    send([0xb0, 21, 127])
    expect(await p).toEqual({ kind: 'cc', channel: 1, number: 21 })
    const q = C.learn('toggleWait')
    send([0xc3, 7])
    expect(await q).toEqual({ kind: 'program', channel: 4, number: 7 })
    expect(Object.keys(S.useSettings.getState().midiLearn).sort()).toEqual(['faster', 'toggleWait'])

    const fired: string[] = []
    const off = C.onControl((a) => fired.push(a))
    send([0xb0, 21, 0])
    send([0xb0, 21, 127])
    send([0xb0, 21, 120]) // still held: no repeat
    send([0xb0, 21, 0])
    send([0xb0, 21, 127])
    send([0xc3, 7])
    off()
    expect(fired).toEqual(['faster', 'faster', 'toggleWait'])
  })

  it('moving a control to another action unassigns it from the first; clearing removes it', async () => {
    const S = await import('@/store/settings')
    const C = await import('@/midi/controls')
    await S.loadSettings()
    C.assign('slower', { kind: 'cc', channel: 1, number: 30 })
    C.assign('restart', { kind: 'cc', channel: 1, number: 30 })
    expect(S.useSettings.getState().midiLearn).toEqual({ restart: { kind: 'cc', channel: 1, number: 30 } })
    C.assign('restart', null)
    expect(S.useSettings.getState().midiLearn).toEqual({})
    expect(C.describeBinding({ kind: 'program', channel: 2, number: 0 })).toBe('Program 1 · ch 2')
  })
})
