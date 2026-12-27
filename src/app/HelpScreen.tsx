import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/Logo'
import { ACTIONS } from '@/midi/controls'
import { ERRORS, type ErrorCopy } from '@/lib/errors'
import { GRADING } from '@/grading/grading.config'
import { navigate } from './runtime'

const SECTIONS = [
  ['desk', 'Desk setup'],
  ['tiles', 'Tiles'],
  ['modes', 'Modes'],
  ['path', 'Learning Path'],
  ['grading', 'Grading'],
  ['controls', 'Shortcuts & MIDI Learn'],
  ['trouble', 'Troubleshooting'],
  ['about', 'About'],
] as const
type SectionId = (typeof SECTIONS)[number][0]

const pct = (x: number) => `${Math.round(x * 100)}%`
const W = GRADING.weights

/** Help: how Keyfall works, the controls, and what to do when something goes wrong. */
export function HelpScreen() {
  const [section, setSection] = useState<SectionId>('desk')
  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-[12rem_1fr] gap-8 pb-10">
      <nav aria-label="Help sections" className="sticky top-0 flex flex-col gap-1 self-start">
        <h1 className="mb-2 font-display text-2xl font-semibold tracking-tight">Help</h1>
        {SECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            aria-current={section === id ? 'page' : undefined}
            className={`rounded-md px-3 py-1.5 text-left text-[15px] ${section === id ? 'bg-secondary font-medium text-secondary-foreground' : 'text-muted-foreground hover:bg-secondary/50'}`}
          >
            {label}
          </button>
        ))}
      </nav>
      <article className="help-prose flex max-w-3xl flex-col gap-4 text-[15px] leading-relaxed">
        {section === 'desk' && (
          <>
            <H>Desk setup</H>
            <p>Put the Mac directly behind the GX49 at eye level, with the screen centred on the keyboard. The on-screen keys then sit in line with the real ones, and the tiles fall straight towards your fingers.</p>
            <ul>
              <li>Plug the GX49 straight into the Mac over USB. It needs no driver; Keyfall finds it within a second.</li>
              <li>Plug the sustain pedal into the GX49's footswitch socket. The <b>Pedal</b> label in the status bar lights when you press it. If it lights the wrong way round, turn on Settings → Keyboard → <i>Invert sustain pedal</i>.</li>
              <li>Press your lowest key once when asked. Keyfall then knows which 49 keys you have.</li>
              <li>Leave the GX49's octave buttons alone. Keyfall moves the on-screen keyboard to each passage for you; a short banner says when.</li>
              <li>Wired headphones or the Mac's speakers give the lowest delay. Bluetooth headphones add a noticeable lag: run Settings → Timing to measure it.</li>
            </ul>
          </>
        )}
        {section === 'tiles' && (
          <>
            <H>Tiles</H>
            <p>Each note is a tile falling towards its key. Play it when its bottom edge reaches the bright strike line, and hold it until its top edge passes the line.</p>
            <ul>
              <li><b>Short tiles</b> (shorter than {GRADING.tapMaxBeats === 0.5 ? 'an eighth note' : `${GRADING.tapMaxBeats} beats`}) are taps: only the start counts.</li>
              <li><b>Long tiles</b> are holds: holding for the written length raises your Duration score. Holding with the pedal down counts.</li>
              <li><b>Colours</b> show the hand: one colour for the right hand, one for the left. Settings → Appearance changes the theme and turns on colour-blind safe colours.</li>
              <li><b>Labels</b> after each hit: Perfect (within {GRADING.live.perfectMs} ms), Great ({GRADING.live.greatMs} ms), Good ({GRADING.live.goodMs} ms), or Miss.</li>
              <li><b>The minimap</b> above the highway shows all 88 keys, the stretch your 49 keys cover right now, and where the upcoming notes are.</li>
              <li><b>Dashed line across the highway</b>: the keyboard shifts octave there, automatically.</li>
            </ul>
          </>
        )}
        {section === 'modes' && (
          <>
            <H>Modes</H>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-3">
              <dt className="font-medium">Listen</dt>
              <dd>Keyfall plays the passage while the tiles fall, so you hear how it goes. This is the only mode that plays song notes for you.</dd>
              <dt className="font-medium">Wait</dt>
              <dd>Time stops at each tile until you press the right keys. For learning the notes without pressure.</dd>
              <dt className="font-medium">Flow</dt>
              <dd>The music keeps going. Mistakes are marked but you carry on, like playing for someone.</dd>
              <dt className="font-medium">Classic</dt>
              <dd>Like Flow, but one wrong or missed note ends the run.</dd>
              <dt className="font-medium">Memory</dt>
              <dd>The tiles are hidden; only the keyboard and the beat remain. Play from memory.</dd>
            </dl>
            <p>Tempo, looping and the hands you play are set on the panel before a run. In the Learning Path, each step sets them for you.</p>
          </>
        )}
        {section === 'path' && (
          <>
            <H>Learning Path</H>
            <p>The song is split into short parts of a few measures. Each part climbs the same eight steps:</p>
            <ol>
              <li><b>Listen</b>: hear it with both hands.</li>
              <li><b>Right hand notes</b> (Wait), then <b>Right hand in time</b> (Flow).</li>
              <li><b>Left hand notes</b>, then <b>Left hand in time</b>.</li>
              <li><b>Together notes</b>, then <b>Together in time</b>.</li>
              <li><b>Memory</b>: both hands with the tiles hidden.</li>
            </ol>
            <p>"In time" steps start slow and climb a tempo ladder to 100% as you pass. Finished parts are joined into longer runs, and a part you've learned comes back for a short review a few days later; a good review pushes the next one further out.</p>
            <p>Nothing is locked: open any part to jump to any step. Today's session builds a plan of 15, 30 or 45 minutes.</p>
            <p>A <b>"Chart not yet approved"</b> badge means the notes haven't been confirmed against the printed score in Score Check yet. Everything works before that.</p>
          </>
        )}
        {section === 'grading' && (
          <>
            <H>Grading</H>
            <p>After each run, the report compares what you played with the score and gives a <b>Closeness</b> from 0 to 100, built from four sub-scores:</p>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-3">
              <dt className="font-medium">Notes · {pct(W.notes)}</dt>
              <dd>The right keys: wrong and missed notes lower it. Extra notes cost a little too, at most {GRADING.extraNote.cap} points.</dd>
              <dt className="font-medium">Timing · {pct(W.timing)}</dt>
              <dd>How close each note lands to its beat. Credit falls to zero at {GRADING.timing.zeroAtMs} ms off. A player who is late by the same amount throughout is fitted first, so a steady delay costs little.</dd>
              <dt className="font-medium">Duration · {pct(W.duration)}</dt>
              <dd>Holding long tiles for their written length. Taps don't count here.</dd>
              <dt className="font-medium">Tempo · {pct(W.tempo)}</dt>
              <dd>Playing at the target speed, and keeping it steady. The report says, for example, "Steady but slow".</dd>
            </dl>
            <p>
              Grades: {GRADING.grades.filter((g) => g.min > 0).map((g) => `${g.grade} from ${g.min}`).join(', ')}, D below. The report shows each measure's score, lets you hear your take, the score or <i>Both</i>, and exports your take as a .mid file.
            </p>
          </>
        )}
        {section === 'controls' && (
          <>
            <H>Shortcuts & MIDI Learn</H>
            <table className="w-full text-left">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Action</th>
                  <th className="py-1 font-medium">Key</th>
                </tr>
              </thead>
              <tbody>
                {ACTIONS.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="py-1.5">{a.label}</td>
                    <td className="py-1.5"><kbd>{a.key}</kbd></td>
                  </tr>
                ))}
                <tr className="border-t"><td className="py-1.5">Pause and open the panel</td><td><kbd>Esc</kbd></td></tr>
                <tr className="border-t"><td className="py-1.5">Score Check: previous / next measure, play, mark right, flag</td><td><kbd>←</kbd> <kbd>→</kbd> <kbd>Space</kbd> <kbd>Enter</kbd> <kbd>I</kbd></td></tr>
                <tr className="border-t"><td className="py-1.5">Review queue: approve, use alternative, play alternative</td><td><kbd>A</kbd> <kbd>U</kbd> <kbd>O</kbd></td></tr>
                <tr className="border-t"><td className="py-1.5">Help</td><td><kbd>?</kbd></td></tr>
              </tbody>
            </table>
            <p><b>MIDI Learn</b> (Settings → MIDI Learn) puts the same actions on the GX49's own buttons, so your hands never leave the keyboard. Choose <i>Learn</i> next to an action, then press a button or pad on the GX49. The transport buttons work well. Learned buttons never play notes.</p>
          </>
        )}
        {section === 'trouble' && (
          <>
            <H>Troubleshooting</H>
            {(
              [
                ERRORS.noMidi,
                ERRORS.portBusy('The GX49'),
                ERRORS.samples,
                ERRORS.corruptSave('a save file', 'backups/corrupt'),
                ERRORS.audiverisMissing,
                ERRORS.pythonMissing,
                ERRORS.importFailed(''),
              ] as ErrorCopy[]
            ).map((e) => (
              <div key={e.title}>
                <p className="font-medium">{e.title}</p>
                <p className="text-muted-foreground">{e.next}</p>
              </div>
            ))}
            <div>
              <p className="font-medium">The tiles feel early or late.</p>
              <p className="text-muted-foreground">Run Settings → Timing: tap along to the clicks, and Keyfall measures the delay of your speakers and keyboard.</p>
            </div>
            <div>
              <p className="font-medium">The on-screen keys don't line up with mine.</p>
              <p className="text-muted-foreground">Settings → Keyboard → <i>Re-sync</i>, then press your lowest key.</p>
            </div>
            <div>
              <p className="font-medium">Something else.</p>
              <p className="text-muted-foreground">Settings → Data → <i>Back up now</i> saves everything. Quit and reopen Keyfall; your progress is kept.</p>
            </div>
          </>
        )}
        {section === 'about' && (
          <>
            <div className="flex items-center gap-4">
              <Logo size={64} />
              <div>
                <p className="font-display text-2xl font-semibold tracking-tight">Keyfall</p>
                <p className="text-muted-foreground">Version {__APP_VERSION__}</p>
              </div>
            </div>
            <p>A falling-notes piano trainer for the Nektar Impact GX49.</p>
            <ul className="text-muted-foreground">
              <li>Piano: Salamander Grand Piano by Alexander Holm, CC BY 3.0.</li>
              <li>First song: Mia &amp; Sebastian's Theme by Justin Hurwitz, arranged by Joachim Valente.</li>
              <li>PDF import uses Audiveris (AGPL), installed separately.</li>
            </ul>
          </>
        )}
        <div className="pt-4">
          <Button variant="ghost" onClick={() => navigate('learn')}>
            Back to the Learning Path
          </Button>
        </div>
      </article>
    </div>
  )
}

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-xl font-semibold tracking-tight">{children}</h2>
}
