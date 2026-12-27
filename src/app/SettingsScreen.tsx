import { useEffect, useState, type ReactNode } from 'react'
import { Cable, Check, Gauge, Gamepad2, Palette, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useDevice } from '@/store/device'
import { setPrefs, useGame } from '@/store/game'
import { THEMES, updateSettings, useSettings, type HandColors, type MidiAction } from '@/store/settings'
import { ACTIONS, assign, cancelLearn, describeBinding, learn } from '@/midi/controls'
import type { JudgingSettings } from '@/grading/judging'
import type { LabelMode } from '@/game/keyboard-renderer'
import { Calibration, PortPicker, TimingCard } from './ConnectScreen'
import { reloadPiano, setMasterVolume, setMetronomeVolume } from './runtime'

/** Settings (spec §13): everything persists as soon as it changes. */
export function SettingsScreen() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-10">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Settings</h1>
      <Appearance />
      <Sound />
      <Device />
      <Judging />
      <MidiLearn />
    </div>
  )
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {icon} {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">{children}</CardContent>
    </Card>
  )
}

function Row({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-[15px] font-medium">
          {label}
        </label>
        {hint && <p className="text-[13px] leading-snug text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Choice<T extends string>({ id, value, options, onChange, width = 'w-56' }: { id: string; value: T; options: [T, string][]; onChange: (v: T) => void; width?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger id={id} className={`h-9 ${width} text-[15px]`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, label]) => (
          <SelectItem key={v} value={v}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function Volume({ id, label, db, onChange, onCommit }: { id: string; label: string; db: number; onChange: (v: number) => void; onCommit: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="flex justify-between text-[15px]">
        <span className="font-medium">{label}</span>
        <span className="tabular text-muted-foreground">{db <= -40 ? 'muted' : `${db > 0 ? '+' : ''}${db} dB`}</span>
      </label>
      <Slider id={id} min={-40} max={6} step={1} value={[db]} onValueChange={([v]) => onChange(v)} onValueCommit={([v]) => onCommit(v)} aria-label={label} />
    </div>
  )
}

// --- Appearance and display ---

function Appearance() {
  const s = useSettings()
  const prefs = useGame((g) => g.prefs)
  return (
    <Section icon={<Palette className="size-4" />} title="Appearance">
      <div role="radiogroup" aria-label="Colour theme" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THEMES.map((t) => {
          const on = s.theme === t.id
          return (
            <button
              key={t.id}
              role="radio"
              aria-checked={on}
              onClick={() => updateSettings({ theme: t.id })}
              className={`flex flex-col gap-2 rounded-lg border p-3 text-left transition-colors ${on ? 'border-primary bg-primary/10' : 'hover:bg-ink/5'}`}
            >
              <span className="flex h-8 overflow-hidden rounded-md border border-ink/10" aria-hidden>
                {t.swatch.map((c) => (
                  <span key={c} className="flex-1" style={{ background: c }} />
                ))}
              </span>
              <span className="flex items-center justify-between text-[15px] font-medium">
                {t.name}
                {on && <Check className="size-4" />}
              </span>
              <span className="text-[13px] leading-snug text-muted-foreground">{t.note}</span>
            </button>
          )
        })}
      </div>

      <Row label="Hand colours" hint="Right and left hand tiles. The colour-blind pair is blue and orange (Okabe–Ito)." htmlFor="hands">
        <Choice<HandColors>
          id="hands"
          value={s.handColors}
          onChange={(handColors) => updateSettings({ handColors })}
          options={[
            ['theme', 'From the theme'],
            ['colorblind', 'Colour-blind safe'],
            ['swap', 'Swapped'],
          ]}
        />
      </Row>
      <HandPreview />
      <Row label="Note labels" hint="Letter names on the keys." htmlFor="labels">
        <Choice<LabelMode>
          id="labels"
          value={prefs.labels}
          onChange={(labels) => setPrefs({ labels })}
          options={[
            ['none', 'None'],
            ['c-only', 'C only'],
            ['all', 'Every key'],
          ]}
        />
      </Row>
      <Row label="Finger numbers" hint="Shown on the tiles when the score has fingering." htmlFor="fingers">
        <Switch id="fingers" checked={s.fingerNumbers} onCheckedChange={(fingerNumbers) => updateSettings({ fingerNumbers })} />
      </Row>
      <div className="flex flex-col gap-2">
        <label htmlFor="look" className="flex justify-between text-[15px]">
          <span className="font-medium">Look-ahead</span>
          <span className="tabular text-muted-foreground">{prefs.visibleSec} s of music on screen</span>
        </label>
        <Slider id="look" min={1.5} max={6} step={0.5} value={[prefs.visibleSec]} onValueChange={([v]) => setPrefs({ visibleSec: v })} aria-label="Look-ahead" />
        <p className="text-[13px] text-muted-foreground">More seconds means slower-moving tiles, so you see further ahead.</p>
      </div>
      <Row label="Reduce motion" hint="No pulsing start tile, rising labels or hit rings. Follows the system setting too." htmlFor="motion">
        <Switch id="motion" checked={s.reduceMotion} onCheckedChange={(reduceMotion) => updateSettings({ reduceMotion })} />
      </Row>
    </Section>
  )
}

function HandPreview() {
  useSettings((s) => s.theme + s.handColors) // re-render when either changes
  return (
    <div className="-mt-2 flex gap-3 text-[13px] text-muted-foreground" aria-hidden>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-6 rounded-sm" style={{ background: 'var(--hand-right)' }} /> Right hand
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-6 rounded-sm" style={{ background: 'var(--hand-left)' }} /> Left hand
      </span>
    </div>
  )
}

// --- Sound ---

function Sound() {
  const s = useSettings()
  const { masterDb, metronomeDb, audioStatus, audioProgress } = useDevice()
  const [loadedQuality, setLoadedQuality] = useState(s.sampleQuality)
  return (
    <Section icon={<Volume2 className="size-4" />} title="Sound">
      <Volume id="master" label="Master volume" db={masterDb} onChange={(v) => setMasterVolume(v)} onCommit={(v) => setMasterVolume(v, true)} />
      <Volume id="piano" label="Piano" db={s.pianoDb} onChange={(pianoDb) => updateSettings({ pianoDb })} onCommit={() => {}} />
      <Volume id="metronome" label="Metronome" db={metronomeDb} onChange={(v) => setMetronomeVolume(v)} onCommit={(v) => setMetronomeVolume(v, true)} />

      <Row label="Sample quality" hint="Light loads two velocity layers instead of five: less memory, quicker start, a little less tonal variety." htmlFor="quality">
        <div className="flex items-center gap-2">
          <Choice<'full' | 'light'>
            id="quality"
            width="w-40"
            value={s.sampleQuality}
            onChange={(sampleQuality) => updateSettings({ sampleQuality })}
            options={[
              ['full', 'Full (5 layers)'],
              ['light', 'Light (2 layers)'],
            ]}
          />
          {s.sampleQuality !== loadedQuality && (
            <Button
              variant="secondary"
              size="sm"
              disabled={audioStatus === 'loading'}
              onClick={async () => {
                await reloadPiano()
                setLoadedQuality(useSettings.getState().sampleQuality)
              }}
            >
              {audioStatus === 'loading' ? `${Math.round(audioProgress * 100)}%` : 'Reload sounds'}
            </Button>
          )}
        </div>
      </Row>
      <Row label="Invert sustain pedal" hint="Turn on if the pedal works backwards (sustains when up). Some footswitches are wired that way." htmlFor="pedal">
        <Switch id="pedal" checked={s.pedalInverted} onCheckedChange={(pedalInverted) => updateSettings({ pedalInverted })} />
      </Row>
      <Row label="Pitch bend wheel" hint="Off: a real piano has no bend, so the wheel does nothing. On: bends your notes up to 2 semitones. The mod wheel is always ignored." htmlFor="bend">
        <Switch id="bend" checked={s.pitchBend} onCheckedChange={(pitchBend) => updateSettings({ pitchBend })} />
      </Row>
    </Section>
  )
}

// --- Device and timing ---

function Device() {
  const connected = useDevice((s) => s.midiStatus === 'connected')
  return (
    <>
      <Section icon={<Cable className="size-4" />} title="Keyboard">
        <PortPicker />
        <OctaveModeRow />
        {connected ? <Calibration /> : <p className="text-[15px] text-muted-foreground">No keyboard connected. Plug in the GX49 over USB.</p>}
      </Section>
      <TimingCard />
    </>
  )
}

function OctaveModeRow() {
  const m = useSettings((s) => s.octaveMode)
  return (
    <Row
      label="Octave changes"
      hint={
        m === 'software'
          ? 'Automatic: keep the GX49 where you synced it. Keyfall shifts your keys to the octave each part needs.'
          : "Manual: press the GX49's octave buttons when the game asks. Keyfall reads where the keys are from your notes."
      }
      htmlFor="octmode"
    >
      <Choice
        id="octmode"
        value={m}
        onChange={(octaveMode) => updateSettings({ octaveMode })}
        options={[
          ['software', 'Automatic (software)'],
          ['manual', 'Octave buttons'],
        ]}
      />
    </Row>
  )
}

// --- Judging ---

function Judging() {
  const j = useSettings((s) => s.judging)
  const set = (patch: Partial<JudgingSettings>) => updateSettings({ judging: { ...j, ...patch } })
  return (
    <Section icon={<Gauge className="size-4" />} title="Judging">
      <Row label="Timing windows" hint="How early or late still counts as Perfect, Great and Good. Applies to grading too." htmlFor="timing">
        <Choice
          id="timing"
          value={j.timing}
          onChange={(timing) => set({ timing })}
          options={[
            ['tight', 'Tight (75%)'],
            ['standard', 'Standard'],
            ['forgiving', 'Forgiving (135%)'],
          ]}
        />
      </Row>
      <Row label="Holding notes" hint="How much an early release costs." htmlFor="hold">
        <Choice
          id="hold"
          value={j.hold}
          onChange={(hold) => set({ hold })}
          options={[
            ['strict', 'Strict'],
            ['standard', 'Standard'],
            ['relaxed', 'Relaxed'],
          ]}
        />
      </Row>
      <Row label="Ornaments" hint="Lenient: grace notes, trills, mordents and turns are shown but not judged." htmlFor="orn">
        <Choice
          id="orn"
          value={j.ornaments}
          onChange={(ornaments) => set({ ornaments })}
          options={[
            ['strict', 'Judge every note'],
            ['lenient', 'Lenient'],
          ]}
        />
      </Row>
      <p className="text-[13px] text-muted-foreground">Closeness scores from different judging settings aren't directly comparable.</p>
    </Section>
  )
}

// --- MIDI Learn ---

function MidiLearn() {
  const map = useSettings((s) => s.midiLearn)
  const [waiting, setWaiting] = useState<MidiAction | null>(null)
  useEffect(() => () => cancelLearn(), [])
  return (
    <Section icon={<Gamepad2 className="size-4" />} title="MIDI Learn">
      <p className="-mt-1 text-[15px] text-muted-foreground">
        Put the GX49's buttons, pads or knobs to work. Click Learn, then press the control. The sustain pedal always plays the piano and can't be assigned; keys are
        never controls.
      </p>
      <div className="flex flex-col divide-y divide-ink/10 rounded-lg border">
        {ACTIONS.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <div>
              <p className="text-[15px] font-medium">{a.label}</p>
              <p className="text-[13px] text-muted-foreground">
                Computer key <kbd className="rounded border border-ink/15 px-1">{a.key}</kbd>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`tabular text-[15px] ${waiting === a.id ? 'text-primary' : map[a.id] ? '' : 'text-muted-foreground'}`} aria-live="polite">
                {waiting === a.id ? 'Press a control…' : describeBinding(map[a.id])}
              </span>
              {waiting === a.id ? (
                <Button variant="ghost" size="sm" onClick={() => (cancelLearn(), setWaiting(null))}>
                  Cancel
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    setWaiting(a.id)
                    await learn(a.id)
                    setWaiting((w) => (w === a.id ? null : w))
                  }}
                >
                  Learn
                </Button>
              )}
              {map[a.id] && waiting !== a.id && (
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => assign(a.id, null)}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[13px] text-muted-foreground">These work on the game screen. In a Learning Path step, tempo, loop and mode are set by the step.</p>
    </Section>
  )
}
