import { message } from '@/shared/api'
import { AlertCircle, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

function revealFormError(element: HTMLDivElement | null) {
  const form = element?.closest('form')
  if (!element || !form) return
  const reveal = () => element.scrollIntoView?.({ block: 'center' })
  reveal()
  // Submitting the same invalid values can leave the original alert mounted.
  const onSubmit = () =>
    requestAnimationFrame(() => {
      if (element.isConnected) reveal()
    })
  form.addEventListener('submit', onSubmit)
  return () => form.removeEventListener('submit', onSubmit)
}

export function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="notice" ref={revealFormError}>
      <AlertCircle size={19} aria-hidden="true" />
      <span>{typeof error === 'string' ? error : message(error)}</span>
      {retry && (
        <button type="button" className="compact" onClick={retry}>
          Повторить
        </button>
      )}
    </div>
  )
}
export function Loading({ children = 'Загружаем данные…' }: { children?: ReactNode }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={20} aria-hidden="true" />
      {children}
    </div>
  )
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  )
}
