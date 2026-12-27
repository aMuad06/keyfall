/**
 * Mutable snapshot of what the player is doing right now. Read by canvas render loops
 * every frame; never stored in React state. `version` bumps on every change.
 */
export const liveInput = {
  down: new Map<number, number>(), // midi note -> velocity
  pedal: false,
  version: 0,
}

export function resetLiveInput() {
  liveInput.down.clear()
  liveInput.pedal = false
  liveInput.version++
}
