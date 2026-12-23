import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button, Empty, PageHeader, Select, Sheet } from '../components/ui'
import { useProject } from '../data/hooks'
import { TASK_STATUSES, type Task } from '../data/types'
import { TaskDialog, TaskLine } from '../features/tasks'

export function TasksPage() {
  const { tasks, milestones } = useProject()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)

  const visible = tasks.filter((t) => !filter || (filter === 'none' ? !t.milestone_id : t.milestone_id === filter))
  const rank = { high: 0, medium: 1, low: 2 }
  const byDate = (a: Task, b: Task) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || rank[a.priority] - rank[b.priority] || a.created_at.localeCompare(b.created_at)
  const groups = (['in_progress', 'blocked', 'not_started'] as const).map((s) => [s, visible.filter((t) => t.status === s).sort(byDate)] as const)
  const done = visible.filter((t) => t.status === 'completed').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const opened = tasks.find((t) => t.id === params.get('open'))
  const line = (t: Task) => <TaskLine key={t.id} task={t} onOpen={() => setParams({ open: t.id })} />
  return (
    <>
      <PageHeader title="Tasks" actions={<>
        {milestones.length > 0 && (
          <Select aria-label="Milestone" narrow className="max-w-64" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All milestones</option><option value="none">Without a milestone</option>
            {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </Select>
        )}
        <Button look="primary" onClick={() => setAdding(true)}>Add task</Button>
      </>} />
      <Sheet className="max-w-4xl">
        {!visible.length && <Empty title={tasks.length ? 'No tasks here' : 'No tasks yet'}>{tasks.length ? 'Choose another milestone, or add a task.' : 'Add what has to be done next. A task can have a deadline, a priority and a milestone.'}</Empty>}
        {groups.map(([status, list]) => list.length > 0 && (
          <section key={status} aria-label={TASK_STATUSES[status]} className="border-b last:border-0"><h2 className="px-5 pt-4 pb-1 text-lg sm:px-6">{TASK_STATUSES[status]} <span className="font-sans text-base font-normal text-muted">{list.length}</span></h2><ul className="divide-y">{list.map(line)}</ul></section>
        ))}
        {done.length > 0 && <details><summary className="px-5 py-4 font-display text-lg font-semibold sm:px-6">Completed <span className="font-sans text-base font-normal text-muted">{done.length}</span></summary><ul className="divide-y border-t">{done.map(line)}</ul></details>}
      </Sheet>
      {(adding || opened) && <TaskDialog key={opened?.id ?? 'new'} task={opened} initial={filter && filter !== 'none' ? { milestone_id: filter } : undefined} onClose={() => { setAdding(false); setParams({}) }} />}
    </>
  )
}
