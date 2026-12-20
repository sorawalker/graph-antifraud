import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, Download, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  download,
  downloadSource,
  useGetVersionData,
  useListVersions,
  type Issue,
  type Quality,
  type Transfer,
  type User,
  type Version,
} from '@/shared/api'
import { amount, bytes, date, num, operationTime, pct } from '@/shared/lib'
import { Pager, Select, Empty, Loading, Notice, notify } from '@/shared/ui'
import { categories, kinds } from '@/entities/dataset'
import { LifecycleDialog, MetadataDialog, TransferDialog } from '@/features/manage-dataset'
import { StartAnalysisLink } from '@/features/start-analysis'
import { transferRows } from '../model/catalogRows'
import { openVersion, VersionIdentifiers, VersionRef } from './CatalogParts'

type Dialog =
  | { kind: 'metadata' | 'archive' | 'delete' }
  | { kind: 'transfer'; transfer: Transfer | null; remove: boolean }

function Facts({ version }: { version: Version }) {
  const groups = [
    {
      title: 'Набор',
      values: [
        ['Категория', categories[version.category]],
        ['Подразделение', version.department],
        ['Владелец', version.owner],
        ['Вид версии', kinds[version.kind]],
      ],
    },
    {
      title: 'Файл',
      values: [
        ['Исходный размер', num(version.bytes) + ' байт'],
        ['Размер после Gzip', num(version.compressed_bytes) + ' байт'],
        ['Время импорта', num(version.import_us / 1000, 2) + ' мс'],
      ],
    },
    {
      title: 'Даты',
      values: [
        ['Создано', date(version.created_at)],
        ['Изменено', date(version.modified_at)],
        ['Последнее обращение', date(version.accessed_at)],
        ['Архивировано', date(version.archived_at)],
      ],
    },
    {
      title: 'Политика хранения',
      values: [
        ['Архивирование без обращений', num(version.archive_days) + ' дн.'],
        ['Порог рассмотрения удаления', num(version.delete_days) + ' дн.'],
      ],
    },
  ]
  return (
    <div className="pad stack catalog-metadata">
      <div className="catalog-fact-groups">
        {groups.map(({ title, values }) => (
          <section className="catalog-fact-group" key={title}>
            <h3>{title}</h3>
            <dl className="catalog-facts">
              {values.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <details className="catalog-code-details">
        <summary>Идентификаторы</summary>
        <VersionIdentifiers version={version} />
      </details>
      {version.duplicate_of && (
        <p className="small">
          <VersionRef id={version.duplicate_of}>Открыть исходную версию дубликата</VersionRef>
        </p>
      )}
    </div>
  )
}

function Quality({ quality, issues }: { quality: Quality; issues: Issue[] }) {
  const metrics = [
    ['Всего строк', quality.total],
    ['Прошли проверку', quality.valid],
    ['Пропуски', quality.missing],
    ['Ошибки', quality.invalid],
    ['Противоречия', quality.conflict],
    ['Повторные операции', quality.duplicates],
  ] as const
  const dirty = quality.total !== quality.valid
  return (
    <section className="panel catalog-panel">
      <div className="pad stack">
        <div className="spread">
          <h2>Качество данных</h2>
          <span className={dirty ? 'tag warn' : quality.valid ? 'tag good' : 'tag'}>
            {dirty ? 'Есть замечания' : quality.valid ? 'Проверка пройдена' : 'Нет операций'}
          </span>
        </div>
        <dl className="catalog-quality">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{num(value)}</dd>
            </div>
          ))}
        </dl>
        {quality.total > 0 && (
          <p className="small muted">Доля корректных строк {pct(quality.valid / quality.total)}</p>
        )}
        {dirty && issues.length > 0 && (
          <details className="catalog-filter-details">
            <summary>
              Замечания к строкам ({num(issues.length)} из {num(quality.total - quality.valid)})
            </summary>
            <div className="table-scroll">
              <table className="catalog-issues" aria-label="Замечания к строкам">
                <thead>
                  <tr>
                    <th scope="col">Строка или элемент</th>
                    <th scope="col">Причина</th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((issue, index) => (
                    <tr key={index}>
                      <td>{num(issue.row)}</td>
                      <td>{issue.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </section>
  )
}

function Transfers({
  transfers,
  mayEdit,
  onEdit,
}: {
  transfers: Transfer[]
  mayEdit: boolean
  onEdit: (transfer: Transfer | null, remove: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('newest')
  const [page, setPage] = useState(0)
  const rows = useMemo(() => transferRows(transfers, query, order), [transfers, query, order])
  const size = 25
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1))
  return (
    <section className="panel catalog-panel">
      <div className="pad stack">
        <div className="spread">
          <h2>Переводы</h2>
          {mayEdit && (
            <button type="button" onClick={() => onEdit(null, false)}>
              <Plus size={16} aria-hidden="true" />
              Добавить перевод
            </button>
          )}
        </div>
        {transfers.length > 0 && (
          <>
            <div className="fields">
              <label>
                Поиск по переводам
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPage(0)
                  }}
                  placeholder="Идентификатор, счёт, клиент, устройство"
                />
              </label>
              <label>
                Сортировка переводов
                <Select
                  value={order}
                  onChange={(event) => {
                    setOrder(event.target.value)
                    setPage(0)
                  }}
                >
                  <option value="newest">Сначала новые</option>
                  <option value="oldest">Сначала старые</option>
                  <option value="id">По идентификатору</option>
                  <option value="largest">По убыванию суммы в мин. единицах</option>
                  <option value="smallest">По возрастанию суммы в мин. единицах</option>
                </Select>
              </label>
            </div>
            <p className="small muted" role="status">
              Корректных переводов {num(rows.length)} из {num(transfers.length)}
            </p>
          </>
        )}
        {!rows.length && (
          <Empty title={transfers.length ? 'Нет совпадений' : 'Нет корректных переводов'}>
            {query && (
              <button
                type="button"
                className="compact ghost"
                onClick={() => {
                  setQuery('')
                  setPage(0)
                }}
              >
                Очистить поиск
              </button>
            )}
          </Empty>
        )}
      </div>
      {rows.length > 0 && (
        <>
          <div className="table-scroll">
            <table className="records catalog-transfers" role="table" aria-label="Таблица переводов">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Идентификатор
                  </th>
                  <th scope="col" role="columnheader">
                    Отправитель
                  </th>
                  <th scope="col" role="columnheader">
                    Получатель
                  </th>
                  <th className="catalog-amount" scope="col" role="columnheader">
                    Сумма
                  </th>
                  <th scope="col" role="columnheader">
                    Время операции
                  </th>
                  <th scope="col" role="columnheader">
                    Устройство и IP
                  </th>
                  {mayEdit && (
                    <th className="catalog-transfer-actions" scope="col" role="columnheader">
                      Действия
                    </th>
                  )}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.slice(currentPage * size, (currentPage + 1) * size).map((transfer) => (
                  <tr key={transfer.id} role="row">
                    <td className="record-wide" role="cell" data-label="Идентификатор">
                      <strong className="mono">{transfer.id}</strong>
                    </td>
                    <td role="cell" data-label="Отправитель">
                      {transfer.from}
                      <small className="muted">{transfer.from_client}</small>
                    </td>
                    <td role="cell" data-label="Получатель">
                      {transfer.to}
                      <small className="muted">{transfer.to_client}</small>
                    </td>
                    <td className="catalog-amount" role="cell" data-label="Сумма">
                      {amount(transfer.amount_minor, transfer.currency)}
                    </td>
                    <td role="cell" data-label="Время операции">
                      {operationTime(transfer.occurred_at)}
                    </td>
                    <td role="cell" data-label="Устройство и IP">
                      {transfer.device || 'Устройство не указано'}
                      <small className="muted">{transfer.ip || 'IP не указан'}</small>
                    </td>
                    {mayEdit && (
                      <td role="cell" data-label="Действия">
                        <div className="row">
                          <button
                            type="button"
                            className="compact icon-only"
                            aria-label={'Изменить перевод ' + transfer.id}
                            title="Изменить перевод"
                            onClick={() => onEdit(transfer, false)}
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="compact icon-only"
                            aria-label={'Удалить перевод ' + transfer.id}
                            title="Удалить перевод"
                            onClick={() => onEdit(transfer, true)}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > size && (
            <div className="pad">
              <Pager page={currentPage} count={rows.length} size={size} onPage={setPage} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function CatalogDetail({ id, user }: { id: string; user: User }) {
  const result = useGetVersionData(id)
  // Reading transfers updates the last access date before the response is sent.
  const {
    data: versions,
    error: versionsError,
    isFetching: versionsFetching,
    refetch: refetchVersions,
  } = useListVersions({ query: { enabled: result.isFetched && !result.isFetching, staleTime: 0 } })
  const [dialog, open] = useState<Dialog | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [savingFile, setSavingFile] = useState(false)
  const version = versions?.find((v) => v.id === id)
  const currentData = result.data
  const isFetching = result.isFetching || versionsFetching

  async function saveFile() {
    if (!version) return
    setSavingFile(true)
    setError(null)
    try {
      const extension = '.' + version.format
      const filename = version.name.toLowerCase().endsWith(extension)
        ? version.name
        : version.name + extension
      download(await downloadSource(id), filename)
      void refetchVersions()
      notify('Исходный файл загружен')
    } catch (e) {
      setError(e)
    } finally {
      setSavingFile(false)
    }
  }

  const archived = Boolean(version?.archived_at)
  const mayEdit = user.role !== 'auditor'
  const editor = mayEdit && !archived
  const quality = currentData?.quality ?? version?.quality
  const series =
    versions?.filter((v) => v.series === version?.series).sort((a, b) => b.revision - a.revision) ?? []
  const close = () => open(null)
  return (
    <div className="stack">
      <Notice error={versionsError} retry={refetchVersions} />
      {!version && isFetching && <Loading variant="detail">Загружаем карточку набора…</Loading>}
      <Notice error={result.error} retry={result.refetch} />
      <Notice error={error} />
      {version && (
        <>
          <div
            className={
              quality ? 'catalog-detail-summary catalog-detail-with-quality' : 'catalog-detail-summary'
            }
          >
            <section className="panel catalog-panel catalog-detail-card">
              <div className="pad spread catalog-detail-header">
                <div className="stack catalog-title">
                  <h2>{version.name}</h2>
                  <div className="row">
                    <span className="tag info">Версия {num(version.revision)}</span>
                    <span className="tag">{version.format.toUpperCase()}</span>
                    <span className={archived ? 'tag warn' : 'tag good'}>
                      {archived ? 'В архиве' : 'В работе'}
                    </span>
                  </div>
                </div>
                {editor && Boolean(quality?.valid) && <StartAnalysisLink version={id} />}
              </div>
              {mayEdit && (
                <div className="pad row catalog-version-actions">
                  <button type="button" disabled={savingFile} onClick={saveFile}>
                    <Download size={16} aria-hidden="true" />
                    {savingFile ? 'Загрузка…' : 'Скачать исходник'}
                  </button>
                  {editor && (
                    <button type="button" onClick={() => open({ kind: 'metadata' })}>
                      <Pencil size={16} aria-hidden="true" />
                      Изменить метаданные
                    </button>
                  )}
                  {user.role === 'admin' && (
                    <>
                      <button type="button" onClick={() => open({ kind: 'archive' })}>
                        {archived ? (
                          <ArchiveRestore size={16} aria-hidden="true" />
                        ) : (
                          <Archive size={16} aria-hidden="true" />
                        )}
                        {archived ? 'Вернуть из архива' : 'Архивировать'}
                      </button>
                      {archived && (
                        <button
                          type="button"
                          className="danger"
                          onClick={() => open({ kind: 'delete' })}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                          Удалить
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
              <Facts version={version} />
            </section>
            {quality && (
              <Quality quality={quality} issues={currentData?.issues ?? version.issues ?? []} />
            )}
          </div>
          {!currentData && result.isFetching && <Loading>Загружаем переводы…</Loading>}
          {currentData && (
            <Transfers
              transfers={currentData.transfers}
              mayEdit={editor}
              onEdit={(transfer, remove) => open({ kind: 'transfer', transfer, remove })}
            />
          )}
          {series.length > 1 && (
            <section className="panel pad stack catalog-panel">
              <h2>История версий</h2>
              <ul className="stack catalog-version-list">
                {series.map((item) => (
                  <li className="spread" key={item.id}>
                    <div className="row">
                      {item.id === id ? (
                        <strong>Версия {num(item.revision)}</strong>
                      ) : (
                        <VersionRef id={item.id}>Версия {num(item.revision)}</VersionRef>
                      )}
                      <span>{item.name}</span>
                      <span className="tag">{kinds[item.kind]}</span>
                      {item.id === id && <span className="tag info">Открыта</span>}
                      {item.archived_at && <span className="tag warn">В архиве</span>}
                      {item.duplicate_of && <span className="tag">Полный дубликат</span>}
                    </div>
                    <span className="muted small">
                      {date(item.created_at)} · {bytes(item.bytes)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {dialog?.kind === 'metadata' && editor && <MetadataDialog version={version} onClose={close} />}
          {(dialog?.kind === 'archive' || dialog?.kind === 'delete') && user.role === 'admin' && (
            <LifecycleDialog
              version={version}
              remove={dialog.kind === 'delete'}
              onClose={close}
              onRemoved={() => {
                location.hash = '/catalog'
              }}
            />
          )}
          {dialog?.kind === 'transfer' && editor && currentData && (
            <TransferDialog
              version={version}
              transfer={dialog.transfer}
              remove={dialog.remove}
              onClose={close}
              onSaved={openVersion}
              dirty={currentData.quality.total !== currentData.quality.valid}
            />
          )}
        </>
      )}
      {!version && !isFetching && !versionsError && !result.error && <Empty title="Версия не найдена" />}
    </div>
  )
}
