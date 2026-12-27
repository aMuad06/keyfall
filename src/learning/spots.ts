import type { Chart } from '@/game/chart'
import type { Report } from '@/grading/score'
import { LEARNING } from './learning.config'
import type { Spot } from './engine'

/**
 * Where a graded run went wrong, as (measure, beat) spots: wrong and missed notes, and notes
 * played clearly off the beat. Extra notes are placed at the nearest written note in time.
 */
export function errorSpots(report: Report, chart: Chart): Spot[] {
  const byId = new Map(chart.notes.map((n) => [n.id, n]))
  const spot = (id: string): Spot | null => {
    const n = byId.get(id)
    return n ? { measure: n.measure, beat: Math.floor(n.beat) } : null
  }
  const out: Spot[] = []
  const a = report.alignment
  for (const w of a.wrong) {
    const s = spot(w.ref.id)
    if (s) out.push(s)
  }
  for (const r of a.missed) {
    const s = spot(r.id)
    if (s) out.push(s)
  }
  for (const m of a.matches) {
    if (Math.abs(m.rawErrorMs) <= LEARNING.drill.timingErrorMs) continue
    const s = spot(m.ref.id)
    if (s) out.push(s)
  }
  const judged = chart.notes.filter((n) => n.judged)
  for (const p of a.extra) {
    const t = (p.onMs - a.fit.intercept) / a.fit.slope
    let best = judged[0]
    for (const n of judged) if (Math.abs(n.start - t) < Math.abs(best.start - t)) best = n
    if (best) out.push({ measure: best.measure, beat: Math.floor(best.beat) })
  }
  return out
}
