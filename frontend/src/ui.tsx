import { AlertCircle, Inbox, LoaderCircle, X, CheckCircle2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export function Notice({ error, retry }: { error: string; retry?: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="notice">
      <AlertCircle size={19} />
      <span>{error}</span>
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
export function Modal({
  title,
  onClose,
  children,
  wide,
  busy,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-labelledby={id}
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="modal-head spread">
        <h2 id={id}>{title}</h2>
        <button
          className="ghost icon-only"
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Закрыть"
          title="Закрыть"
        >
          <X size={20} />
        </button>
      </div>
      <div className="modal-body stack">{children}</div>
    </dialog>
  )
}

export function notify(text: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: text }))
}

export function Toast() {
  const [text, setText] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      setText((e as CustomEvent<string>).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => setText(''), 4300)
    }
    window.addEventListener('toast', show)
    return () => {
      window.removeEventListener('toast', show)
      clearTimeout(timer)
    }
  }, [])
  return (
    <div aria-live="polite">
      {text && (
        <div className="toast">
          <CheckCircle2 size={20} />
          {text}
        </div>
      )}
    </div>
  )
}
