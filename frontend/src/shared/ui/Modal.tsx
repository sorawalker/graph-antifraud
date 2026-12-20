import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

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
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog
      .querySelector<HTMLElement>(
        'form :is(input:not([type=hidden],[type=checkbox],[readonly]), select, textarea):enabled',
      )
      ?.focus({ preventScroll: true })
    // Close before React removes the dialog so the browser can restore focus.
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
