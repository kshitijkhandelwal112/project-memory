import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type Kind = 'info' | 'error'
const ToastContext = createContext<(message: string, kind?: Kind) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: Kind }[]>([])
  const next = useRef(0)
  const show = useCallback((message: string, kind: Kind = 'info') => {
    const id = next.current++
    setToasts((all) => [...all.slice(-2), { id, message, kind }])
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), kind === 'error' ? 9000 : 3500)
  }, [])
  return (
    <ToastContext value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-100 flex flex-col items-center gap-2">
        {toasts.map((t) => (
          <p key={t.id} className={`appear pointer-events-auto max-w-lg rounded-lg px-4 py-2.5 text-sm text-white ${t.kind === 'error' ? 'bg-late' : 'bg-ink'}`}>
            {t.message}
          </p>
        ))}
      </div>
    </ToastContext>
  )
}
