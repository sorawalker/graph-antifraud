import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Metadata } from '@/shared/api'
import { Select, Modal, Notice } from '@/shared/ui'
import { categories } from '@/entities/dataset'
import { CatalogInputError } from '../model/fields'
import './dataset-form.css'

export function DatasetForm({
  title,
  children,
  submit,
  onClose,
  perform,
  danger,
  wide,
  disabled,
}: {
  title: string
  submit: string
  children: ReactNode
  onClose: () => void
  perform: (data: FormData) => Promise<void>
  danger?: boolean
  wide?: boolean
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const form = useRef<HTMLFormElement>(null)
  const errorId = useId()
  useLayoutEffect(() => {
    if (busy || !(error instanceof CatalogInputError) || !error.field) return
    const input = form.current?.elements.namedItem(error.field)
    if (!(input instanceof HTMLElement)) return
    const description = input.getAttribute('aria-describedby')
    input.setAttribute('aria-describedby', description ? description + ' ' + errorId : errorId)
    input.setAttribute('aria-invalid', 'true')
    input.focus()
    return () => {
      input.removeAttribute('aria-invalid')
      if (description) input.setAttribute('aria-describedby', description)
      else input.removeAttribute('aria-describedby')
    }
  }, [busy, error, errorId])
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || disabled) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    try {
      await perform(data)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={onClose} busy={busy} wide={wide}>
      <form
        ref={form}
        className="stack"
        onSubmit={send}
        onChange={(event) => {
          if (
            error instanceof CatalogInputError &&
            event.target instanceof HTMLInputElement &&
            event.target.name === error.field
          )
            setError(null)
        }}
        aria-busy={busy}
      >
        <fieldset className="stack catalog-fieldset" disabled={busy}>
          {children}
        </fieldset>
        {Boolean(error) && (
          <div id={errorId}>
            <Notice error={error instanceof CatalogInputError ? error.message : error} />
          </div>
        )}
        <div className="actions catalog-form-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button type="submit" className={danger ? 'danger' : 'primary'} disabled={busy || disabled}>
            {busy ? 'Подождите…' : submit}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function MetadataFields({ metadata, importing }: { metadata?: Metadata; importing?: boolean }) {
  return (
    <div className="fields">
      <label className="full">
        Название
        <input
          name="name"
          maxLength={120}
          required={!importing}
          defaultValue={metadata?.name}
          placeholder={importing ? 'По умолчанию имя файла' : undefined}
        />
      </label>
      <label>
        Категория
        <Select name="category" defaultValue={metadata?.category ?? 'training'}>
          {Object.entries(categories).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <label>
        Подразделение
        <input
          name="department"
          maxLength={120}
          required
          defaultValue={metadata?.department ?? 'Аналитика'}
        />
      </label>
    </div>
  )
}
