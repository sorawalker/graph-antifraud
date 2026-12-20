import { useState, type FormEvent, type ReactNode } from 'react'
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
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || disabled) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    try {
      await perform(data)
    } catch (e) {
      setError(e instanceof CatalogInputError ? e.message : e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={onClose} busy={busy} wide={wide}>
      <form className="stack" onSubmit={send} aria-busy={busy}>
        <fieldset className="stack catalog-fieldset" disabled={busy}>
          {children}
        </fieldset>
        <Notice error={error} />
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
