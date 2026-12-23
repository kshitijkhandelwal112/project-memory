import { cx } from '../components/ui'
import type { Milestone, Phase, Stage } from '../data/types'
import { day, isLate, today } from '../lib/format'

export type Condition = Stage | 'late'
/** Late is worked out from the date, so nobody has to maintain it. */
export const condition = (m: { status: Stage; target_date: string | null }): Condition => (isLate(m.target_date, m.status) ? 'late' : m.status)
export const CONDITIONS: Record<Condition, { label: string; bar: string; dot: string }> = {
  completed: { label: 'Completed', bar: 'bg-good/25 border-good', dot: 'bg-good border-good' },
  active: { label: 'Active', bar: 'bg-pen/12 border-pen', dot: 'bg-pen border-pen' },
  upcoming: { label: 'Upcoming', bar: 'bg-paper border-muted/60 border-dashed', dot: 'bg-paper border-muted' },
  late: { label: 'Behind schedule', bar: 'bg-late-soft border-late', dot: 'bg-late border-late' },
}
export const ConditionLabel = ({ value }: { value: Condition }) => (
  <span className={cx('inline-flex items-center gap-1.5 text-sm whitespace-nowrap', value === 'late' ? 'font-semibold text-late' : 'text-muted')}>
    <Diamond value={value} />{CONDITIONS[value].label}
  </span>
)
const Diamond = ({ value, className }: { value: Condition; className?: string }) => <span aria-hidden className={cx('inline-block size-2.5 rotate-45 border-2', CONDITIONS[value].dot, className)} />

const DAY = 86_400_000
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)

export function Timeline({ phases, milestones, onOpen }: { phases: Phase[]; milestones: Milestone[]; onOpen: (m: Milestone) => void }) {
  const dates = [...phases.flatMap((p) => [p.start_date, p.end_date]), ...milestones.flatMap((m) => [m.start_date, m.target_date])].filter((d) => d !== null)
  if (!dates.length) return <p className="px-5 py-8 text-center text-muted">Give a phase or milestone a date to see the timeline.</p>

  // Whole months, including today when it is reasonably close.
  const now = time(today())
  let from = Math.min(...dates.map(time)), to = Math.max(...dates.map(time))
  if (now > from - 60 * DAY && now < to + 60 * DAY) [from, to] = [Math.min(from, now), Math.max(to, now)]
  const first = new Date(from), last = new Date(to)
  const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1)
  const end = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1)
  const months: number[] = []
  for (let t = start; t < end; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) months.push(t)
  const x = (t: number) => ((t - start) / (end - start)) * 100
  const step = Math.ceil(months.length / 18)

  const groups = [...phases.map((p) => ({ phase: p as Phase | null, items: milestones.filter((m) => m.phase_id === p.id) })), { phase: null, items: milestones.filter((m) => !m.phase_id) }]
    .map((g) => ({ ...g, items: g.items.filter((m) => m.start_date || m.target_date) }))
    .filter((g) => g.items.length || g.phase?.start_date || g.phase?.end_date)

  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Timeline, scrolls sideways">
      <div className="grid grid-cols-[9.5rem_1fr] sm:grid-cols-[15rem_1fr]" style={{ minWidth: `${Math.max(34, 15 + Math.min(months.length, 18) * 5.5)}rem` }}>
        <div className="sticky left-0 z-20 border-r border-b bg-paper" />
        <div className="relative h-9 border-b text-sm text-muted">
          {months.map((m, i) => i % step === 0 && (
            <span key={m} className="absolute top-2 pl-1.5 whitespace-nowrap" style={{ left: `${x(m)}%` }}>
              {new Date(m).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC', ...((i === 0 || new Date(m).getUTCMonth() === 0) && { year: 'numeric' }) })}
            </span>
          ))}
        </div>
        <div className="sticky left-0 z-20 border-r bg-paper">
          {groups.map(({ phase, items }) => (
            <div key={phase?.id ?? 'none'} className="border-b pb-2 last:border-0">
              <p className="flex h-9 items-center truncate px-3 font-display font-semibold sm:px-5" title={phase?.title}>{phase?.title ?? 'Without a phase'}</p>
              {items.map((m) => (
                <button key={m.id} type="button" onClick={() => onOpen(m)} title={m.title} className="flex h-8 w-full items-center gap-2 px-3 text-left text-[0.9375rem] hover:text-pen sm:px-5">
                  <Diamond value={condition(m)} className="shrink-0" /><span className="truncate">{m.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="relative overflow-hidden">
          {months.map((m) => <span key={m} aria-hidden className="absolute inset-y-0 border-l border-line/70" style={{ left: `${x(m)}%` }} />)}
          {now >= start && now < end && <span className="absolute inset-y-0 z-10 w-1 -translate-x-1/2 bg-marker mix-blend-multiply" style={{ left: `${x(now)}%` }} title="Today" />}
          {groups.map(({ phase, items }) => (
            <div key={phase?.id ?? 'none'} className="border-b pb-2 last:border-0">
              <div className="relative h-9">
                {phase && (phase.start_date || phase.end_date) && (
                  <span className={cx('absolute top-4 h-1.5 rounded-full', phase.status === 'completed' ? 'bg-good' : phase.status === 'active' ? 'bg-ink' : 'bg-ink/25')}
                    title={`${phase.title}: ${day(phase.start_date)} to ${day(phase.end_date)}`}
                    style={{ left: `${x(time(phase.start_date ?? phase.end_date!))}%`, width: `${Math.max(0.6, x(time(phase.end_date ?? phase.start_date!) + DAY) - x(time(phase.start_date ?? phase.end_date!)))}%` }} />
                )}
              </div>
              {items.map((m) => {
                const c = condition(m)
                const [a, b] = [time(m.start_date ?? m.target_date!), time(m.target_date ?? m.start_date!) + DAY]
                return (
                  <div key={m.id} className="relative h-8">
                    <button type="button" onClick={() => onOpen(m)} tabIndex={-1} title={`${m.title}: ${[day(m.start_date), day(m.target_date)].filter(Boolean).join(' to ')}, ${CONDITIONS[c].label}, ${m.progress}%`}
                      className={cx('absolute top-1.5 h-5 min-w-3 overflow-hidden rounded border', m.start_date && m.target_date ? CONDITIONS[c].bar : 'border-transparent')}
                      style={{ left: `${x(a)}%`, width: `${x(b) - x(a)}%` }}>
                      {m.start_date && m.target_date && c !== 'completed' && <span aria-hidden className={cx('absolute inset-y-0 left-0', c === 'late' ? 'bg-late/35' : 'bg-pen/40')} style={{ width: `${m.progress}%` }} />}
                    </button>
                    {m.target_date && <span aria-hidden className={cx('pointer-events-none absolute top-[0.6rem] size-3 -translate-x-1/2 rotate-45 border-2 ring-2 ring-paper', CONDITIONS[c].dot)} style={{ left: `${x(b)}%` }} />}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
export function TimelineLegend() {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1">
      {(Object.keys(CONDITIONS) as Condition[]).map((c) => <span key={c} className="inline-flex items-center gap-1.5 text-sm text-muted"><Diamond value={c} />{CONDITIONS[c].label}</span>)}
      <span className="inline-flex items-center gap-1.5 text-sm text-muted"><span aria-hidden className="h-3.5 w-1 bg-marker" />Today</span>
    </div>
  )
}
