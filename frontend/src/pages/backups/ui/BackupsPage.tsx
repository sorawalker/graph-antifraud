import { useState, type FormEvent } from 'react'
import { DatabaseBackup } from 'lucide-react'
import {
  createBackup,
  useListBackups,
  verifyBackupRestore,
  type BackupKind,
  type RestoreReport,
} from '@/shared/api'
import { bytes, date } from '@/shared/lib'
import { Select, Empty, Loading, Notice, notify } from '@/shared/ui'
import { RestoreResult } from './RestoreResult'
import './backups.css'

const backupKinds: Record<BackupKind, string> = {
  full: 'Полная',
  incremental: 'Инкрементальная',
}

export function BackupsPage() {
  const { data, error, isPending, isFetching, refetch } = useListBackups()
  const [selectedKind, setKind] = useState<BackupKind>('full')
  const [pending, setPending] = useState<'create' | 'restore'>()
  const [actionError, setActionError] = useState<unknown>(null)
  const [result, setResult] = useState<{ id: string; report: RestoreReport }>()
  const canIncrement = data?.some((backup) => !('error' in backup))
  const kind = canIncrement ? selectedKind : 'full'

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending('create')
    setActionError(null)
    try {
      await createBackup({ kind })
      void refetch()
      notify('Резервная копия создана')
    } catch (error) {
      setActionError(error)
    } finally {
      setPending(undefined)
    }
  }

  async function restore(id: string) {
    setPending('restore')
    setActionError(null)
    setResult(undefined)
    try {
      const report = await verifyBackupRestore(id)
      setResult({ id, report })
    } catch (error) {
      setActionError(error)
      void refetch()
    } finally {
      setPending(undefined)
    }
  }

  return (
    <div className="stack wrap-anywhere">
      <form className="panel pad spread backups-create" onSubmit={(event) => void create(event)}>
        <div>
          <h2>Создание копии</h2>
          <p className="muted small section-description">
            Полная копия сохраняет все данные. Инкрементальная сохраняет изменения с момента предыдущей
            копии.
          </p>
        </div>
        <div className="backups-form-row">
          <label>
            Тип резервной копии
            <Select
              value={kind}
              disabled={!!pending || isFetching}
              onChange={(event) => setKind(event.currentTarget.value as BackupKind)}
            >
              <option value="full">Полная</option>
              <option value="incremental" disabled={!canIncrement}>
                Инкрементальная
              </option>
            </Select>
          </label>
          <button type="submit" className="primary" disabled={!!pending || isFetching}>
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
      <Notice error={error} retry={() => void refetch()} />
      <Notice error={actionError} />
      {isPending && <Loading>Загружаем список резервных копий…</Loading>}
      {pending === 'restore' && (
        <p className="panel pad" role="status">
          Восстанавливаем копию во временной среде…
        </p>
      )}
      {result && <RestoreResult id={result.id} report={result.report} />}
      {data && (
        <section className="panel" aria-label="Список резервных копий">
          <div className="pad">
            <h2>История копирования</h2>
            <p className="muted small section-description">
              Контрольное восстановление проверяет базу данных, граф и исходные файлы в изолированной
              среде.
            </p>
          </div>
          {data.length ? (
            <div className="table-scroll">
              <table className="records" role="table" aria-label="Резервные копии">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      Копия
                    </th>
                    <th scope="col" role="columnheader">
                      Размер
                    </th>
                    <th scope="col" role="columnheader">
                      Целостность
                    </th>
                    <th scope="col" role="columnheader">
                      Восстановление
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {data.map((backup) => {
                    const damaged = 'error' in backup
                    const manifest = 'kind' in backup && backup.kind ? backup : undefined
                    return (
                      <tr key={backup.id} role="row">
                        <th scope="row" role="rowheader" className="record-wide backups-identity">
                          {manifest && (
                            <div>
                              {backupKinds[manifest.kind]}{' '}
                              <span className="muted small">{date(manifest.created_at)}</span>
                            </div>
                          )}
                          <span className="mono small muted">{backup.id}</span>
                          {!!manifest?.parent && (
                            <div className="muted small">
                              Предыдущая копия <code>{manifest.parent}</code>
                            </div>
                          )}
                        </th>
                        <td role="cell" data-label="Размер">
                          {manifest ? bytes(manifest.bytes) : 'Нет данных'}
                        </td>
                        <td role="cell" data-label="Целостность">
                          <span className={`tag ${damaged ? 'bad' : 'good'}`}>
                            {damaged ? 'Нарушена' : 'Подтверждена'}
                          </span>
                          {damaged && (
                            <div className="muted small section-description">
                              {backup.error.startsWith('недоступна родительская копия')
                                ? 'Недоступна предыдущая копия'
                                : 'Проверка файла не пройдена'}
                            </div>
                          )}
                          {!damaged && manifest?.sha256 && (
                            <details className="backups-checksum small">
                              <summary>Контрольная сумма</summary>
                              <span className="mono">{manifest.sha256}</span>
                            </details>
                          )}
                        </td>
                        <td role="cell" className="record-wide" data-label="Восстановление">
                          {damaged ? (
                            <span className="muted small">Недоступно</span>
                          ) : (
                            <button
                              className="compact"
                              type="button"
                              aria-label={`Проверить копию ${backup.id}`}
                              disabled={!!pending || isFetching}
                              onClick={() => void restore(backup.id)}
                            >
                              Проверить копию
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
