import { ArrowLeft, Headphones, Play, RotateCcw, SkipForward } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { measureLabel, type Chart, type HandSel } from '@/game/chart'
import { noteName } from '@/game/keyboard-layout'
import type { GameMode } from '@/game/session'
import type { Song } from '@/songs/types'
import { lowestFor, pressInstruction, settingLabel } from '@/songs/zones'
import { useSettings } from '@/store/settings'
import type { Step } from '@/learning/engine'
import { setPrefs, useGame } from '@/store/game'
import { setLearningPrefs, useLearning } from '@/store/learning'
import { useDevice } from '@/store/device'
import { navigate } from '../runtime'

const MODES: { id: GameMode; label: string; hint: string }[] = [
  { id: 'flow', label: 'Flow', hint: 'Mistakes never stop the song. Everything is graded.' },
  { id: 'classic', label: 'Classic', hint: 'Piano Tiles rules: the first wrong key or missed tile ends the run.' },
  { id: 'wait', label: 'Wait (Learn)', hint: 'Tiles stop at the line until you play the right keys. Graded on pitch only.' },
  { id: 'blind', label: 'Blind', hint: 'Tiles hidden: only the keyboard and the line. Graded normally.' },
]

/** Where the run's octave changes are, in words. */
export function describeZones(chart: Chart, auto = useSettings.getState().octaveMode === 'software'): string {
  const z = chart.zones
  if (z.length === 1) return `${settingLabel(z[0].setting)} throughout (lowest key ${noteName(z[0].lowest)}).`
  const where = (t: number) => chart.notes.find((n) => n.start >= t - 1)?.label.toLowerCase() ?? 'later'
  const changes = z.slice(1).map((x) => `${settingLabel(x.setting).toLowerCase()} at ${where(x.firstOnset)}`)
  return auto
    ? `Starts at ${settingLabel(z[0].setting).toLowerCase()}, then ${changes.join('; ')}. A dashed line marks each change; Keyfall shifts the keys for you.`
    : `Starts at ${settingLabel(z[0].setting).toLowerCase()}, then ${changes.join('; ')}. A dashed line and a countdown mark each change; press the octave button during the rest or held note before it.`
}

function OctaveCheck({ chart, deviceSetting }: { chart: Chart; deviceSetting: number | null }) {
  const auto = useSettings((s) => s.octaveMode === 'software')
  const { lowestNote, calibrating, profile } = useDevice()
  if (auto) {
    const synced = lowestNote !== null && !calibrating
    return (
      <div className="mt-4 rounded-lg border border-ink/10 bg-ink/[0.03] px-4 py-3 text-[13px]">
        <div className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${synced ? 'bg-success' : 'bg-primary'}`} />
          <span className="font-medium text-foreground">Octaves: automatic</span>
        </div>
        <p className="mt-1 text-muted-foreground">
          {synced
            ? `Leave the GX49's octave buttons alone (synced at ${noteName(lowestNote!)}–${noteName(lowestNote! + profile.keyCount - 1)}). Keyfall plays ${settingLabel(chart.zones[0].setting).toLowerCase()} from your keys.`
            : 'Press the lowest key on your keyboard once to sync it, then play.'}
          {chart.zones.length > 1 && <> {describeZones(chart, true)}</>}
          {chart.outOfRange > 0 && <> {chart.outOfRange} note{chart.outOfRange > 1 ? 's' : ''} won't fit on 49 keys here: shown at the edge, not scored.</>}
        </p>
      </div>
    )
  }
  const first = chart.zones[0]
  const ok = deviceSetting === first.setting
  return (
    <div className="mt-4 rounded-lg border border-ink/10 bg-ink/[0.03] px-4 py-3 text-[13px]">
      <div className="flex items-center gap-2">
        <span className={`size-2 rounded-full ${ok ? 'bg-success' : 'bg-primary'}`} />
        <span className="font-medium text-foreground">
          GX49: {settingLabel(first.setting).toLowerCase()} · lowest key {noteName(lowestFor(first.setting, useDevice.getState().profile.defaultLowestNote))}
        </span>
      </div>
      <p className="mt-1 text-muted-foreground">
        {ok
          ? 'Your keyboard is already there.'
          : deviceSetting === null
            ? 'Set the octave buttons so the LEDs match, then play the first tile: Keyfall checks the notes it receives.'
            : `Keyfall last saw your GX49 at ${settingLabel(deviceSetting).toLowerCase()}. ${pressInstruction(deviceSetting, first.setting)}; Keyfall confirms it from the first note you play.`}
        {chart.zones.length > 1 && <> {describeZones(chart)}</>}
        {chart.outOfRange > 0 && <> {chart.outOfRange} note{chart.outOfRange > 1 ? 's' : ''} won't fit on the keyboard here: shown at the edge, not scored.</>}
      </p>
    </div>
  )
}

/** Before each Learning Path step: what to do, what passes, and the octave to check. */
export function PreRunCard(props: { step: Step; chart: Chart; paused: boolean; deviceSetting: number | null; onStart: () => void; onResume: () => void; onListen: () => void }) {
  const { step, chart, paused } = props
  const prefs = useGame((s) => s.prefs)
  const lp = useLearning((s) => s.prefs)
  const block = useLearning((s) => s.sessionBlock)
  const session = useLearning((s) => s.session)
  const oneHand = step.hands !== 'both' && step.mode !== 'listen'
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        if ((e.target as HTMLElement)?.closest('button,[role=slider],[role=combobox]')) return
        e.preventDefault()
        if (paused) props.onResume()
        else props.onStart()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paused, props])
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] overflow-y-auto">
      <div className="mx-auto my-6 w-[min(640px,92%)] rounded-xl border border-ink/10 bg-popover/95 p-6 shadow-2xl backdrop-blur">
        {session && block && <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-primary/80">Session · {block.label}</div>}
        <h2 className="font-display text-xl font-semibold">{step.title}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-foreground/90">{step.instruction}</p>
        <OctaveCheck chart={chart} deviceSetting={props.deviceSetting} />

        {oneHand && (
          <div className="mt-4 flex flex-col gap-2 text-[13px] text-muted-foreground">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!lp.hideOther} onChange={(e) => setLearningPrefs({ hideOther: !e.target.checked })} />
              Show the other hand as faint outlines
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={lp.accompaniment} onChange={(e) => setLearningPrefs({ accompaniment: e.target.checked })} />
              Let Keyfall play the other hand softly (a different sound; never graded)
            </label>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <Field label={`Look-ahead: ${prefs.visibleSec} s of music on screen`}>
            <Slider min={1.5} max={6} step={0.5} value={[prefs.visibleSec]} onValueChange={([v]) => setPrefs({ visibleSec: v })} />
          </Field>
          <Field label="Key names">
            <LabelSelect />
          </Field>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {paused ? (
            <>
              <Button onClick={props.onResume}>
                <Play /> Resume
              </Button>
              <Button variant="secondary" onClick={props.onStart}>
                <RotateCcw /> Restart
              </Button>
            </>
          ) : (
            <Button onClick={props.onStart}>
              {step.mode === 'listen' ? <Headphones /> : <Play />} {step.mode === 'listen' ? 'Listen' : 'Start'}
              <span className="ml-1 text-xs opacity-70">Space</span>
            </Button>
          )}
          {step.mode !== 'listen' && (
            <Button variant="secondary" onClick={props.onListen}>
              <Headphones /> Listen first
            </Button>
          )}
          <Button variant="ghost" onClick={() => navigate('learn')}>
            <ArrowLeft /> Learning Path
          </Button>
        </div>
      </div>
    </div>
  )
}

/** After a Listen or Wait step: the stage result and the next step. */
export function StepResultOverlay({ onAgain, onNext }: { onAgain: () => void; onNext: () => void }) {
  const last = useLearning((s) => s.lastResult)
  const passed = last?.result.tone === 'pass'
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        if (passed) onNext()
        else onAgain()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [passed, onAgain, onNext])
  if (!last) return null
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] grid place-items-center">
      <div className="w-[460px] rounded-xl border border-ink/10 bg-popover/95 p-6 shadow-2xl backdrop-blur">
        <StageBanner result={last.result} />
        <div className="mt-5 flex gap-2">
          {passed ? (
            <>
              <Button onClick={onNext}>
                <SkipForward /> Next step <span className="ml-1 text-xs opacity-70">Space</span>
              </Button>
              <Button variant="secondary" onClick={onAgain}>
                <RotateCcw /> Again
              </Button>
            </>
          ) : (
            <>
              <Button onClick={onAgain}>
                <RotateCcw /> Again <span className="ml-1 text-xs opacity-70">Space</span>
              </Button>
              <Button variant="secondary" onClick={onNext}>
                <SkipForward /> Next step
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={() => navigate('learn')}>
            Learning Path
          </Button>
        </div>
      </div>
    </div>
  )
}

/** "Passed: moving to 60%" / "Try again at 50%" — calm, with a brief accent on a pass. */
export function StageBanner({ result }: { result: { tone: string; headline: string; detail?: string } }) {
  const tone =
    result.tone === 'pass'
      ? 'border-success/40 bg-success/10 text-success'
      : result.tone === 'up'
        ? 'border-primary/40 bg-primary/10 text-primary'
        : 'border-ink/10 bg-ink/[0.04] text-foreground'
  return (
    <div className={`rounded-lg border px-4 py-3 ${tone} ${result.tone === 'pass' ? 'animate-in fade-in zoom-in-95 duration-300' : ''}`}>
      <div className="font-display text-lg font-semibold">{result.headline}</div>
      {result.detail && <div className="mt-0.5 text-[13px] text-muted-foreground">{result.detail}</div>}
    </div>
  )
}

export function Overlay({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] grid place-items-center">
      <div className="w-[440px] rounded-xl border border-ink/10 bg-popover/95 p-6 shadow-2xl backdrop-blur">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="mt-2 text-[15px] text-muted-foreground">{body}</p>
        <div className="mt-5 flex gap-2">{children}</div>
      </div>
    </div>
  )
}

/** Free Practice: any mode, any section, any tempo. */
export function SetupPanel(props: {
  song: Song
  approved: boolean
  chart: Chart
  start: number
  end: number
  paused: boolean
  deviceSetting: number | null
  onStart: () => void
  onResume: () => void
  onListen: () => void
}) {
  const { song, chart, start, end, paused } = props
  const prefs = useGame((s) => s.prefs)
  const measures = song.measures.map((m) => ({ i: m.index, label: measureLabel(song, m.index) }))
  const mode = MODES.find((m) => m.id === prefs.mode)!
  const minutes = Math.floor(chart.endMs / 60000)
  const seconds = Math.round((chart.endMs % 60000) / 1000)
  return (
    <div className="absolute inset-x-0 top-11 bottom-[24%] overflow-y-auto">
      <div className="mx-auto my-6 w-[min(720px,92%)] rounded-xl border border-ink/10 bg-popover/95 p-6 shadow-2xl backdrop-blur">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Free Practice</div>
            <h2 className="font-display text-xl font-semibold">{song.title}</h2>
            <p className="text-sm text-muted-foreground">
              Tiles fall onto the keys below. When a tile touches its key, press that key on your GX49; hold it as long as the tile is tall. You don't
              need to read music. Key names: {prefs.labels === 'none' ? 'off' : prefs.labels === 'all' ? 'on every key' : 'on every C'}.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('learn')}>
            <ArrowLeft /> Learning Path
          </Button>
        </div>

        {!props.approved && (
          <p className="mt-3 rounded-md bg-primary/10 px-3 py-2 text-[13px] text-primary">
            This chart hasn't been approved in Score Check yet, so grading uses the current transcription.
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Field label="Mode">
            <Select value={prefs.mode} onValueChange={(v) => setPrefs({ mode: v as GameMode })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[12px] text-muted-foreground">{mode.hint}</p>
          </Field>
          <Field label={`Tempo ${prefs.tempoPct}% · ${Math.round(chart.targetBpm)} BPM (piece: ${chart.realBpm})`}>
            <Slider min={40} max={120} step={5} value={[prefs.tempoPct]} onValueChange={([v]) => setPrefs({ tempoPct: v })} />
          </Field>
          <Field label="From measure">
            <MeasureSelect value={start} measures={measures} onChange={(v) => setPrefs({ startMeasure: v, endMeasure: Math.max(v, end) })} />
          </Field>
          <Field label="To measure">
            <MeasureSelect value={end} measures={measures.filter((m) => m.i >= start)} onChange={(v) => setPrefs({ endMeasure: v })} />
          </Field>
          <Field label="Hands">
            <Select value={prefs.hands} onValueChange={(v) => setPrefs({ hands: v as HandSel })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="both">Both hands</SelectItem>
                <SelectItem value="R">Right hand only</SelectItem>
                <SelectItem value="L">Left hand only</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Key names">
            <LabelSelect />
          </Field>
          <Field label={`Look-ahead ${prefs.visibleSec} s of music on screen`}>
            <Slider min={1.5} max={6} step={0.5} value={[prefs.visibleSec]} onValueChange={([v]) => setPrefs({ visibleSec: v })} />
          </Field>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={prefs.countIn} onChange={(e) => setPrefs({ countIn: e.target.checked })} />
              Metronome count-in (Space to start)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={prefs.loop} onChange={(e) => setPrefs({ loop: e.target.checked })} />
              Loop this section
            </label>
          </div>
        </div>

        <OctaveCheck chart={chart} deviceSetting={props.deviceSetting} />
        <p className="mt-3 text-[13px] text-muted-foreground">
          {chart.chords.length} tiles to play · {minutes}:{String(seconds).padStart(2, '0')} at this tempo
        </p>

        <div className="mt-5 flex gap-2">
          {paused ? (
            <>
              <Button onClick={props.onResume}>
                <Play /> Resume
              </Button>
              <Button variant="secondary" onClick={props.onStart}>
                <RotateCcw /> Restart
              </Button>
            </>
          ) : (
            <Button onClick={props.onStart}>
              <Play /> Start
            </Button>
          )}
          <Button variant="secondary" onClick={props.onListen}>
            <Headphones /> Listen first
          </Button>
        </div>
      </div>
    </div>
  )
}

function LabelSelect() {
  const labels = useGame((s) => s.prefs.labels)
  return (
    <Select value={labels} onValueChange={(v) => setPrefs({ labels: v as typeof labels })}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Off</SelectItem>
        <SelectItem value="c-only">C only</SelectItem>
        <SelectItem value="all">All keys</SelectItem>
      </SelectContent>
    </Select>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[13px] text-muted-foreground">{label}</div>
      {children}
    </div>
  )
}

function MeasureSelect({ value, measures, onChange }: { value: number; measures: { i: number; label: string }[]; onChange: (v: number) => void }) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {measures.map((m) => (
          <SelectItem key={m.i} value={String(m.i)}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
