import { useEffect } from 'react'
import { CircleHelp, FileMusic, GraduationCap, Library, Settings } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { KeyboardMirror } from '@/components/KeyboardMirror'
import { installDevKeys } from '@/midi/dev-keys'
import { displayRange, useDevice } from '@/store/device'
import { DebugOverlay } from '@/components/DebugOverlay'
import { ConnectScreen } from './ConnectScreen'
import { LatencyScreen } from './LatencyScreen'
import { ScoreCheck } from './score-check/ScoreCheck'
import { HelpScreen } from './HelpScreen'
import { GameScreen } from './game/GameScreen'
import { ReportScreen } from './report/ReportScreen'
import { SetupScreen } from './SetupScreen'
import { LearningPathScreen } from './learn/LearningPathScreen'
import { PartsEditor } from './learn/PartsEditor'
import { navigate, toggleOverlay } from './runtime'
import { LibraryScreen } from './library/LibraryScreen'
import { SettingsScreen } from './SettingsScreen'
import { openScoreCheck, useLibrary } from '@/songs/library'
import { Logo } from '@/components/Logo'

const DEV = import.meta.env.DEV

export function App() {
  const { lowest, count } = useDevice(useShallow(displayRange))
  const route = useDevice((s) => s.route)
  const overlay = useDevice((s) => s.overlay)
  const songId = useLibrary((s) => s.currentId)
  const checkId = useLibrary((s) => s.checkId)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return
      if (e.target instanceof Element && e.target.closest('input, textarea')) return
      if (e.key === '`') toggleOverlay()
      // ? opens Help from anywhere except mid-run (the game screen keeps its own keys).
      else if (e.key === '?' && useDevice.getState().route !== 'play') navigate('help')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!DEV) return
    // Home row plays the octave two above the lowest key (middle C on a default GX49).
    return installDevKeys(() => displayRange(useDevice.getState()).lowest + 24)
  }, [])

  if (route === 'play') {
    return (
      <div className="flex h-full flex-col">
        <GameScreen key={songId} songId={songId} />
        {overlay && <DebugOverlay />}
        <Toaster position="top-center" />
      </div>
    )
  }
  const mirror = route === 'connect' || route === 'latency'

  return (
    <div className="flex h-full flex-col">
      <StatusBar />
      {route === 'score-check' ? (
        <ScoreCheck key={checkId} songId={checkId} />
      ) : (
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto p-8">
          {route === 'connect' && <ConnectScreen />}
          {route === 'latency' && <LatencyScreen />}
          {route === 'setup' && <SetupScreen />}
          {route === 'report' && <ReportScreen />}
          {route === 'library' && <LibraryScreen />}
          {route === 'settings' && <SettingsScreen />}
          {route === 'help' && <HelpScreen />}
          {route === 'learn' && <LearningPathScreen key={songId} songId={songId} />}
          {route === 'parts' && <PartsEditor key={songId} songId={songId} />}
        </main>
      )}
      {DEV && mirror && (
        <p className="px-4 pb-1.5 text-[13px] text-muted-foreground">
          Dev keyboard: click keys, or A W S E D F T G Y H U J K · Z/X octave · Shift = pedal
        </p>
      )}
      {mirror && (
        <KeyboardMirror lowest={lowest} count={count} interactive={DEV} className="h-44 w-full shrink-0" />
      )}
      {overlay && <DebugOverlay />}
      <Toaster position="top-center" />
    </div>
  )
}

function StatusBar() {
  const { midiStatus, calibrating, activePort, pedal } = useDevice()
  const connected = midiStatus === 'connected'
  const dot = !connected ? 'bg-muted-foreground/50' : calibrating ? 'bg-primary' : 'bg-success'
  const label = !connected ? 'No keyboard' : calibrating ? 'Needs sync' : activePort?.name

  return (
    <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b pl-24 pr-3">
      <span className="flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight">
        <Logo size={18} /> Keyfall
      </span>
      <div className="no-drag flex items-center gap-4 text-sm">
        <span className={pedal ? 'text-primary' : 'text-muted-foreground/60'} title="Sustain pedal">
          Pedal
        </span>
        <Button variant="ghost" size="sm" onClick={() => navigate('library')}>
          <Library /> Library
        </Button>
        <Button variant="ghost" size="sm" onClick={() => navigate('learn')}>
          <GraduationCap /> Learn
        </Button>
        {DEV && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => (openScoreCheck(useLibrary.getState().currentId), navigate('score-check'))}
          >
            <FileMusic /> Score Check
          </Button>
        )}
        <span className="flex items-center gap-2 text-muted-foreground" role="status">
          <span className={`size-2 rounded-full ${dot}`} aria-hidden />
          {label}
        </span>
        <Button variant="ghost" size="icon" aria-label="Help" onClick={() => navigate('help')}>
          <CircleHelp />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Settings" onClick={() => navigate('settings')}>
          <Settings />
        </Button>
      </div>
    </header>
  )
}
