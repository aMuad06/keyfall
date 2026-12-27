import { Activity, AlertTriangle, Cable, Check, GraduationCap, Keyboard, Library, Play, RotateCcw, Timer, Volume2 } from 'lucide-react'
import { displayTitle, useLibrary } from '@/songs/library'
import { setActiveStep } from '@/store/learning'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { noteName } from '@/game/keyboard-layout'
import { useDevice } from '@/store/device'
import { ERRORS } from '@/lib/errors'
import { navigate, recalibrate, reloadPiano, selectPort, setAudioOffset, setBufferMode, setMasterVolume, toggleOverlay } from './runtime'

const AUTO = '__auto__'

export function ConnectScreen() {
  const current = useLibrary((s) => s.entries.find((e) => e.id === s.currentId))
  return (
    // my-auto centres vertically when there's room and scrolls cleanly when there isn't.
    <div className="m-auto grid w-full max-w-5xl gap-5 md:grid-cols-2">
      <Card className="md:col-span-2">
        <CardContent className="flex items-center justify-between gap-4">
          <div>
            <div className="font-display text-lg font-semibold">{current ? displayTitle(current) : 'Loading…'}</div>
            <div className="text-sm text-muted-foreground">{[current?.meta?.composer, 'falling tiles on your GX49'].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="flex gap-2">
            <Button size="lg" variant="ghost" onClick={() => navigate('library')}>
              <Library /> Library
            </Button>
            <Button size="lg" variant="secondary" onClick={() => (setActiveStep(null), navigate('play'))}>
              <Play /> Free Practice
            </Button>
            <Button size="lg" onClick={() => navigate('learn')}>
              <GraduationCap /> Learning Path
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="flex flex-col gap-5">
        <DeviceCard />
        <SoundCard />
      </div>
      <div className="flex flex-col gap-5">
        <LastNoteCard />
        <TimingCard />
      </div>
    </div>
  )
}

function DeviceCard() {
  const s = useDevice()
  const connected = s.midiStatus === 'connected'

  return (
    // Shine border: the one Magic UI accent on this screen, only while connected.
    <Card className={connected && !s.calibrating ? 'shine-border' : undefined}>
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
          <Cable className="size-5" />
        </div>
        <CardTitle className="text-xl">
          {connected ? s.activePort?.name : 'Connect your keyboard'}
        </CardTitle>
        <CardDescription className="text-[15px] leading-relaxed">
          {s.midiStatus === 'initializing' && 'Looking for MIDI devices…'}
          {s.midiStatus === 'searching' && `${ERRORS.noMidi.title} ${ERRORS.noMidi.next}`}
          {s.midiStatus === 'connected' && 'Connected over USB.'}
          {s.midiStatus === 'denied' && `${ERRORS.midiDenied.title} ${ERRORS.midiDenied.next}`}
          {s.midiStatus === 'unsupported' && `${ERRORS.midiUnsupported.title} ${ERRORS.midiUnsupported.next}`}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-6">
        {s.busyPort && (
          <p role="alert" className="flex gap-2 text-[15px] text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              {ERRORS.portBusy(s.busyPort).title} {ERRORS.portBusy(s.busyPort).next}
            </span>
          </p>
        )}
        <PortPicker />
        {connected ? <Calibration /> : s.midiStatus === 'searching' && <Troubleshooting />}
      </CardContent>
    </Card>
  )
}

export function PortPicker() {
  const { ports, manualPortName, autoPortId } = useDevice()
  const autoName = ports.find((p) => p.id === autoPortId)?.name
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="port" className="text-sm font-medium text-muted-foreground">
        MIDI input
      </label>
      <Select value={manualPortName ?? AUTO} onValueChange={(v) => selectPort(v === AUTO ? null : v)}>
        <SelectTrigger id="port" className="h-10 w-full text-[15px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>Automatic{autoName ? ` (${autoName})` : ''}</SelectItem>
          {ports.map((p) => (
            <SelectItem key={p.id} value={p.name}>
              {p.name}
            </SelectItem>
          ))}
          {manualPortName && !ports.some((p) => p.name === manualPortName) && (
            <SelectItem value={manualPortName}>{manualPortName} (not connected)</SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  )
}

export function Calibration() {
  const { calibrating, lowestNote, profile, calibrationMessage } = useDevice()

  if (calibrating) {
    return (
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-4" role="status" aria-live="polite">
        <p className="text-lg font-semibold">Press the lowest key on your keyboard</p>
        <p className="mt-1 text-[15px] text-muted-foreground">
          This tells Keyfall which notes your keys send, including any octave shift.
        </p>
        {calibrationMessage && (
          <p className="mt-3 flex gap-2 text-[15px] text-primary">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {calibrationMessage}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-success/15 text-success">
          <Check className="size-4" />
        </span>
        <div>
          <p className="font-medium">Keyboard synced</p>
          <p className="tabular text-[15px] text-muted-foreground">
            {lowestNote !== null && `${noteName(lowestNote)} to ${noteName(lowestNote + profile.keyCount - 1)}`}
          </p>
        </div>
      </div>
      <Button variant="outline" onClick={recalibrate}>
        <RotateCcw /> Re-sync
      </Button>
    </div>
  )
}

function Troubleshooting() {
  const tips = [
    'Check the USB cable, and try a different cable if you have one.',
    'Plug straight into the Mac, or use a powered hub. Unpowered hubs often fail.',
    'Quit other music apps (DAWs, other piano apps) that may be holding the keyboard.',
    'Open Audio MIDI Setup (Applications › Utilities), choose Window › Show MIDI Studio, and check the keyboard appears.',
    'If it shows there under a different name, pick it in MIDI input above.',
  ]
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-muted-foreground">Not showing up?</p>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-muted-foreground">
        {tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  )
}

function LastNoteCard() {
  const { lastNote, pedal } = useDevice()
  return (
    <Card>
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Keyboard className="size-4" /> Press any key
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-end justify-between" aria-live="polite">
          <span className="font-display text-5xl font-semibold tracking-tight tabular">
            {lastNote ? noteName(lastNote.note) : '—'}
          </span>
          {lastNote && (
            <span className="tabular pb-1.5 text-[15px] text-muted-foreground">velocity {lastNote.velocity}</span>
          )}
        </div>
        <div className="mt-4 flex items-center gap-2 text-[15px]">
          <span
            className={`size-2.5 rounded-full ${pedal ? 'bg-primary' : 'bg-muted-foreground/30'}`}
            aria-hidden
          />
          <span className={pedal ? 'text-foreground' : 'text-muted-foreground'}>
            Sustain pedal {pedal ? 'down' : 'up'}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

function SoundCard() {
  const { audioStatus, audioProgress, masterDb } = useDevice()
  return (
    <Card>
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Volume2 className="size-4" /> Sound
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {audioStatus === 'loading' && (
          <>
            <p className="text-[15px]">Loading samples… {Math.round(audioProgress * 100)}%</p>
            <Progress value={audioProgress * 100} aria-label="Piano samples loading" />
          </>
        )}
        {audioStatus === 'error' && (
          <div role="alert" className="flex flex-col gap-2 text-[15px]">
            <p className="text-destructive">{ERRORS.samples.title}</p>
            <p className="text-muted-foreground">{ERRORS.samples.next}</p>
            <Button variant="outline" size="sm" className="self-start" onClick={() => void reloadPiano()}>
              <RotateCcw /> Try again
            </Button>
          </div>
        )}
        {audioStatus === 'ready' && (
          <>
            <label htmlFor="volume" className="flex justify-between text-[15px]">
              <span>Master volume</span>
              <span className="tabular text-muted-foreground">{masterDb <= -40 ? 'muted' : `${masterDb} dB`}</span>
            </label>
            <Slider
              id="volume"
              min={-40}
              max={6}
              step={1}
              value={[masterDb]}
              onValueChange={([v]) => setMasterVolume(v)}
              onValueCommit={([v]) => setMasterVolume(v, true)}
              aria-label="Master volume"
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

export function TimingCard() {
  const { inputOffsetMs, audioOffsetMs, bufferMode, overlay } = useDevice()
  return (
    <Card>
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Timer className="size-4" /> Timing
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-medium">Input offset</p>
            <p className="tabular text-[15px] text-muted-foreground">
              {inputOffsetMs === null ? 'Not calibrated yet' : `${inputOffsetMs > 0 ? '+' : ''}${inputOffsetMs} ms`}
            </p>
          </div>
          <Button variant={inputOffsetMs === null ? 'default' : 'outline'} onClick={() => navigate('latency')}>
            {inputOffsetMs === null ? 'Calibrate timing' : 'Recalibrate'}
          </Button>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="audio-offset" className="flex justify-between text-[15px]">
            <span>Audio output offset</span>
            <span className="tabular text-muted-foreground">{audioOffsetMs > 0 ? '+' : ''}{audioOffsetMs} ms</span>
          </label>
          <Slider
            id="audio-offset"
            min={-100}
            max={250}
            step={1}
            value={[audioOffsetMs]}
            onValueChange={([v]) => setAudioOffset(v)}
            onValueCommit={([v]) => setAudioOffset(v, true)}
            aria-label="Audio output offset"
          />
          <p className="text-[13px] text-muted-foreground">
            Only for output devices that report their delay wrongly (some Bluetooth headphones). Leave at 0 otherwise.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="buffer" className="text-[15px]">Audio buffer</label>
          <Select value={bufferMode} onValueChange={(v) => setBufferMode(v as 'lowest' | 'safe')}>
            <SelectTrigger id="buffer" className="h-10 w-full text-[15px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lowest">Lowest latency (2.7 ms)</SelectItem>
              <SelectItem value="safe">Safe (5.3 ms), if you hear crackles</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[13px] text-muted-foreground">Takes effect the next time Keyfall starts.</p>
        </div>

        <Button variant="ghost" className="-ml-3 self-start text-muted-foreground" onClick={toggleOverlay}>
          <Activity /> {overlay ? 'Hide' : 'Show'} latency overlay <kbd className="ml-1 text-[13px]">`</kbd>
        </Button>
      </CardContent>
    </Card>
  )
}
