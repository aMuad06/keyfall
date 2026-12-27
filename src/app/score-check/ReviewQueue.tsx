import { Check, ChevronLeft, ChevronRight, Flag, Play, Repeat, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { flagId, type FlagChoice, type FlagOp } from '@/songs/corrections'

type Props = {
  flags: FlagOp[]
  choices: Record<string, FlagChoice>
  index: number
  onIndex: (i: number) => void
  labelFor: (measure: number) => string
  playing: false | 'reading' | 'alternative'
  onPlay: (flag: FlagOp, which: 'reading' | 'alternative') => void
  onStop: () => void
  onDecide: (flag: FlagOp, choice: FlagChoice) => void
  approved: boolean
  canApprove: boolean
  onApprove: () => void
}

/**
 * The Review queue: only the flagged measures, one at a time. Each shows the chart's reading,
 * why it is uncertain and the alternative; both can be played on the piano before choosing.
 * When every flag has a decision, "Approve chart" saves the chart.
 */
export function ReviewQueue(p: Props) {
  const flag = p.flags[p.index]
  const done = p.flags.filter((f) => p.choices[flagId(f)]).length
  if (!flag) return null
  const choice = p.choices[flagId(flag)]
  return (
    <section aria-label="Review queue" className="flex flex-col gap-3 rounded-lg border border-secondary/60 bg-secondary/25 p-4">
      <div className="flex items-center gap-2">
        <Flag className="size-4 text-secondary-foreground" />
        <p className="font-semibold">
          Review queue · flag {p.index + 1} of {p.flags.length}
          <span className="ml-2 font-normal text-muted-foreground">m. {p.labelFor(flag.measure)}</span>
        </p>
        <span className="ml-auto text-[13px] text-muted-foreground tabular">{done}/{p.flags.length} decided</span>
        <Button variant="ghost" size="icon" aria-label="Previous flag" disabled={p.index === 0} onClick={() => p.onIndex(p.index - 1)}>
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next flag" disabled={p.index === p.flags.length - 1} onClick={() => p.onIndex(p.index + 1)}>
          <ChevronRight />
        </Button>
      </div>
      <p className="text-[14px]">{flag.note}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[14px]">
        <dt className="text-muted-foreground">Chart plays</dt>
        <dd>{flag.reading ?? 'The notes shown below.'}</dd>
        {flag.uncertain && (
          <>
            <dt className="text-muted-foreground">Why unsure</dt>
            <dd>{flag.uncertain}</dd>
          </>
        )}
        {flag.alternative && (
          <>
            <dt className="text-muted-foreground">Alternative</dt>
            <dd>{flag.alternative.description}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {p.playing ? (
          <Button variant="outline" size="sm" onClick={p.onStop}>
            <Square /> Stop
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={() => p.onPlay(flag, 'reading')}>
              <Play /> Play reading <kbd className="ml-1 text-[12px] opacity-70">Space</kbd>
            </Button>
            {flag.alternative && (
              <Button variant="outline" size="sm" onClick={() => p.onPlay(flag, 'alternative')}>
                <Play /> Play alternative <kbd className="ml-1 text-[12px] opacity-70">O</kbd>
              </Button>
            )}
          </>
        )}
        <span className="mx-1 h-5 w-px bg-border" />
        <Button size="sm" variant={choice === 'approved' ? 'default' : 'outline'} onClick={() => p.onDecide(flag, 'approved')}>
          <Check /> Approve <kbd className="ml-1 text-[12px] opacity-70">A</kbd>
        </Button>
        {flag.alternative && (
          <Button size="sm" variant={choice === 'alternative' ? 'default' : 'outline'} onClick={() => p.onDecide(flag, 'alternative')}>
            <Repeat /> Use alternative <kbd className="ml-1 text-[12px] opacity-70">U</kbd>
          </Button>
        )}
        {done === p.flags.length && !p.approved && (
          <Button size="sm" className="ml-auto" disabled={!p.canApprove} onClick={p.onApprove}>
            <Check /> Approve chart
          </Button>
        )}
        {p.approved && <span className="ml-auto text-[13px] text-success">Chart approved</span>}
      </div>
    </section>
  )
}
