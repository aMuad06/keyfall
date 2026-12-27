import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { App } from '@/app/App'
import { startRuntime } from '@/app/runtime'
import { loadLibrary, useLibrary } from '@/songs/library'
import { TEST_HOOKS } from '@/lib/test-hooks'
import './index.css'

startRuntime()
void loadLibrary()

if (TEST_HOOKS) {
  // Handle for test scripts driving the app over the DevTools protocol (see scripts/drive.mjs).
  Promise.all([import('@/midi/bus'), import('@/store/device'), import('@/game/live-input'), import('@/audio/context'), import('@/audio/latency-monitor'), import('@/store/learning'), import('@/store/settings'), import('@/app/runtime'), import('@/midi/octave'), import('@/store/game')]).then(
    ([bus, device, live, audio, lat, learning, settings, runtime, octave, game]) => {
      const w = window as unknown as Record<string, unknown>
      w.__keyfall = {
        ...(w.__keyfall as object | undefined),
        midi: bus.virtualMidi,
        /** Raw bytes as if from a MIDI port (scripts/replay.ts --via-app). */
        midiIn: (bytes: number[]) => bus.inputBus.receive(bytes, performance.now(), 'midi'),
        go: (route: string) => device.useDevice.setState({ route: route as never }),
        learning: learning.useLearning,
        library: useLibrary,
        state: device.useDevice.getState,
        device: device.useDevice,
        live: live.liveInput,
        audioContext: () => audio.audioContext(),
        latency: () => lat.latencyMonitor.stats(),
        settings: settings.useSettings,
        updateSettings: settings.updateSettings,
        selectPort: runtime.selectPort,
        recalibrate: runtime.recalibrate,
        octave: { offset: octave.softOffset, mode: octave.octaveMode },
        gameStore: game.useGame,
        setPrefs: game.setPrefs,
        setActiveStep: learning.setActiveStep,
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
