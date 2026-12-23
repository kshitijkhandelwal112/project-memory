import { build } from '../../src/data/actions'
import type { ProjectData } from '../../src/data/types'

/** A small project with one of everything, linked together. */
export function sample(): ProjectData {
  const project = { id: 'aaaaaa00-0000-4000-8000-000000000000', name: 'QEC study', description: 'Decoders', context: 'Compare two decoders.', created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-20T10:00:00.000Z', last_backup_at: null }
  const p = project.id
  const file = build('files', p, { id: 'f1f1f1-file', name: 'chat 1.png', type: 'image/png', size: 4 })
  const notes = build('files', p, { id: 'f2f2f2-file', name: 'chat 1.png', type: 'image/png', size: 3, text: 'the demo moved to friday' })
  const chat = build('entries', p, { id: 'ccc111-chat', title: 'Tuesday call', body: 'Arjun: ok final, we use Stim\nMeera: I will set up the repo by 5 Jan', date: '2026-12-15', file_ids: [notes.id] })
  const picture = build('entries', p, { id: 'ccc222-picture', title: 'Screenshot', date: '2026-12-16', file_ids: [file.id] })
  const decision = build('entries', p, { id: 'ddd111-decision', category: 'decision', title: 'Write our own simulator', body: 'x'.repeat(400), date: '2026-12-02', source_ids: [chat.id] })
  const phase = build('phases', p, { id: 'eee111-phase', title: 'Research', position: 1, start_date: '2026-12-01', end_date: '2027-01-10' })
  const milestone = build('milestones', p, { id: 'bbb111-milestone', title: 'Baseline', phase_id: phase.id, position: 1, target_date: '2027-01-10' })
  const task = build('tasks', p, { id: 'abc111-task', title: 'Read the paper', milestone_id: milestone.id, source_ids: [chat.id] })
  return { project, entries: [chat, picture, decision], files: [file, notes], phases: [phase], milestones: [milestone], tasks: [task] }
}
