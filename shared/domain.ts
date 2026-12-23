// Words shared by the web app and the Worker. The database enforces the same lists.

export const MEMORY_CATEGORIES = {
  objective: 'Objectives',
  scope: 'Scope and constraints',
  decision: 'Decisions',
  technical: 'Technical notes',
  idea: 'Ideas and proposals',
  completed: 'Completed work',
  blocker: 'Blockers',
  resource: 'Resources',
  plan: 'Future plans',
  question: 'Open questions',
} as const
export type MemoryCategory = keyof typeof MEMORY_CATEGORIES

/** For one entry: "Add decision: ..." */
export const MEMORY_ENTRY: Record<MemoryCategory, string> = {
  objective: 'objective', scope: 'scope or constraint', decision: 'decision', technical: 'technical note', idea: 'idea',
  completed: 'completed work', blocker: 'blocker', resource: 'resource', plan: 'future plan', question: 'open question',
}

export const POINT_TYPES = {
  decision: 'Confirmed decision',
  proposal: 'Proposal',
  opinion: 'Opinion',
  disagreement: 'Disagreement',
  question: 'Pending question',
  action: 'Action item',
  plan_change: 'Change of plan',
  progress: 'Progress',
  blocker: 'Blocker',
} as const
export type PointType = keyof typeof POINT_TYPES

export const CHANGE_KINDS = [
  'project.update', 'memory.create', 'memory.update', 'phase.create', 'phase.update',
  'milestone.create', 'milestone.update', 'task.create', 'task.update',
] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]

/** One suggested change, in the format the database function add_changes() reads. */
export interface ChangeInput {
  kind: ChangeKind
  target_id?: string
  payload: Record<string, unknown>
  reason?: string
  evidence?: string
  source_id?: string
}

export interface Point {
  type: PointType
  text: string
  evidence?: string
  source_id?: string
}

/** What the browser sends to the Worker. */
export type AiRequest =
  | { kind: 'init'; projectId: string; sourceIds: string[] }
  | { kind: 'process'; projectId: string; sourceIds: string[] }
  | { kind: 'roadmap'; projectId: string; instruction: string }

export interface AiStatus {
  ready: boolean
  provider: string
  model: string
  missing?: string
}
