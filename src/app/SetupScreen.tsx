import { Button } from '@/components/ui/button'
import { saveSetting } from '@/store/persist'
import { navigate } from './runtime'
import { Logo } from '@/components/Logo'

/** Shown once on first launch: how to sit, then on to range and latency calibration. */
export function SetupScreen() {
  const done = () => {
    saveSetting('setupSeen', true)
    navigate('connect')
  }
  return (
    <div className="m-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <div className="mb-4 flex items-center gap-3 text-muted-foreground">
          <Logo size={40} /> <span className="font-display text-lg font-semibold text-foreground">Welcome to Keyfall</span>
        </div>
        <h1 className="font-display text-3xl font-semibold">Set up your desk</h1>
        <p className="mt-1 text-muted-foreground">Keyfall works best when the screen keyboard lines up with the real one.</p>
      </div>
      <SetupIllustration />
      <ol className="grid gap-3 text-[15px] md:grid-cols-2">
        <li className="rounded-lg border bg-card p-4">
          <b>Screen behind the keyboard.</b> Centre the Mac directly behind the GX49, at eye level, so the on-screen keys sit in line with your view of
          the real keys.
        </li>
        <li className="rounded-lg border bg-card p-4">
          <b>Fullscreen.</b> The game goes fullscreen so the drawn keyboard spans the whole width. Tiles land on the key you should press.
        </li>
        <li className="rounded-lg border bg-card p-4">
          <b>Sustain pedal.</b> Plug a footswitch into the GX49's <i>Foot Switch</i> jack on the back. Keyfall shows the pedal and uses it like a real piano.
        </li>
        <li className="rounded-lg border bg-card p-4">
          <b>Then sync.</b> Next you'll press your lowest key (so the app knows the octave setting) and tap along to a click once to measure latency.
        </li>
      </ol>
      <div>
        <Button size="lg" onClick={done}>
          Continue to keyboard sync
        </Button>
      </div>
    </div>
  )
}

function SetupIllustration() {
  const keys = Array.from({ length: 29 }, (_, i) => i)
  const black = [0, 1, 3, 4, 5]
  return (
    <svg viewBox="0 0 800 300" className="w-full rounded-xl border bg-highway" role="img" aria-label="Monitor centred behind the keyboard at eye level, pedal plugged into the keyboard">
      {/* monitor */}
      <rect x="190" y="20" width="420" height="190" rx="10" fill="#151829" stroke="#3a3f5c" strokeWidth="3" />
      <rect x="205" y="35" width="390" height="160" rx="4" fill="#0b0d18" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect key={i} x={230 + i * 58} y={60 + (i % 3) * 25} width="14" height={30 + (i % 2) * 25} rx="3" fill={i % 2 ? 'var(--hand-left)' : 'var(--hand-right)'} />
      ))}
      {keys.map((i) => (
        <rect key={i} x={205 + (i * 390) / 29} y="160" width={390 / 29 - 1} height="35" fill="#e9e6de" />
      ))}
      <line x1="205" x2="595" y1="160" y2="160" stroke="#f2b544" strokeWidth="2" />
      <rect x="385" y="210" width="30" height="30" fill="#2a2e45" />
      {/* keyboard */}
      <rect x="130" y="236" width="540" height="44" rx="6" fill="#1b1e2e" stroke="#3a3f5c" />
      <rect x="140" y="244" width="46" height="28" rx="3" fill="#25293d" />
      {keys.map((i) => (
        <rect key={i} x={195 + i * 16} y="244" width="15" height="30" fill="#e9e6de" />
      ))}
      {keys.slice(0, 28).map((i) => (black.includes(i % 7) ? <rect key={`b${i}`} x={195 + i * 16 + 10} y="244" width="10" height="18" fill="#1b1d27" /> : null))}
      {/* sight line */}
      <line x1="60" y1="120" x2="400" y2="178" stroke="#8f86b3" strokeDasharray="5 5" />
      <line x1="60" y1="120" x2="400" y2="258" stroke="#8f86b3" strokeDasharray="5 5" />
      <circle cx="52" cy="120" r="12" fill="#8f86b3" />
      <text x="40" y="150" fill="#cfc8ee" fontSize="13">
        eye level
      </text>
      {/* pedal */}
      <path d="M670 258 C 720 258, 720 290, 740 290" stroke="#6b7090" strokeWidth="3" fill="none" />
      <rect x="735" y="280" width="40" height="16" rx="4" fill="#f2b544" />
      <text x="700" y="275" fill="#cfc8ee" fontSize="12">
        pedal
      </text>
    </svg>
  )
}
