import { message } from '@/shared/api'
import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

export function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="notice">
      <AlertCircle size={19} />
      <span>{typeof error === 'string' ? error : message(error)}</span>
      {retry && (
        <button type="button" className="compact" onClick={retry}>
          Повторить
        </button>
      )}
    </div>
  )
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={20} />
      Загружаем данные…
    </div>
  )
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={29} strokeWidth={1.6} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
