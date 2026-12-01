import clsx from 'clsx'
import { CheckCircle2, X, XCircle } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

interface Toast { id: number; tone: 'success' | 'danger'; message: string }

const ToastContext = createContext<(message: string, tone?: Toast['tone']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))

  const push = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, tone, message }])
    setTimeout(() => dismiss(id), 4500)
  }, [])

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 lg:bottom-4 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'pointer-events-auto flex w-full max-w-md animate-rise items-center gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-paper shadow-pop',
            )}
          >
            {t.tone === 'success'
              ? <CheckCircle2 className="size-4 shrink-0 text-[#7BD3A4]" aria-hidden />
              : <XCircle className="size-4 shrink-0 text-[#F2A099]" aria-hidden />}
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismiss(t.id)} className="-mr-1 rounded p-1 text-paper/70 hover:text-paper cursor-pointer" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)
