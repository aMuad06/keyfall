import { useEffect, useState, type ReactNode } from 'react'
import { Cable, Check, Database, Gauge, Gamepad2, Palette, Volume2 } from 'lucide-react'
import { toast } from 'sonner'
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
      <DataSection />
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

// --- Data ---

type ImportInfo = Awaited<ReturnType<NonNullable<typeof window.keyfall>['data']['importPick']>>

function DataSection() {
  const [info, setInfo] = useState<{ folder: string; backups: string[]; keep: number } | null>(null)
  const [pending, setPending] = useState<ImportInfo>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [scope, setScope] = useState<'progress' | 'everything'>('progress')
  const [typed, setTyped] = useState('')
  const api = window.keyfall?.data
  const refresh = () => void api?.info().then(setInfo)
  useEffect(refresh, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!api) return null
  const last = info?.backups.at(-1)
  return (
    <Section icon={<Database className="size-4" />} title="Data">
      <p className="-mt-1 text-[15px] text-muted-foreground">
        Progress, attempts, settings and calibration are saved on this Mac. Keyfall keeps the last {info?.keep ?? 5} automatic backups (daily, and before any import, reset or
        format upgrade){last ? `; newest ${backupLabel(last)}` : ''}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={async () => {
            const f = await api.exportAll()
            if (f) toast.success('Exported', { description: f })
          }}
        >
          Export all progress…
        </Button>
        <Button variant="outline" onClick={async () => setPending(await api.importPick())}>
          Import from a file…
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            const d = await api.backup()
            refresh()
            toast.success(d ? 'Backup saved' : 'Nothing to back up yet')
          }}
        >
          Back up now
        </Button>
        <Button variant="ghost" className="text-destructive" onClick={() => (setResetOpen(true), setTyped(''))}>
          Reset…
        </Button>
      </div>

      {pending && !pending.ok && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[15px]">
          That file can't be imported: {pending.error} Choose a file made with Export all progress.
        </p>
      )}
      {pending && pending.ok && (
        <div className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4" role="alertdialog" aria-label="Confirm import">
          <p className="text-[15px]">
            Exported {new Date(pending.exportedAt).toLocaleString()} from Keyfall {pending.appVersion}: progress for {pending.songs} song{pending.songs === 1 ? '' : 's'},{' '}
            {pending.attempts} recorded run{pending.attempts === 1 ? '' : 's'}.
          </p>
          <p className="text-[15px] text-muted-foreground">This replaces everything saved now. Your current data is backed up first, then Keyfall reloads.</p>
          <div className="flex gap-2">
            <Button onClick={() => void api.importApply(pending.file, 'REPLACE')}>Replace my data with this file</Button>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {resetOpen && (
        <div className="flex flex-col gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4" role="alertdialog" aria-label="Confirm reset">
          <Row label="What to reset" htmlFor="reset-scope">
            <Choice
              id="reset-scope"
              value={scope}
              onChange={setScope}
              options={[
                ['progress', 'Progress and attempts'],
                ['everything', 'Everything, settings too'],
              ]}
            />
          </Row>
          <p className="text-[15px] text-muted-foreground">
            {scope === 'progress'
              ? 'Deletes Learning Path progress, every recorded run and chart approvals. Settings and calibration stay.'
              : 'Deletes progress, runs, approvals, settings and calibration. Keyfall starts as on first launch.'}{' '}
            A backup is saved first.
          </p>
          <label className="text-[15px]" htmlFor="reset-confirm">
            Type RESET to confirm
          </label>
          <input
            id="reset-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="h-9 w-48 rounded-md border bg-background px-3 text-[15px] select-text"
            autoComplete="off"
          />
          <div className="flex gap-2">
            <Button variant="destructive" disabled={typed !== 'RESET'} onClick={() => void api.reset(scope, typed)}>
              Reset
            </Button>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {info && <p className="text-[13px] text-muted-foreground select-text">Folder: {info.folder}</p>}
    </Section>
  )
}

const backupLabel = (dir: string) => {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})/.exec(dir)
  return m ? `${m[1]} ${m[2]}:${m[3]}` : dir
}
