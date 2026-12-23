// The rows we read from the database (only the columns the app uses).
import type { Method } from '../lib/extract'
import type { ChangeKind, MemoryCategory, Point } from '../../shared/domain'

export interface Project {
  id: string; name: string; description: string; category: string; overview: string
  members_can_edit_roadmap: boolean; members_can_edit_memory: boolean; version: number; created_at: string
}
export interface Member { id: string; user_id: string; display_name: string; role: 'owner' | 'member'; status: 'active' | 'removed'; joined_at: string }
export interface JoinRequest { id: string; display_name: string; message: string; status: string; created_at: string }
export type SourceKind = 'text' | 'whatsapp' | 'document' | 'image' | 'link' | 'file'
export interface Source {
  id: string; contributor_id: string; kind: SourceKind; title: string; description: string; body: string; url: string | null
  section: MemoryCategory | null; status: 'stored' | 'processing' | 'processed' | 'failed'; created_at: string
}
export type FileCategory = 'screenshot' | 'document' | 'image' | 'data' | 'code' | 'archive' | 'other'
export interface ProjectFile {
  id: string; project_id: string; source_id: string; folder_id: string | null; uploaded_by: string; name: string; mime_type: string; size_bytes: number
  storage_path: string; category: FileCategory; description: string; extraction_method: Method
  extraction_status: 'pending' | 'done' | 'failed' | 'unsupported'; created_at: string
}
export interface Folder { id: string; name: string; created_by: string }
export interface MemoryEntry {
  id: string; category: MemoryCategory; title: string; body: string; status: 'active' | 'resolved' | 'superseded' | 'archived'
  decided_on: string | null; supersedes_id: string | null; created_by: string; updated_by: string; version: number; created_at: string; updated_at: string
}
export interface Revision {
  id: number; version: number; category: MemoryCategory; title: string; body: string; status: string; changed_by: string; proposal_id: string | null; created_at: string
}
export type Stage = 'upcoming' | 'active' | 'completed'
export interface Phase {
  id: string; title: string; description: string; position: number; start_date: string | null; end_date: string | null; status: Stage; version: number
}
export interface Milestone {
  id: string; phase_id: string | null; title: string; description: string; position: number; start_date: string | null; target_date: string | null
  status: Stage; progress: number; completed_at: string | null; version: number
  assignee_ids: string[]; depends_on_ids: string[]
}
export type TaskStatus = 'not_started' | 'in_progress' | 'completed' | 'blocked'
export interface Task {
  id: string; milestone_id: string | null; title: string; description: string; assignee_id: string | null; due_date: string | null; status: TaskStatus
  priority: 'low' | 'medium' | 'high'; created_by: string; completed_at: string | null; version: number; created_at: string
}
export interface SourceLink { id: string; source_id: string; memory_entry_id: string | null; task_id: string | null; milestone_id: string | null; created_by: string }
export interface ProposalChange {
  id: string; proposal_id: string; position: number; kind: ChangeKind; target_id: string | null; before: Record<string, unknown> | null
  payload: Record<string, unknown>; original_payload: Record<string, unknown> | null; reason: string; evidence: string; source_id: string | null
  status: 'pending' | 'approved' | 'rejected'; applied_entity_id: string | null; decided_at: string | null
}
export interface Proposal {
  id: string; ai_session_id: string | null; origin: 'ai' | 'member'; created_by: string; title: string; summary: string; points: Point[]; uncertainties: string[]; questions: string[]
  status: 'pending' | 'approved' | 'partial' | 'rejected' | 'noted'; created_at: string; decided_at: string | null; decided_by: string | null
  proposal_changes: ProposalChange[]; proposal_sources: { source_id: string }[]
}
export interface AiSession { id: string; requested_by: string; kind: string; status: 'running' | 'succeeded' | 'failed'; error: string | null; model: string; created_at: string; ai_session_sources: { source_id: string }[] }
export interface Activity {
  id: number; actor_id: string | null; kind: string; summary: string; entity_type: string | null; entity_id: string | null
  proposal_id: string | null; details: Record<string, unknown>; created_at: string
}
