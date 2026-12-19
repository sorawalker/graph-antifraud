import { message } from '@/shared/api'
import { AlertCircle } from 'lucide-react'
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
const rows = (
  <div className="skeleton-rows">
    {[0, 1, 2, 3, 4].map((row) => (
      <div key={row}>
        <i />
        <i />
        <i />
        <i />
      </div>
    ))}
  </div>
)
const summary = (
  <div className="skeleton-summary">
    <i />
    <i />
    <i />
    <i />
  </div>
)
const fields = (
  <div className="skeleton-fields">
    <i />
    <i />
    <i />
  </div>
)
const graph = (
  <div className="skeleton-graph">
    <i />
    <i />
  </div>
)
const skeletons = {
  table: rows,
  dashboard: (
    <>
      {summary}
      {rows}
      <div className="skeleton-charts">
        <i />
        <i />
      </div>
    </>
  ),
  form: fields,
  profile: (
    <div className="skeleton-profile">
      <i />
      {fields}
    </div>
  ),
  graph,
  detail: (
    <>
      {summary}
      {rows}
    </>
  ),
  investigation: (
    <>
      {summary}
      {graph}
      {rows}
    </>
  ),
}

export function Loading({
  children = 'Загружаем данные…',
  variant = 'table',
}: {
  children?: string
  variant?: keyof typeof skeletons
}) {
  return (
    <div className="skeleton" role="status">
      <span>{children}</span>
      <div aria-hidden="true">{skeletons[variant]}</div>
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
