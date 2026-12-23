import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button, Confirm, cx, Dialog, Empty, Loading, Menu, PageHeader, Select, Sheet } from '../components/ui'
import { ConflictError, deleteRow, insertRow, updateVersioned, useAction } from '../data/actions'
import { useLinks, useMembers, useProject, useRoadmap, useTasks } from '../data/project'
import type { Task, TaskStatus } from '../data/types'
import { Person } from '../features/people'
import { FIELDS, PRIORITIES, RecordForm, TASK_STATUSES } from '../features/records'
import { SourceChips } from '../features/sources'
import { day, isLate } from '../lib/format'

export function TasksPage() {
  const { project, me } = useProject()
  const { data: tasks } = useTasks()
  const { data: roadmap } = useRoadmap()
  const { data: members = [] } = useMembers()
  const [params, setParams] = useSearchParams()
  const [who, setWho] = useState('')
  const [adding, setAdding] = useState(false)
  if (!tasks) return <Loading />

  const visible = tasks.filter((t) => !who || (who === 'none' ? !t.assignee_id : t.assignee_id === who))
  const byDate = (a: Task, b: Task) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.created_at.localeCompare(b.created_at)
  const groups: [TaskStatus, Task[]][] = (['in_progress', 'blocked', 'not_started'] as const).map((s) => [s, visible.filter((t) => t.status === s).sort(byDate)])
  const done = visible.filter((t) => t.status === 'completed').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const opened = tasks.find((t) => t.id === params.get('open'))
  const line = (t: Task) => <TaskLine key={t.id} task={t} milestone={roadmap?.milestones.find((m) => m.id === t.milestone_id)?.title} onOpen={() => setParams({ open: t.id })} />
  return (
    <>
      <PageHeader title="Tasks" actions={<>
        <Select aria-label="Whose tasks" className="w-auto" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Everyone's tasks</option><option value={me.id}>My tasks</option><option value="none">Not assigned</option>
          {members.filter((m) => m.status === 'active' && m.id !== me.id).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </Select>
        <Button look="primary" onClick={() => setAdding(true)}>Add task</Button>
      </>} />
      <Sheet className="max-w-4xl">
        {!visible.length && <Empty title={tasks.length ? 'No tasks here' : 'No tasks yet'}>{tasks.length ? 'Choose someone else, or add a task.' : 'Add one, or let AI find action items in a discussion.'}</Empty>}
        {groups.map(([status, list]) => list.length > 0 && (
          <section key={status} className="border-b last:border-0"><h2 className="px-5 pt-4 pb-1 text-lg">{TASK_STATUSES[status]} <span className="font-sans text-base font-normal text-muted">{list.length}</span></h2><ul className="divide-y">{list.map(line)}</ul></section>
        ))}
        {done.length > 0 && <details className="px-0"><summary className="px-5 py-4 font-display text-lg font-semibold">Completed <span className="font-sans text-base font-normal text-muted">{done.length}</span></summary><ul className="divide-y border-t">{done.map(line)}</ul></details>}
      </Sheet>
      {(adding || opened) && <TaskDialog key={opened?.id ?? 'new'} task={opened} projectId={project.id} onClose={() => { setAdding(false); setParams({}) }} />}
    </>
  )
}

function TaskLine({ task, milestone, onOpen }: { task: Task; milestone?: string; onOpen: () => void }) {
  const save = useAction((status: string) => updateVersioned('tasks', task.id, task.version, { status }))
  const done = (save.saving?.[0] ?? task.status) === 'completed'
  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3.5 gap-y-1 px-5 py-2.5">
      <input type="checkbox" className="size-[1.125rem] accent-good" checked={done} disabled={save.busy} aria-label={`Completed: ${task.title}`} onChange={(e) => save.start(e.target.checked ? 'completed' : 'in_progress')} />
      <div className="min-w-0">
        <button type="button" onClick={onOpen} className={cx('text-left font-semibold hover:text-pen', done && 'text-muted line-through')}>{task.title}</button>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
          {task.due_date && <span className={isLate(task.due_date, task.status) ? 'font-semibold text-late' : ''}>{isLate(task.due_date, task.status) ? 'Was due' : 'Due'} {day(task.due_date)}</span>}
          {task.priority !== 'medium' && <span className={task.priority === 'high' ? 'font-semibold text-ink' : ''}>{PRIORITIES[task.priority]} priority</span>}{milestone && <span>{milestone}</span>}
        </div>
      </div>
      <Person id={task.assignee_id} />
    </li>
  )
}

function TaskDialog({ task, projectId, onClose }: { task?: Task; projectId: string; onClose: () => void }) {
  const { me, isOwner } = useProject()
  const { data: links = [] } = useLinks()
  const [version, setVersion] = useState(task?.version ?? 0)
  const [deleting, setDeleting] = useState(false)
  const ids = links.filter((l) => l.task_id === task?.id).map((l) => l.source_id)
  const save = useAction(async (values: Record<string, unknown>) => {
    try {
      if (task) await updateVersioned('tasks', task.id, version, values)
      else await insertRow('tasks', { project_id: projectId, ...values })
    } catch (e) {
      if (e instanceof ConflictError) setVersion(e.currentVersion)
      throw e
    }
    onClose()
  }, { done: task ? 'Task saved' : 'Task added', inForm: true })
  const remove = useAction(async () => { await deleteRow('tasks', task!.id); onClose() }, { done: 'Task deleted' })
  if (deleting) return <Confirm title="Delete this task?" action="Delete task" busy={remove.busy} onConfirm={() => remove.start()} onClose={() => setDeleting(false)}><p>“{task!.title}” is removed for everyone. If it is done, mark it as completed instead, so it stays in the history.</p></Confirm>
  return (
    <Dialog open title={task ? 'Task' : 'Add task'} onClose={onClose}>
      {task && (
        <div className="mb-4 flex min-h-8 items-center gap-4">
          {ids.length > 0 && <span className="text-sm text-muted">From <SourceChips ids={ids} /></span>}<span className="grow" />
          <Menu label="More" items={[{ label: 'Delete task', danger: true, hidden: !isOwner && task.created_by !== me.id, onSelect: () => setDeleting(true) }]} />
        </div>
      )}
      <RecordForm fields={FIELDS.task} initial={task ? { ...task } : { title: '', description: '', status: 'not_started', priority: 'medium' }} submitLabel={task ? 'Save task' : 'Add task'} onSubmit={(v) => save.run(v)} onCancel={onClose} />
    </Dialog>
  )
}
