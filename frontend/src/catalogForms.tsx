import { useState, type FormEvent, type ReactNode } from 'react'
import { api, blob, message, type Schemas } from './api'
import { categories, kinds } from './format'
import { Modal, Notice, notify } from './ui'
import { CatalogInputError, parseTransferAmount, transferMutation } from './catalogData'

type Version = Schemas['Version']
type Transfer = Schemas['Transfer']
type Metadata = Schemas['Metadata']

function field(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim()
}

function goToVersion(version: Version) {
  location.hash = '/catalog/' + encodeURIComponent(version.id)
}

export function CatalogForm({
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
  const [error, setError] = useState('')
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || disabled) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await perform(data)
    } catch (e) {
      setError(e instanceof CatalogInputError ? e.message : message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={onClose} busy={busy} wide={wide}>
      <form className="stack" onSubmit={send} aria-busy={busy}>
        <Notice error={error} />
        <fieldset className="stack catalog-fieldset" disabled={busy}>
          {children}
        </fieldset>
        <div className="actions">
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

function MetadataFields({ metadata, importing }: { metadata?: Metadata; importing?: boolean }) {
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
        <select name="category" defaultValue={metadata?.category ?? 'training'}>
          {Object.entries(categories).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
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

export function ImportDialog({ versions, onClose }: { versions: Version[]; onClose: () => void }) {
  const [source, setSource] = useState('file')
  async function importVersion(values: FormData) {
    const name = field(values, 'name')
    const department = field(values, 'department')
    if (!department) throw new CatalogInputError('Укажите подразделение')
    const payload = new FormData()
    for (const key of ['category', 'kind', 'parent_id']) payload.set(key, field(values, key))
    payload.set('department', department)
    if (name) payload.set('name', name)
    if (source === 'file') {
      const file = values.get('file')
      if (
        !(file instanceof File) ||
        !/\.(csv|json)$/i.test(file.name) ||
        !file.size ||
        file.size > 5 * 1024 * 1024
      ) {
        throw new CatalogInputError('Выберите непустой CSV или JSON объёмом до 5 МБ')
      }
      payload.set('file', file)
    } else {
      const format = field(values, 'format')
      const sample = await blob(
        '/sample?' + new URLSearchParams({ format, dirty: String(source === 'dirty') }),
      )
      payload.set(
        'file',
        sample,
        'Учебные переводы' + (source === 'dirty' ? ' с ошибками' : '') + '.' + format,
      )
    }
    const version = await api<Version>('/versions', 'POST', payload)
    notify('Версия импортирована')
    goToVersion(version)
  }
  return (
    <CatalogForm
      title="Импорт набора данных"
      submit="Импортировать"
      onClose={onClose}
      perform={importVersion}
    >
      <div className="fields">
        <label className="full">
          Источник
          <select value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="file">Выбрать файл</option>
            <option value="clean">Демоданные · корректные записи</option>
            <option value="dirty">Демоданные · записи с ошибками</option>
          </select>
        </label>
        {source === 'file' ? (
          <label className="full">
            Файл
            <input type="file" name="file" accept=".csv,.json,text/csv,application/json" required />
            <span className="small muted">CSV или JSON, до 5 МБ</span>
          </label>
        ) : (
          <label className="full">
            Формат демоданных
            <select name="format">
              <option value="json">JSON</option>
              <option value="csv">CSV</option>
            </select>
          </label>
        )}
      </div>
      <MetadataFields importing />
      <div className="fields">
        <label>
          Вид версии
          <select name="kind">
            {Object.entries(kinds).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Исходная версия
          <select name="parent_id">
            <option value="">Создать новый набор</option>
            {versions
              .filter((v) => !v.archived_at)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · версия {v.revision}
                </option>
              ))}
          </select>
        </label>
      </div>
    </CatalogForm>
  )
}

export function MetadataDialog({
  version,
  onClose,
  refresh,
}: {
  version: Version
  onClose: () => void
  refresh: () => void
}) {
  async function save(values: FormData) {
    const name = field(values, 'name')
    const department = field(values, 'department')
    if (!name || !department) throw new CatalogInputError('Укажите название и подразделение')
    await api('/versions/' + encodeURIComponent(version.id), 'PATCH', {
      name,
      department,
      category: field(values, 'category'),
    })
    notify('Метаданные сохранены')
    refresh()
    onClose()
  }
  return (
    <CatalogForm title="Редактирование метаданных" submit="Сохранить" onClose={onClose} perform={save}>
      <MetadataFields metadata={version} />
    </CatalogForm>
  )
}

export function LifecycleDialog({
  version,
  remove,
  onClose,
  refresh,
}: {
  version: Version
  remove: boolean
  onClose: () => void
  refresh: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const archived = Boolean(version.archived_at)
  const action = remove ? 'Удалить версию' : archived ? 'Вернуть из архива' : 'Архивировать версию'
  async function save() {
    const path = '/versions/' + encodeURIComponent(version.id)
    if (remove) {
      await api(path, 'DELETE', { confirm: confirmed })
      notify('Версия удалена')
      location.hash = '/catalog'
    } else {
      await api(path + '/archive', 'POST', { archived: !archived })
      notify(archived ? 'Версия возвращена из архива' : 'Версия архивирована')
      refresh()
      onClose()
    }
  }
  return (
    <CatalogForm
      title={action}
      submit={action}
      onClose={onClose}
      perform={save}
      danger={remove}
      disabled={!confirmed}
    >
      <p>
        <strong>{version.name}</strong> · версия {version.revision}
      </p>
      <p>
        {remove
          ? 'Исходный файл, операции и результаты анализа этой версии будут удалены без возможности отмены.'
          : archived
            ? 'Версия снова будет доступна для редактирования и запуска анализа.'
            : 'Версия будет доступна для просмотра. Редактирование и новые запуски анализа станут недоступны.'}
      </p>
      <label className="row catalog-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        {remove ? 'Подтверждаю удаление и потерю результатов' : 'Подтверждаю действие с архивом'}
      </label>
    </CatalogForm>
  )
}

export function TransferDialog({
  version,
  transfer,
  remove,
  onClose,
  dirty,
}: {
  version: Version
  transfer: Transfer | null
  remove: boolean
  onClose: () => void
  dirty: boolean
}) {
  const [confirmed, setConfirmed] = useState(false)
  const action = remove ? 'Удалить перевод' : transfer ? 'Изменить перевод' : 'Добавить перевод'
  async function save(values: FormData) {
    const path = transferMutation(version.id, transfer?.id ?? null, dirty, confirmed)
    const input: Schemas['TransferInput'] | undefined = remove
      ? undefined
      : {
          id: transfer?.id ?? field(values, 'id'),
          from: field(values, 'from'),
          to: field(values, 'to'),
          from_client: field(values, 'from_client'),
          to_client: field(values, 'to_client'),
          amount_minor: parseTransferAmount(field(values, 'amount_minor')),
          currency: field(values, 'currency').toUpperCase(),
          occurred_at: field(values, 'occurred_at'),
          device: field(values, 'device'),
          ip: field(values, 'ip'),
        }
    if (
      input &&
      (!/^[A-Za-z0-9._-]{1,96}$/.test(input.id) ||
        !input.from ||
        !input.to ||
        !input.from_client ||
        !input.to_client ||
        !/T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(input.occurred_at) ||
        !Number.isFinite(Date.parse(input.occurred_at)))
    ) {
      throw new CatalogInputError('Проверьте обязательные поля, сумму и время с часовым поясом')
    }
    const result = await api<Version>(path, remove ? 'DELETE' : transfer ? 'PUT' : 'POST', input)
    notify('Создана версия ' + result.revision)
    goToVersion(result)
  }
  return (
    <CatalogForm
      title={action}
      submit={remove ? 'Удалить в новой версии' : 'Сохранить новую версию'}
      onClose={onClose}
      perform={save}
      danger={remove}
      wide={!remove}
      disabled={dirty && !confirmed}
    >
      <p className="muted small">Изменение сохранится в новой версии набора.</p>
      {remove ? (
        <p>
          Удалить перевод <strong>{transfer?.id}</strong> из новой версии?
        </p>
      ) : (
        <div className="fields">
          <label className="full">
            Идентификатор
            <input
              name="id"
              required
              readOnly={Boolean(transfer)}
              defaultValue={transfer?.id}
              maxLength={96}
              pattern={'[A-Za-z0-9._\\-]+'}
            />
          </label>
          <label>
            Счёт отправителя
            <input name="from" maxLength={128} required defaultValue={transfer?.from} />
          </label>
          <label>
            Счёт получателя
            <input name="to" maxLength={128} required defaultValue={transfer?.to} />
          </label>
          <label>
            Клиент отправителя
            <input name="from_client" maxLength={128} required defaultValue={transfer?.from_client} />
          </label>
          <label>
            Клиент получателя
            <input name="to_client" maxLength={128} required defaultValue={transfer?.to_client} />
          </label>
          <label>
            Сумма в минимальных единицах
            <input
              inputMode="numeric"
              name="amount_minor"
              required
              defaultValue={transfer?.amount_minor}
            />
          </label>
          <label>
            Валюта
            <input
              name="currency"
              maxLength={3}
              pattern="[A-Za-z]{3}"
              required
              defaultValue={transfer?.currency ?? 'RUB'}
            />
          </label>
          <label className="full">
            Время с часовым поясом
            <input
              name="occurred_at"
              required
              defaultValue={transfer?.occurred_at ?? new Date().toISOString()}
            />
          </label>
          <label>
            Устройство
            <input name="device" maxLength={128} defaultValue={transfer?.device} />
          </label>
          <label>
            IP-адрес
            <input name="ip" defaultValue={transfer?.ip} />
          </label>
        </div>
      )}
      {dirty && (
        <label className="row catalog-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          Создать версию только из строк, прошедших проверку
        </label>
      )}
    </CatalogForm>
  )
}
