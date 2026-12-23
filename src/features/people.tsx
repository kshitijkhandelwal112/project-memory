import { cx } from '../components/ui'
import { useNames } from '../data/project'

/** Initials in a quiet circle. The full name is always in the title. */
export function Person({ id, withName, className }: { id: string | null | undefined; withName?: boolean; className?: string }) {
  const nameOf = useNames()
  if (!id) return null
  const name = nameOf(id)
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)} title={name}>
      <span aria-hidden={withName} className="inline-flex size-6 items-center justify-center rounded-full bg-ink text-[0.6875rem] font-bold text-white">{initials}</span>
      {withName ? <span>{name}</span> : <span className="sr-only">{name}</span>}
    </span>
  )
}
