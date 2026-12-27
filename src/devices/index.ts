import { GX49 } from './gx49'
import type { DeviceProfile } from './types'

export { GX49 } from './gx49'
export { genericProfile } from './generic'
export type { DeviceProfile } from './types'

/** Profiles tried during auto-detection, in priority order. */
export const KNOWN_PROFILES: DeviceProfile[] = [GX49]
