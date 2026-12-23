import { Link } from 'react-router'
import { useProject, useNames } from '../data/project'
import type { Activity } from '../data/types'
import { ago, day, moment } from '../lib/format'
import { MEMORY_STATUSES, PRIORITIES, STAGES, TASK_STATUSES } from './records'

const VERB: Record<string, string> = {
  'project.created': 'created the project', 'project.updated': 'changed the project details', 'source.added': 'added', 'source.deleted': 'deleted the source',
  'file.uploaded': 'uploaded', 'file.deleted': 'deleted the file', 'memory.created': 'recorded', 'memory.updated': 'updated',
  'task.created': 'created the task', 'task.updated': 'changed the task', 'task.completed': 'completed the task', 'task.deleted': 'deleted the task',
  'phase.created': 'added the phase', 'phase.updated': 'changed the phase', 'phase.completed': 'completed the phase', 'phase.deleted': 'removed the phase',
  'milestone.created': 'added the milestone', 'milestone.updated': 'changed the milestone', 'milestone.completed': 'reached the milestone', 'milestone.deleted': 'removed the milestone',
  'member.joined': 'admitted', 'member.removed': 'removed', 'member.left': 'left the project', 'member.moved': 'moved to another browser',
  'key.rotated': 'replaced the project key', 'owner.transferred': 'made a new owner:', 'proposal.created': 'suggested', 'proposal.decided': 'reviewed',
}
const NO_TITLE = ['member.left', 'member.moved', 'key.rotated', 'project.created', 'project.updated']
const VALUES: Record<string, string> = { ...STAGES, ...TASK_STATUSES, ...PRIORITIES, ...MEMORY_STATUSES }

export function ActivityFeed({ items }: { items: Activity[] }) {
  const { project } = useProject()
  const nameOf = useNames()
  // Changes made by approving a proposal are summarised by the "reviewed" line.
  const shown = items.filter((a) => !(a.proposal_id && a.kind !== 'proposal.decided'))
  const base = `/p/${project.id}`
  const target = (a: Activity) => {
    if (a.kind.endsWith('.deleted') || !a.entity_id) return null
    switch (a.entity_type) {
      case 'memory': return `${base}/memory?open=${a.entity_id}`
      case 'source': return `${base}/sources/${a.entity_id}`
      case 'file': return `${base}/sources/${a.details.source_id}`
      case 'task': return `${base}/tasks?open=${a.entity_id}`
      case 'milestone': return `${base}/roadmap?open=${a.entity_id}`
      case 'proposal': return `${base}/review#${a.entity_id}`
      default: return null
    }
  }
  const detail = (a: Activity) => {
    if (a.kind === 'proposal.decided') return [a.details.approved ? `${a.details.approved} approved` : '', a.details.rejected ? `${a.details.rejected} rejected` : ''].filter(Boolean).join(', ')
    const parts: string[] = []
    for (const [field, value] of Object.entries((a.details.changes ?? {}) as Record<string, unknown>)) {
      if (!Array.isArray(value)) { parts.push(`${field} edited`); continue }
      const text = (v: unknown) =>
        v === null || v === undefined || v === '' ? 'none' : field === 'assignee_id' ? nameOf(String(v)) : /_(date|on)$/.test(field) ? day(String(v)) : field === 'progress' ? `${v}%` : (VALUES[String(v)] ?? String(v))
      if (field === 'phase_id' || field === 'milestone_id') parts.push(`moved to another ${field.split('_')[0]}`)
      else if (typeof value[1] === 'boolean') parts.push(`${field.replaceAll('_', ' ')}: ${value[1] ? 'on' : 'off'}`)
      else parts.push(`${field.replace(/_(id|on)$/, '').replaceAll('_', ' ')} ${text(value[0])} to ${text(value[1])}`)
    }
    return parts.join('; ')
  }
  return (
    <ol className="space-y-3.5">
      {shown.map((a) => {
        const link = target(a)
        const title = NO_TITLE.includes(a.kind) ? null : link ? <Link to={link} className="font-semibold hover:text-pen">{a.summary}</Link> : <span className="font-semibold">{a.summary}</span>
        return (
          <li key={a.id} className="[overflow-wrap:anywhere]">
            <p>{a.kind === 'proposal.created' && a.details.origin === 'ai' ? `AI, asked by ${nameOf(a.actor_id)},` : nameOf(a.actor_id)} {VERB[a.kind] ?? a.kind} {title}</p>
            <p className="text-sm text-muted"><time dateTime={a.created_at} title={moment(a.created_at)}>{ago(a.created_at)}</time>{detail(a) && `, ${detail(a)}`}</p>
          </li>
        )
      })}
    </ol>
  )
}
