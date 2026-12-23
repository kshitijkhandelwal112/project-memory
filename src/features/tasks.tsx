import { useState } from 'react'
import { Confirm, cx, Dialog, Menu } from '../components/ui'
import { deleteRecord, saveRecord } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { PRIORITIES, type Task } from '../data/types'
import { day, isLate } from '../lib/format'
import { SourceChips } from './entries'
import { FIELDS, RecordForm } from './records'

export function TaskLine({ task, onOpen, showMilestone = true }: { task: Task; onOpen: () => void; showMilestone?: boolean }) {
  const data = useProject()
  const save = useAction((done: boolean) => saveRecord(data, 'tasks', { status: done ? 'completed' : 'in_progress' }, task))
  const done = task.status === 'completed'
  const milestone = showMilestone && data.milestones.find((m) => m.id === task.milestone_id)
  return (
    <li className="grid grid-cols-[auto_1fr] items-start gap-x-3.5 px-5 py-2.5 sm:px-6">
      <input type="checkbox" className="mt-1 size-[1.125rem] accent-good" checked={done} disabled={save.busy} aria-label={`Completed: ${task.title}`} onChange={(e) => save.start(e.target.checked)} />
      <div className="min-w-0">
        <button type="button" onClick={onOpen} className={cx('text-left font-semibold [overflow-wrap:anywhere] hover:text-pen', done && 'text-muted line-through')}>{task.title}</button>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
          {task.due_date && <span className={isLate(task.due_date, task.status) ? 'font-semibold text-late' : ''}>{isLate(task.due_date, task.status) ? 'Was due' : 'Due'} {day(task.due_date)}</span>}
          {task.priority !== 'medium' && <span className={task.priority === 'high' ? 'font-semibold text-ink' : ''}>{PRIORITIES[task.priority]} priority</span>}
          {milestone && <span>{milestone.title}</span>}
        </div>
      </div>
    </li>
  )
}

export function TaskDialog({ task, initial, onClose }: { task?: Task; initial?: Partial<Task>; onClose: () => void }) {
  const data = useProject()
  const [deleting, setDeleting] = useState(false)
  const save = useAction(async (values: Partial<Task>) => { await saveRecord(data, 'tasks', { source_ids: initial?.source_ids ?? task?.source_ids ?? [], ...values }, task); onClose() }, { done: task ? 'Task saved' : 'Task added', inForm: true })
  const remove = useAction(async () => { await deleteRecord(data, 'tasks', task!.id); onClose() }, { done: 'Task deleted' })
  if (deleting) return <Confirm title="Delete this task?" action="Delete task" busy={remove.busy} onConfirm={() => remove.start()} onClose={() => setDeleting(false)}><p>“{task!.title}” is gone for good. If it is done, mark it as completed instead.</p></Confirm>
  const sources = task?.source_ids ?? initial?.source_ids ?? []
  return (
    <Dialog form title={task ? 'Task' : 'Add task'} onClose={onClose}>
      {(task || sources.length > 0) && (
        <div className="mb-4 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1">
          {sources.length > 0 && <><span className="text-sm text-muted">From</span><SourceChips ids={sources} /></>}<span className="grow" />
          {task && <Menu label="More" items={[{ label: 'Delete task', danger: true, onSelect: () => setDeleting(true) }]} />}
        </div>
      )}
      <RecordForm fields={FIELDS.tasks} initial={{ title: '', description: '', due_date: null, milestone_id: null, status: 'not_started', priority: 'medium', ...initial, ...task }} submitLabel={task ? 'Save task' : 'Add task'} onSubmit={(v) => save.run(v)} onCancel={onClose} />
    </Dialog>
  )
}
