import { useState, type FormEvent } from 'react'
import { DatabaseBackup, Save, ShieldCheck } from 'lucide-react'
import { api, message, useData, type Schemas } from './api'
import { bytes, categories, date, num, roles } from './format'
import { Empty, Loading, Notice, notify } from './ui'
import { actionLabel, auditDetail } from './adminAudit'
import './admin.css'

type User = Schemas['User']
type Role = Schemas['Role']
type Page = 'settings' | 'backups' | 'users' | 'audit'
type Settings = Schemas['Settings']
type Backup = Schemas['Backup']
type BackupKind = Schemas['BackupKind']
type RestoreReport = Schemas['RestoreReport']

const backupKinds: Record<BackupKind, string> = {
  full: 'Полная',
  incremental: 'Инкрементальная',
}

export default function Administration({
  page,
  user,
  refreshUser,
}: {
  page: Page
  user: User
  refreshUser: () => void
}) {
  if (page === 'settings') return <SettingsPage editable={user.role === 'admin'} />
  if (page === 'audit' && user.role !== 'analyst') return <AuditPage />
  if (page === 'users' && user.role === 'admin') {
    return <UsersPage user={user} refreshUser={refreshUser} />
  }
  if (page === 'backups' && user.role === 'admin') return <BackupsPage />
  return <Notice error="Недостаточно прав для просмотра страницы" />
}

function UsersPage({ user, refreshUser }: { user: User; refreshUser: () => void }) {
  const { data, error, loading, reload } = useData<User[]>('/users')
  const [drafts, setDrafts] = useState<Partial<Record<string, Role>>>({})
  const [pending, setPending] = useState<string>()
  const [saveError, setSaveError] = useState('')

  async function save(account: User, role: Role) {
    setPending(account.id)
    setSaveError('')
    try {
      await api<User>(`/users/${encodeURIComponent(account.id)}`, 'PATCH', { role })
      if (account.id === user.id) refreshUser()
      reload()
      notify('Роль пользователя обновлена')
    } catch (error) {
      setSaveError(message(error))
    } finally {
      setPending(undefined)
    }
  }

  const adminCount = data?.filter((account) => account.role === 'admin').length
  return (
    <div className="stack admin-page">
      <Notice error={error} retry={reload} />
      <Notice error={saveError} />
      {loading && !data && <Loading />}
      {data?.length === 0 && <Empty title="Пользователей пока нет" />}
      {!!data?.length && (
        <section className="panel" aria-label="Учётные записи">
          <div className="pad">
            <h2>Учётные записи</h2>
            <p className="muted small admin-description">
              Администратор управляет доступом, аналитик работает с данными, аудитор просматривает журнал
              действий.
            </p>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Логин</th>
                  <th scope="col">Текущая роль</th>
                  <th scope="col">Назначение роли</th>
                </tr>
              </thead>
              <tbody>
                {data.map((account) => {
                  const role = drafts[account.id] ?? account.role
                  const isLastAdmin = account.role === 'admin' && adminCount === 1
                  return (
                    <tr key={account.id}>
                      <th scope="row">
                        {account.login}{' '}
                        {account.id === user.id && <span className="muted small">Вы</span>}
                      </th>
                      <td>
                        <span className={`tag${account.role === 'admin' ? ' blue' : ''}`}>
                          {roles[account.role]}
                        </span>
                      </td>
                      <td>
                        {isLastAdmin ? (
                          <span className="muted small">Последний администратор</span>
                        ) : (
                          <div className="row">
                            <select
                              aria-label={`Новая роль для ${account.login}`}
                              value={role}
                              disabled={!!pending || loading}
                              onChange={(event) => {
                                const nextRole = event.currentTarget.value as Role
                                setDrafts((value) => ({ ...value, [account.id]: nextRole }))
                              }}
                            >
                              {Object.entries(roles).map(([id, label]) => (
                                <option key={id} value={id}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="compact"
                              disabled={!!pending || loading || account.role === role}
                              onClick={() => void save(account, role)}
                            >
                              {pending === account.id ? 'Сохраняем…' : 'Сохранить роль'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

function AuditPage() {
  const { data, error, loading, reload } = useData<Schemas['AuditEvent'][]>('/audit')
  const [query, setQuery] = useState('')
  const terms = query.toLocaleLowerCase('ru').trim().split(/\s+/).filter(Boolean)
  const rows = data
    ?.map((event) => ({
      ...event,
      label: actionLabel(event.action),
      description: auditDetail(event),
      time: date(event.created_at),
    }))
    .filter((event) => {
      const searchable = [event.label, event.user, event.description, event.time, event.detail]
        .join(' ')
        .toLocaleLowerCase('ru')
      return terms.every((term) => searchable.includes(term))
    })

  return (
    <div className="stack admin-page">
      <Notice error={error} retry={reload} />
      {loading && !data && <Loading />}
      {data && (
        <section className="panel" aria-label="События журнала">
          <div className="pad spread">
            <label className="admin-search">
              Поиск по журналу
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder="Пользователь, действие или дата"
              />
            </label>
            <p className="muted small" role="status">
              Записей в выборке · {num(rows?.length ?? 0)}
            </p>
          </div>
          {rows?.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Дата и время</th>
                    <th scope="col">Пользователь</th>
                    <th scope="col">Действие</th>
                    <th scope="col">Подробности</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((event) => (
                    <tr key={event.id}>
                      <td className="admin-time">{event.time}</td>
                      <td>{event.user}</td>
                      <td>{event.label}</td>
                      <td className="muted">{event.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title={query.trim() ? 'По запросу ничего не найдено' : 'Журнал пока пуст'} />
          )}
        </section>
      )}
    </div>
  )
}

function SettingsPage({ editable }: { editable: boolean }) {
  const { data, error, loading, reload } = useData<Settings>('/settings')
  if (!data)
    return (
      <>
        {loading && <Loading />}
        <Notice error={error} retry={reload} />
      </>
    )
  return <SettingsForm editable={editable} initial={data} key={JSON.stringify(data)} />
}

function SettingsForm({ initial, editable }: { initial: Settings; editable: boolean }) {
  const [saved, setSaved] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const policy = saved.policies.map(({ id }) => ({
      id,
      archive_days: Number(fields.get(`${id}-archive`)),
      delete_days: Number(fields.get(`${id}-delete`)),
    }))
    if (policy.some((row) => row.delete_days < row.archive_days)) {
      setError('Срок хранения должен быть не короче срока до архивации для каждой категории')
      return
    }
    const input: Settings = {
      dark_days: Number(fields.get('dark_days')),
      rub_per_gb: Number(fields.get('rub_per_gb')),
      kwh_per_gb: Number(fields.get('kwh_per_gb')),
      policies: policy,
    }
    setError('')
    setSaving(true)
    try {
      setSaved(await api<Settings>('/settings', 'PUT', input))
      notify('Правила хранения сохранены')
    } catch (error) {
      setError(message(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="stack admin-page" onSubmit={(event) => void save(event)}>
      <Notice error={error} />
      <fieldset
        className="stack admin-fieldset"
        disabled={!editable || saving}
        key={JSON.stringify(saved)}
      >
        <section className="panel pad stack">
          <div>
            <h2>Сроки по категориям</h2>
            <p className="muted small admin-description">
              Архивация выполняется автоматически после периода без обращений. Срок хранения
              отсчитывается с создания версии. Удаление выполняет администратор.
            </p>
          </div>
          <div className="stack">
            {saved.policies.map((row) => (
              <fieldset key={row.id} className="fields admin-rule">
                <legend>{categories[row.id]}</legend>
                <label>
                  До архивации, дней
                  <input
                    type="number"
                    name={`${row.id}-archive`}
                    aria-label={`${categories[row.id]} — до архивации, дней`}
                    min="1"
                    max="36500"
                    required
                    defaultValue={row.archive_days}
                  />
                </label>
                <label>
                  Срок хранения, дней
                  <input
                    type="number"
                    name={`${row.id}-delete`}
                    aria-label={`${categories[row.id]} — срок хранения, дней`}
                    min="1"
                    max="36500"
                    required
                    defaultValue={row.delete_days}
                  />
                </label>
              </fieldset>
            ))}
          </div>
        </section>
        <section className="panel pad stack">
          <div>
            <h2>Параметры оценки</h2>
            <p className="muted small admin-description">
              Применяются при расчёте отчёта об экологии данных.
            </p>
          </div>
          <div className="admin-parameters">
            <label>
              Порог неактивности, дней
              <input
                type="number"
                name="dark_days"
                min="1"
                max="36500"
                required
                defaultValue={saved.dark_days}
              />
            </label>
            <label>
              Тариф, ₽/ГБ в месяц
              <input
                type="number"
                name="rub_per_gb"
                min="0"
                max="1000000000"
                step="any"
                required
                defaultValue={saved.rub_per_gb}
              />
            </label>
            <label>
              Расход энергии, кВт·ч/ГБ в месяц
              <input
                type="number"
                name="kwh_per_gb"
                min="0"
                max="1000000000"
                step="any"
                required
                defaultValue={saved.kwh_per_gb}
              />
            </label>
          </div>
        </section>
        {editable && (
          <div className="actions">
            <button type="submit" className="primary">
              <Save size={16} aria-hidden="true" />
              {saving ? 'Сохраняем…' : 'Сохранить правила'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

function BackupsPage() {
  const { data, error, loading, reload } = useData<Schemas['BackupListItem'][]>('/backups')
  const [selectedKind, setKind] = useState<BackupKind>('full')
  const [pending, setPending] = useState<'create' | 'restore'>()
  const [actionError, setActionError] = useState('')
  const [result, setResult] = useState<{ id: string; report: RestoreReport }>()
  const canIncrement = data?.some((backup) => !('error' in backup))
  const kind = canIncrement ? selectedKind : 'full'

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending('create')
    setActionError('')
    try {
      await api<Backup>('/backups', 'POST', { kind })
      reload()
      notify('Резервная копия создана')
    } catch (error) {
      setActionError(message(error))
    } finally {
      setPending(undefined)
    }
  }

  async function restore(id: string) {
    setPending('restore')
    setActionError('')
    setResult(undefined)
    try {
      const report = await api<RestoreReport>(`/backups/${encodeURIComponent(id)}/restore`, 'POST')
      setResult({ id, report })
    } catch (error) {
      setActionError(message(error))
      reload()
    } finally {
      setPending(undefined)
    }
  }

  return (
    <div className="stack admin-page">
      <form className="panel pad stack" onSubmit={(event) => void create(event)}>
        <div>
          <h2>Создание копии</h2>
          <p className="muted small admin-description">
            Полная копия сохраняет всё состояние. Инкрементальная сохраняет изменения после предыдущей
            копии.
          </p>
        </div>
        <div className="admin-form-row">
          <label>
            Тип резервной копии
            <select
              value={kind}
              disabled={!!pending || loading}
              onChange={(event) => setKind(event.currentTarget.value as BackupKind)}
            >
              <option value="full">Полная</option>
              <option value="incremental" disabled={!canIncrement}>
                Инкрементальная
              </option>
            </select>
          </label>
          <button type="submit" className="primary" disabled={!!pending || loading}>
            <DatabaseBackup size={16} aria-hidden="true" />
            {pending === 'create' ? 'Создаём копию…' : 'Создать копию'}
          </button>
        </div>
        {data && !canIncrement && (
          <p className="muted small">
            Для инкрементальной копии нужна целая цепочка. Начните с полной копии.
          </p>
        )}
      </form>
      <Notice error={error} retry={reload} />
      <Notice error={actionError} />
      {loading && !data && <Loading />}
      {pending === 'restore' && (
        <p className="panel pad" role="status">
          Восстанавливаем копию во временной среде…
        </p>
      )}
      {result && <RestoreResult id={result.id} report={result.report} />}
      {data && (
        <section className="panel" aria-label="Список резервных копий">
          <div className="pad">
            <h2>Список копий</h2>
            <p className="muted small admin-description">
              Контрольное восстановление проверяет базу данных, граф и исходные файлы в изолированной
              среде.
            </p>
          </div>
          {data.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Копия</th>
                    <th scope="col">Размер</th>
                    <th scope="col">Целостность</th>
                    <th scope="col">Восстановление</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((backup) => {
                    const damaged = 'error' in backup
                    const manifest = 'kind' in backup && backup.kind ? backup : undefined
                    return (
                      <tr key={backup.id}>
                        <th scope="row">
                          {manifest && (
                            <div>
                              {backupKinds[manifest.kind]}{' '}
                              <span className="muted small">{date(manifest.created_at)}</span>
                            </div>
                          )}
                          <span className="mono small">{backup.id}</span>
                          {!!manifest?.parent && (
                            <div className="muted small">Предыдущая копия {manifest.parent}</div>
                          )}
                        </th>
                        <td>{manifest ? bytes(manifest.bytes) : '—'}</td>
                        <td>
                          <span className={`tag ${damaged ? 'bad' : 'good'}`}>
                            {damaged ? 'Нарушена' : 'Подтверждена'}
                          </span>
                          {damaged && (
                            <div className="muted small admin-description">
                              {backup.error.startsWith('недоступна родительская копия')
                                ? 'Недоступна предыдущая копия'
                                : 'Проверка файла не пройдена'}
                            </div>
                          )}
                          {!damaged && manifest?.sha256 && (
                            <details className="admin-checksum small">
                              <summary>Контрольная сумма</summary>
                              <span className="mono">{manifest.sha256}</span>
                            </details>
                          )}
                        </td>
                        <td>
                          {!damaged && (
                            <button
                              className="compact"
                              type="button"
                              aria-label={`Проверить копию ${backup.id}`}
                              disabled={!!pending || loading}
                              onClick={() => void restore(backup.id)}
                            >
                              Проверить
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Резервных копий пока нет" />
          )}
        </section>
      )}
    </div>
  )
}

const reportRows: Record<string, string> = {
  users: 'Пользователи',
  settings: 'Параметры оценки',
  policies: 'Правила хранения',
  series: 'Серии версий',
  versions: 'Версии наборов',
  runs: 'Запуски анализа',
  outbox: 'События для отправки',
  alerts: 'Сигналы',
  snapshots: 'Снимки показателей',
  audit: 'Записи журнала',
}

function RestoreResult({ id, report }: { id: string; report: RestoreReport }) {
  return (
    <section className="panel pad stack" role="status">
      <div>
        <h2 className="row">
          <ShieldCheck size={19} aria-hidden="true" /> Восстановление проверено
        </h2>
        <p className="muted small admin-description">
          Копия <span className="mono">{id}</span> восстановлена в изолированной среде.
        </p>
      </div>
      <dl className="admin-restore-metrics">
        {[
          ['Версии', report.versions],
          ['Переводы', report.transfers],
          ['Сигналы', report.alerts],
          ['Узлы графа', report.nodes],
          ['Связи графа', report.edges],
        ].map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{num(Number(count))}</dd>
          </div>
        ))}
      </dl>
      {!!Object.keys(report.rows).length && (
        <details>
          <summary>Записи по таблицам</summary>
          <dl className="admin-restore-metrics">
            {Object.entries(report.rows).map(([table, count]) => (
              <div key={table}>
                <dt>{reportRows[table] ?? table}</dt>
                <dd>{num(count)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  )
}
