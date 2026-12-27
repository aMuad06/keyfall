import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { App } from '@/app/App'
import { startRuntime } from '@/app/runtime'
import { loadLibrary, useLibrary } from '@/songs/library'
import './index.css'

startRuntime()
void loadLibrary()

if (import.meta.env.DEV) {
  // Handle for test scripts driving the app over the DevTools protocol (see scripts/drive.mjs).
  Promise.all([import('@/midi/bus'), import('@/store/device'), import('@/game/live-input'), import('@/audio/context'), import('@/audio/latency-monitor'), import('@/store/learning')]).then(
    ([bus, device, live, audio, lat, learning]) => {
      const w = window as unknown as Record<string, unknown>
      w.__keyfall = {
        ...((w.__keyfall as object) ?? {}),
        midi: bus.virtualMidi,
        go: (route: string) => device.useDevice.setState({ route: route as never }),
        learning: learning.useLearning,
        library: useLibrary,
        state: device.useDevice.getState,
        live: live.liveInput,
        audioContext: () => audio.audioContext(),
        latency: () => lat.latencyMonitor.stats(),
      }
    },
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </StrictMode>,
)
