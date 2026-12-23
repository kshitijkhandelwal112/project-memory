// The small set of building blocks every page uses.

import * as RadixDialog from '@radix-ui/react-dialog'
import * as RadixMenu from '@radix-ui/react-dropdown-menu'
import { Check, Copy, LoaderCircle, MoreHorizontal, X } from 'lucide-react'
import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router'
import { useToast } from './toast'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// ------------------------------------------------------------------------- buttons ---
type Look = 'primary' | 'plain' | 'quiet' | 'danger'
const looks: Record<Look, string> = {
  primary: 'bg-pen text-white hover:bg-pen-dark',
  plain: 'border bg-paper hover:border-ink/40',
  quiet: 'text-muted hover:bg-ink/6 hover:text-ink',
  danger: 'border border-late/40 bg-paper text-late hover:bg-late-soft',
}
const buttonClass = (look: Look, small?: boolean) =>
  cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50',
    small ? 'min-h-8 px-2.5 text-sm' : 'min-h-10 px-4', looks[look])

export function Button({ look = 'plain', small, busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; small?: boolean; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={cx(buttonClass(look, small), className)}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}
export function ButtonLink({ look = 'plain', small, className, ...rest }: LinkProps & { look?: Look; small?: boolean }) {
  return <Link {...rest} className={cx(buttonClass(look, small), className as string)} />
}
export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}
      className={cx('inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-ink/6 hover:text-ink disabled:opacity-30', rest.className)}>
      {children}
    </button>
  )
}
export function CopyButton({ text, label = 'Copy', look = 'plain', small = true }: { text: string; label?: string; look?: Look; small?: boolean }) {
  const [copied, setCopied] = useState(false)
  const toast = useToast()
  return (
    <Button look={look} small={small} onClick={async () => {
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        return toast('The browser did not allow copying. Select the text and copy it yourself.', 'error')
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }}>
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? 'Copied' : label}
    </Button>
  )
}

// -------------------------------------------------------------------------- fields ---
const fieldClass = 'rounded-lg border border-[#a9b3c8] bg-paper px-3 py-2 placeholder:text-muted/70 focus-visible:border-pen focus-visible:outline-1 focus-visible:outline-offset-0'
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldClass, 'w-full', className)} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={4} {...p} className={cx(fieldClass, 'w-full', className)} />
/** "narrow" is only as wide as its text, for filters that stand next to each other. */
export const Select = ({ className, narrow, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { narrow?: boolean }) => (
  <select {...p} className={cx(fieldClass, 'min-h-10 max-w-full', !narrow && 'w-full', className)} />
)

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-semibold">{label}</label>
      {children(id)}
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ dialog and menu ---
export function Dialog({ title, onClose, children, wide, form }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; /** Holds typed text: a click next to it must not throw that away. */ form?: boolean }) {
  return (
    <RadixDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/45" />
        <RadixDialog.Content aria-describedby={undefined} onInteractOutside={(e) => form && e.preventDefault()}
          className={cx('fixed z-50 flex flex-col bg-paper max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[92dvh] max-sm:rounded-t-2xl',
            'sm:top-1/2 sm:left-1/2 sm:max-h-[88dvh] sm:w-[calc(100vw-3rem)] sm:-translate-1/2 sm:rounded-2xl', wide ? 'sm:max-w-4xl' : 'sm:max-w-xl')}>
          <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
            <RadixDialog.Title className="text-xl [overflow-wrap:anywhere]">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild><IconButton label="Close"><X className="size-5" /></IconButton></RadixDialog.Close>
          </div>
          <div className="overflow-y-auto px-6 pt-1 pb-6">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

export interface MenuItem { label: string; onSelect: () => void; danger?: boolean; hidden?: boolean; disabled?: boolean }
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const visible = items.filter((i) => !i.hidden)
  if (!visible.length) return null
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild><IconButton label={label}><MoreHorizontal className="size-5" /></IconButton></RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content align="end" sideOffset={4} className="z-60 min-w-44 rounded-lg border bg-paper p-1 shadow-lg shadow-ink/10">
          {visible.map((i) => (
            <RadixMenu.Item key={i.label} onSelect={i.onSelect} disabled={i.disabled}
              className={cx('cursor-pointer rounded-md px-3 py-1.5 text-sm outline-none data-disabled:opacity-40 data-highlighted:bg-canvas', i.danger && 'text-late')}>
              {i.label}
            </RadixMenu.Item>
          ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  )
}

/** Asks before something that cannot be undone. */
export function Confirm({ title, children, action, keep = 'Keep it', onConfirm, onClose, busy }: { title: string; children: ReactNode; action: string; keep?: string; onConfirm: () => void; onClose: () => void; busy?: boolean }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="space-y-5">
        <div className="space-y-2 text-muted">{children}</div>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{keep}</Button>
          <Button look="danger" busy={busy} onClick={onConfirm}>{action}</Button>
        </div>
      </div>
    </Dialog>
  )
}

// -------------------------------------------------------------------------- display ---
type Tone = 'neutral' | 'pen' | 'good' | 'late' | 'marker'
const tones: Record<Tone, string> = {
  neutral: 'bg-ink/7 text-ink', pen: 'bg-pen-soft text-pen-dark', good: 'bg-good-soft text-good', late: 'bg-late-soft text-late', marker: 'bg-marker text-ink',
}
export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.8125rem] leading-5 font-semibold whitespace-nowrap', tones[tone])}>{children}</span>
)

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="max-w-2xl min-w-0">
        <h1 className="text-[1.75rem]">{title}</h1>
        {children && <p className="mt-1.5 text-muted">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

/** A sheet of paper on the desk. Pages use a few large ones, not many small cards. */
export const Sheet = ({ className, children }: { className?: string; children: ReactNode }) => (
  <section className={cx('rounded-xl border bg-paper', className)}>{children}</section>
)

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-6 py-12 text-center">
      <h2 className="text-lg">{title}</h2>
      {children && <p className="mt-1.5 text-muted">{children}</p>}
      {action && <div className="mt-5 flex justify-center gap-2">{action}</div>}
    </div>
  )
}

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <p className="flex items-center justify-center gap-2 py-12 text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden />{label}</p>
)

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  return (
    <div className={cx('rounded-lg px-4 py-3 text-[0.9375rem]', { info: 'bg-pen-soft', warn: 'bg-marker-soft', error: 'bg-late-soft' }[tone])} role={tone === 'error' ? 'alert' : undefined}>
      {children}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-ink/6 p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}
          className={cx('rounded-md px-3 py-1 text-[0.9375rem] font-semibold whitespace-nowrap', v === value ? 'bg-paper' : 'text-muted hover:text-ink')}>
          {text}
        </button>
      ))}
    </div>
  )
}
