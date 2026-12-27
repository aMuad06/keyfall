import { describe, expect, it } from 'vitest'
import { GX49, genericProfile } from '@/devices'
import { matchPorts } from '@/midi/match'

describe('matchPorts', () => {
  it('finds the GX49 by name, case-insensitively', () => {
    const r = matchPorts([{ id: 'a', name: 'IAC Driver Bus 1' }, { id: 'b', name: 'impact gx49' }], [GX49])
    expect(r.map((m) => m.port.id)).toEqual(['b'])
  })
  it('falls back to the Nektar manufacturer', () => {
    const r = matchPorts([{ id: 'a', name: 'USB MIDI', manufacturer: 'Nektar Technology' }], [GX49])
    expect(r[0]?.port.id).toBe('a')
  })
  it('prefers the exact model over the generic Nektar match, and the note port over a DAW port', () => {
    const r = matchPorts(
      [
        { id: 'daw', name: 'Impact GX49 DAW' },
        { id: 'other', name: 'Nektar Pacer' },
        { id: 'keys', name: 'Impact GX49 MIDI1' },
      ],
      [GX49],
    )
    expect(r.map((m) => m.port.id)).toEqual(['keys', 'daw', 'other'])
  })
  it('generic profiles never auto-match', () => {
    expect(matchPorts([{ id: 'a', name: 'Anything' }], [genericProfile()])).toEqual([])
  })
})
