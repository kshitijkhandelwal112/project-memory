// Every kind of record the app stores. Dates are "YYYY-MM-DD", moments are ISO timestamps.

export const CATEGORIES = {
  discussion: 'Discussions and summaries',
  decision: 'Decisions',
  idea: 'Ideas',
  technical: 'Technical notes',
  resource: 'Resources',
  question: 'Open questions',
} as const
export type Category = keyof typeof CATEGORIES
/** For one entry: "Add decision: ..." */
export const CATEGORY_ENTRY: Record<Category, string> = {
  discussion: 'discussion', decision: 'decision', idea: 'idea', technical: 'technical note', resource: 'resource', question: 'question',
}
export const STAGES = { upcoming: 'Upcoming', active: 'Active', completed: 'Completed' } as const
export type Stage = keyof typeof STAGES
export const TASK_STATUSES = { not_started: 'Not started', in_progress: 'In progress', blocked: 'Blocked', completed: 'Completed' } as const
export type TaskStatus = keyof typeof TASK_STATUSES
export const PRIORITIES = { low: 'Low', medium: 'Medium', high: 'High' } as const
export type Priority = keyof typeof PRIORITIES

export interface Project {
  id: string
  name: string
  description: string
  /** Background that is given to Claude with every prompt. */
  context: string
  created_at: string
  /** Moves forward with every change inside the project, so we know if a backup is out of date. */
  updated_at: string
  last_backup_at: string | null
  /** Only the invented example project has this mark. */
  sample?: boolean
}

/** What all records inside a project have in common. */
interface Row {
  id: string
  project_id: string
  created_at: string
  updated_at: string
}
/** Things that can say where they come from: the memory entries they are based on. */
interface Sourced {
  source_ids: string[]
}

export interface Entry extends Row, Sourced {
  category: Category
  title: string
  body: string
  /** When it happened, which may be before it was written down. */
  date: string
  /** Free text or a link: "WhatsApp group, Tuesday", "https://...". */
  source: string
  file_ids: string[]
  /** Only meaningful for questions. */
  resolved: boolean
}

/** What we know about a file. Its bytes live in a separate store, so lists stay fast. */
export interface FileInfo extends Row {
  name: string
  type: string
  size: number
  description: string
  /** Text found inside the file, for search and for Claude prompts. */
  text: string
}

export interface Phase extends Row {
  title: string
  description: string
  position: number
  start_date: string | null
  end_date: string | null
  status: Stage
}

export interface Milestone extends Row, Sourced {
  phase_id: string | null
  title: string
  description: string
  position: number
  start_date: string | null
  target_date: string | null
  status: Stage
  progress: number
}

export interface Task extends Row, Sourced {
  milestone_id: string | null
  title: string
  description: string
  due_date: string | null
  status: TaskStatus
  priority: Priority
  completed_at: string | null
}

/** The record type behind each table name. */
export interface Tables {
  entries: Entry
  files: FileInfo
  phases: Phase
  milestones: Milestone
  tasks: Task
}
export type Table = keyof Tables
export const TABLES: Table[] = ['entries', 'files', 'phases', 'milestones', 'tasks']

export type ProjectData = { project: Project } & { [T in Table]: Tables[T][] }
