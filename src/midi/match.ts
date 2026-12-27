import type { DeviceProfile } from '@/devices/types'

export type PortInfo = { id: string; name: string; manufacturer?: string }

/**
 * Rank ports against profiles. Earlier profiles and earlier matchers win.
 * Returns matching ports, best first, each tagged with the profile it matched.
 */
export function matchPorts(ports: PortInfo[], profiles: DeviceProfile[]) {
  const scored: { port: PortInfo; profile: DeviceProfile; score: number }[] = []
  for (const port of ports) {
    const haystack = `${port.name} ${port.manufacturer ?? ''}`
    let best: { profile: DeviceProfile; score: number } | null = null
    profiles.forEach((profile, pi) => {
      profile.portNameMatchers.forEach((re, mi) => {
        if (re.test(haystack)) {
          const score = pi * 100 + mi
          if (!best || score < best.score) best = { profile, score }
        }
      })
    })
    if (best) scored.push({ port, ...(best as { profile: DeviceProfile; score: number }) })
  }
  // Ties: prefer names without DAW/control suffixes, which usually carry the keys.
  const penalty = (n: string) => (/\b(daw|control|mcu|hui)\b/i.test(n) ? 1 : 0)
  scored.sort((a, b) => a.score - b.score || penalty(a.port.name) - penalty(b.port.name))
  return scored
}
