// The sample project: an invented student team building a lost-and-found site.
// It is an ordinary project with its own id, so it can never touch your own projects.
// Dates are relative to today, which keeps the roadmap believable whenever you load it.

import { build, newId } from '../data/actions'
import { AppError, getStore } from '../data/store'
import type { Entry, Milestone, ProjectData } from '../data/types'
import { codeOf } from '../claude/prompt'

const NAME = 'Campus Lost and Found (sample)'
const EXAM_CHAT = 'Exam week changes the plan'
const PILOT = 'Pilot at the main gate'

const inDays = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('en-CA')
}

/** The two example uploads are real files, delivered with the app. */
async function original(name: string): Promise<ArrayBuffer> {
  const response = await fetch(`${import.meta.env.BASE_URL}sample/${name}`).catch(() => null)
  if (!response?.ok) throw new AppError('The files of the sample project could not be loaded. Check your connection and try again.')
  return response.arrayBuffer()
}

/** Opens the sample if it is already here, otherwise creates it. Returns its id. */
export async function openSample(): Promise<string> {
  const store = await getStore()
  const existing = (await store.listProjects()).find((p) => p.sample)
  if (existing) return existing.id
  const [chat, notes] = await Promise.all([original('exam-week-chat.png'), original('security-office-notes.pdf')])
  const { data, bytes } = createSample(chat, notes)
  await store.addProject(data, bytes)
  return data.project.id
}

export function createSample(chat: ArrayBuffer, notes: ArrayBuffer): { data: ProjectData; bytes: Map<string, ArrayBuffer> } {
  const id = newId()
  const now = new Date().toISOString()

  const chatFile = build('files', id, { name: 'exam-week-chat.png', type: 'image/png', size: chat.byteLength, description: 'Group chat about moving the pilot' })
  const notesFile = build('files', id, {
    name: 'security-office-notes.pdf', type: 'application/pdf', size: notes.byteLength, description: 'What the security office told us',
    text: 'Notes from the security office. About 40 items are handed in every week. Most are bottles, chargers and ID cards. Items are kept for 60 days, then donated. The office wants a printed list every Friday. ID cards are returned through the hostel office, never handed to students directly. They are willing to try a web form if entering an item takes less than one minute.',
  })

  const entry = (values: Partial<Entry>) => build('entries', id, values)
  const kickoff = entry({
    title: 'First planning call', date: inDays(-24), source: 'Video call',
    body: 'Everyone has lost something on campus and asked in five different group chats. We want one page where found items are listed.\n\nAsha talks to the security office. Arjun and Meera compare tools. We agreed to keep the first version very small: list an item, search for it, claim it.',
  })
  const office = entry({
    title: 'Visit to the security office', date: inDays(-17), source: 'Asha, in person', file_ids: [notesFile.id],
    body: 'The office handles about 40 items a week with a paper register. They would use a web form if entering an item takes less than one minute. ID cards must go through the hostel office.',
  })
  const exam = entry({
    title: EXAM_CHAT, date: inDays(-1), source: 'Group chat', file_ids: [chatFile.id],
    body: 'The pilot moves by two weeks because of the exams. In exchange we drop the chat feature; people can use email. It is not settled how to handle photos of ID cards.',
  })

  const discover = build('phases', id, { title: 'Understand the problem', position: 1, start_date: inDays(-28), end_date: inDays(-8), status: 'completed' })
  const make = build('phases', id, { title: 'Build the first version', position: 2, start_date: inDays(-10), end_date: inDays(18), status: 'active' })
  const pilot = build('phases', id, { title: 'Pilot', position: 3, start_date: inDays(16), end_date: inDays(50) })
  let position = 0
  const milestone = (values: Partial<Milestone>) => build('milestones', id, { position: ++position, ...values })
  const research = milestone({ phase_id: discover.id, title: 'Talk to the security office', start_date: inDays(-22), target_date: inDays(-15), status: 'completed', source_ids: [office.id] })
  const sketches = milestone({ phase_id: discover.id, title: 'Sketches tested with five students', start_date: inDays(-16), target_date: inDays(-9), status: 'completed' })
  const form = milestone({ phase_id: make.id, title: 'Form for found items', start_date: inDays(-10), target_date: inDays(-2), status: 'active', progress: 80, source_ids: [office.id] })
  const search = milestone({ phase_id: make.id, title: 'Search and claim', start_date: inDays(-3), target_date: inDays(14), status: 'active', progress: 30, source_ids: [kickoff.id] })
  const gate = milestone({ phase_id: pilot.id, title: PILOT, start_date: inDays(18), target_date: inDays(32), description: 'One week with the security staff at the main gate.' })
  const review = milestone({ phase_id: pilot.id, title: 'Decide whether to continue', target_date: inDays(48) })

  const data: ProjectData = {
    project: {
      id, name: NAME, sample: true, created_at: now, updated_at: now, last_backup_at: null,
      description: 'One page for everything that is lost and found on campus',
      context: 'Four students are building a small website for the campus lost-and-found desk. Security staff enter found items, students search and claim them.\n\nIt has to be usable by the security staff without training, cost nothing to run, and be ready for a pilot before the end of the semester. Nobody on the team has built a website for other people before.',
    },
    entries: [
      kickoff, office, exam,
      entry({ category: 'decision', title: 'Start with three functions: list, search, claim', date: inDays(-24), body: 'Anything else has to wait until after the pilot.', source_ids: [kickoff.id] }),
      entry({ category: 'decision', title: 'ID cards are never shown publicly', date: inDays(-16), body: 'They only appear as “ID card found” and go to the hostel office.', source_ids: [office.id] }),
      entry({ category: 'technical', title: 'Shrink photos before the upload', date: inDays(-6), body: 'A phone photo has 3 to 5 MB. Resized to 1200 pixels it is about 200 KB and still clear enough to recognise an item. This also keeps the form under the one-minute limit on a slow connection.' }),
      entry({ category: 'technical', title: 'Search ignores spelling variants', date: inDays(-4), body: 'People write “earphones”, “ear phones” and “airpods”. A short list of synonyms solves most cases without a search engine.' }),
      entry({ category: 'idea', title: 'Weekly digest for hostel notice boards', date: inDays(-12), body: 'The office wants a printed list every Friday anyway. The same page could go on the notice boards.', source_ids: [office.id] }),
      entry({ category: 'resource', title: 'Guide to accessible forms', date: inDays(-8), source: 'https://www.w3.org/WAI/tutorials/forms/', body: 'Labels, error messages and large touch targets for the item form.' }),
      entry({ category: 'question', title: 'Who may mark an item as returned?', date: inDays(-5), body: 'Only the security staff, or also the person who claimed it?' }),
      entry({ category: 'question', title: 'How long do we keep items listed?', date: inDays(-20), resolved: true, body: '60 days, the same as the office keeps them.', source_ids: [office.id] }),
    ],
    files: [chatFile, notesFile],
    phases: [discover, make, pilot],
    milestones: [research, sketches, form, search, gate, review],
    tasks: [
      build('tasks', id, { title: 'Test the form with one security guard', status: 'in_progress', priority: 'high', due_date: inDays(2), milestone_id: form.id, source_ids: [office.id] }),
      build('tasks', id, { title: 'Resize photos in the browser', status: 'in_progress', due_date: inDays(4), milestone_id: form.id }),
      build('tasks', id, { title: 'Get permission to use the campus map', status: 'blocked', due_date: inDays(-1), milestone_id: search.id, description: 'Waiting for an answer from the estate office.' }),
      build('tasks', id, { title: 'Write the list of synonyms for search', due_date: inDays(9), milestone_id: search.id }),
      build('tasks', id, { title: 'Print posters for the pilot', priority: 'low', due_date: inDays(26), milestone_id: gate.id }),
      build('tasks', id, { title: 'Collect wording from the paper register', status: 'completed', milestone_id: form.id, source_ids: [office.id] }),
      build('tasks', id, { title: 'Draw the first sketches', status: 'completed', milestone_id: sketches.id }),
    ],
  }
  return { data, bytes: new Map([[chatFile.id, chat], [notesFile.id, notes]]) }
}

/**
 * An answer in the format the prompt asks for, written by hand. It lets a visitor
 * try the review step without leaving the app. It does not come from an AI.
 */
export function sampleAnswer(data: ProjectData): string {
  const code = (type: 'entries' | 'milestones', title: string) => {
    const row = (data[type] as { id: string; title: string }[]).find((r) => r.title === title)
    return row ? codeOf(type, row.id) : ''
  }
  const source = code('entries', EXAM_CHAT)
  return JSON.stringify({
    project: codeOf('project', data.project.id),
    summary: 'The pilot moves by two weeks because of the exams, and the chat feature is dropped. How to handle photos of ID cards is still open.',
    changes: [
      { action: 'update_milestone', id: code('milestones', PILOT), target_date: inDays(46), source, quote: 'The pilot moves by two weeks', reason: 'Exams start on Monday.' },
      { action: 'add_memory', category: 'decision', title: 'No chat feature in the first version', body: 'Dropped in exchange for two more weeks. People can use email.', source, quote: 'we drop the chat feature' },
      { action: 'add_memory', category: 'question', title: 'How do we handle photos of ID cards?', source, quote: 'not settled how to handle photos of ID cards' },
      { action: 'add_task', title: 'Ask the security office about ID card photos', priority: 'high', due_date: inDays(5), source, reason: 'Dev suggested asking them.' },
    ],
    uncertainties: ['It is not clear whether the date of the final decision moves as well.'],
  }, null, 2)
}
