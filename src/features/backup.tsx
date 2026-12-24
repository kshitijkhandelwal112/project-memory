import { useState } from 'react'
import { pack, safeName } from '../backup/backup'
import { Button } from '../components/ui'
import { markBackedUp, saveAs } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { AppError, getStore } from '../data/store'
import type { Project } from '../data/types'
import { ago, today } from '../lib/format'

const DAY = 86_400_000
export type BackupState = 'never' | 'changed' | 'current'
export const backupState = (p: Project): BackupState => (!p.last_backup_at ? 'never' : p.updated_at > p.last_backup_at ? 'changed' : 'current')
/** Worth a visible reminder: never backed up, or unsaved changes for a week. */
export const backupIsDue = (p: Project) => !p.sample && (backupState(p) === 'never' || (backupState(p) === 'changed' && Date.now() - Date.parse(p.last_backup_at!) > 7 * DAY))

export const BackupStatus = ({ project }: { project: Project }) => (
  <span className={backupIsDue(project) ? 'block font-semibold text-ink' : 'block'}>
    {backupState(project) === 'never' ? 'Not backed up yet' : `Last backup ${ago(project.last_backup_at!)}${backupState(project) === 'changed' ? ', changed since' : ''}`}
  </span>
)

export function BackupButton({ small }: { small?: boolean }) {
  const { project } = useProject()
  const [progress, setProgress] = useState<string>()
  const backup = useAction(async () => {
    try {
      setProgress('Collecting records')
      const store = await getStore()
      const startedAt = new Date().toISOString() // changes made while packing count as "after the backup"
      const data = await store.loadProject(project.id)
      if (!data) throw new AppError('This project no longer exists in this browser.')
      const { zip, missing } = await pack(data, store.readBytes, setProgress, startedAt)
      saveAs(zip, `${safeName(project.name)}-backup-${today()}.zip`)
      await markBackedUp(project.id, startedAt)
      if (missing.length) throw new AppError(`The backup was downloaded, but these originals were missing in the browser: ${missing.join(', ')}.`)
    } finally {
      setProgress(undefined)
    }
  }, { done: 'Backup downloaded. Keep it somewhere outside this browser.' })
  return <Button look="primary" small={small} busy={backup.busy} onClick={() => backup.start()}>{progress ?? 'Download backup'}</Button>
}
