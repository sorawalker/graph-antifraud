import { useEffect, useMemo, useState } from 'react'
import { Archive, ArchiveRestore, ArrowLeft, Download, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { download, message, useData, type Schemas } from './api'
import { amount, bytes, categories, date, kinds, num, operationTime, pct } from './format'
import { Empty, Loading, Notice, notify } from './ui'
import { transferRows } from './catalogData'
import { LifecycleDialog, MetadataDialog, TransferDialog } from './catalogForms'
import { CatalogPager, VersionRef } from './catalogParts'

type Version = Schemas['Version']
type VersionData = Schemas['VersionData']
type Transfer = Schemas['Transfer']
type Dialog =
  | { kind: 'metadata' | 'archive' | 'delete' }
  | { kind: 'transfer'; transfer: Transfer | null; remove: boolean }

function Facts({ version }: { version: Version }) {
  const values = [
    ['Категория', categories[version.category]],
    ['Подразделение', version.department],
    ['Владелец', version.owner],
    ['Вид версии', kinds[version.kind]],
    ['Исходный размер', num(version.bytes) + ' байт'],
    ['Размер после Gzip', num(version.compressed_bytes) + ' байт'],
    ['Создано', date(version.created_at)],
    ['Изменено', date(version.modified_at)],
    ['Последнее обращение', date(version.accessed_at)],
    ['Архивировано', date(version.archived_at)],
    ['Архивирование без обращений', num(version.archive_days) + ' дн.'],
    ['Порог рассмотрения удаления', num(version.delete_days) + ' дн.'],
    ['Время импорта', num(version.import_us / 1000, 2) + ' мс'],
    ['Идентификатор версии', version.id],
    ['Идентификатор серии', version.series],
  ]
  return (
    <dl className="catalog-facts">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      <div className="full">
        <dt>Контрольная сумма SHA-256</dt>
        <dd className="mono">{version.sha256}</dd>
      </div>
      {version.duplicate_of && (
        <div className="full">
          <dt>Полный дубликат версии</dt>
          <dd>
            <VersionRef id={version.duplicate_of}>{version.duplicate_of}</VersionRef>
          </dd>
        </div>
      )}
    </dl>
  )
}

function Quality({ quality, issues }: { quality: Schemas['Quality']; issues: Schemas['Issue'][] }) {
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
            <div className="table-scroll" tabIndex={0} aria-label="Замечания к строкам">
              <table>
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
              <Plus size={16} />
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
                <select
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
                </select>
              </label>
            </div>
            <p className="small muted">
              Корректных переводов {num(rows.length)} из {num(transfers.length)}
            </p>
          </>
        )}
        {!rows.length && (
          <Empty title={transfers.length ? 'Нет совпадений' : 'Нет корректных переводов'} />
        )}
      </div>
      {rows.length > 0 && (
        <>
          <div className="table-scroll" tabIndex={0} aria-label="Таблица переводов">
            <table className="catalog-transfers">
              <thead>
                <tr>
                  <th scope="col">Идентификатор</th>
                  <th scope="col">Отправитель</th>
                  <th scope="col">Получатель</th>
                  <th scope="col">Сумма</th>
                  <th scope="col">Время операции</th>
                  <th scope="col">Устройство и IP</th>
                  {mayEdit && <th scope="col">Действия</th>}
                </tr>
              </thead>
              <tbody>
                {rows.slice(currentPage * size, (currentPage + 1) * size).map((transfer) => (
                  <tr key={transfer.id}>
                    <td className="mono">{transfer.id}</td>
                    <td>
                      {transfer.from}
                      <small className="muted">{transfer.from_client}</small>
                    </td>
                    <td>
                      {transfer.to}
                      <small className="muted">{transfer.to_client}</small>
                    </td>
                    <td>{amount(transfer.amount_minor, transfer.currency)}</td>
                    <td>{operationTime(transfer.occurred_at)}</td>
                    <td>
                      {transfer.device || '—'}
                      <small className="muted">{transfer.ip || '—'}</small>
                    </td>
                    {mayEdit && (
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            className="compact icon-only"
                            aria-label={'Изменить перевод ' + transfer.id}
                            title="Изменить перевод"
                            onClick={() => onEdit(transfer, false)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="compact icon-only"
                            aria-label={'Удалить перевод ' + transfer.id}
                            title="Удалить перевод"
                            onClick={() => onEdit(transfer, true)}
                          >
                            <Trash2 size={15} />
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
              <CatalogPager page={currentPage} count={rows.length} size={size} onPage={setPage} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function CatalogDetail({ id, user }: { id: string; user: Schemas['User'] }) {
  const path = '/versions/' + encodeURIComponent(id)
  const {
    data: versions,
    error: versionsError,
    loading: versionsLoading,
    reload: reloadVersions,
  } = useData<Version[]>('/versions')
  const result = useData<VersionData>(path)
  const [dialog, open] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [savingFile, setSavingFile] = useState(false)
  const version = versions?.find((v) => v.id === id)
  const currentData = result.data
  useEffect(() => {
    if (currentData) reloadVersions()
  }, [currentData, reloadVersions])

  async function saveFile() {
    if (!version) return
    setSavingFile(true)
    setError('')
    try {
      const extension = '.' + version.format
      const filename = version.name.toLowerCase().endsWith(extension)
        ? version.name
        : version.name + extension
      await download(path + '/source', filename)
      reloadVersions()
      notify('Исходный файл загружен')
    } catch (e) {
      setError(message(e))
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
      <div>
        <a className="button ghost compact" href="#/catalog">
          <ArrowLeft size={16} /> К каталогу
        </a>
      </div>
      <Notice error={versionsError} retry={reloadVersions} />
      {!version && versionsLoading && <Loading />}
      <Notice error={result.error} retry={result.reload} />
      <Notice error={error} />
      {version && (
        <>
          <section className="panel pad stack catalog-panel">
            <div className="spread">
              <div className="stack catalog-title">
                <div className="row">
                  <span className="tag blue">Версия {num(version.revision)}</span>
                  <span className="tag">{version.format.toUpperCase()}</span>
                  <span className={archived ? 'tag warn' : 'tag good'}>
                    {archived ? 'В архиве' : 'В работе'}
                  </span>
                </div>
                <h2>{version.name}</h2>
              </div>
              {editor && Boolean(quality?.valid) && (
                <a className="button primary" href={'#/runs/new?version=' + encodeURIComponent(id)}>
                  <Play size={16} /> Запустить анализ
                </a>
              )}
            </div>
            <Facts version={version} />
            {mayEdit && (
              <div className="row">
                <button type="button" disabled={savingFile} onClick={saveFile}>
                  <Download size={16} />
                  {savingFile ? 'Загрузка…' : 'Скачать исходник'}
                </button>
                {editor && (
                  <button type="button" onClick={() => open({ kind: 'metadata' })}>
                    <Pencil size={16} />
                    Изменить метаданные
                  </button>
                )}
                {user.role === 'admin' && (
                  <>
                    <button type="button" onClick={() => open({ kind: 'archive' })}>
                      {archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                      {archived ? 'Вернуть из архива' : 'Архивировать'}
                    </button>
                    {archived && (
                      <button type="button" className="danger" onClick={() => open({ kind: 'delete' })}>
                        <Trash2 size={16} />
                        Удалить
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
          {quality && <Quality quality={quality} issues={currentData?.issues ?? version.issues ?? []} />}
          {!currentData && result.loading && <Loading />}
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
                      {item.id === id && <span className="tag blue">Открыта</span>}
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
          {dialog?.kind === 'metadata' && editor && (
            <MetadataDialog version={version} onClose={close} refresh={reloadVersions} />
          )}
          {(dialog?.kind === 'archive' || dialog?.kind === 'delete') && user.role === 'admin' && (
            <LifecycleDialog
              version={version}
              remove={dialog.kind === 'delete'}
              onClose={close}
              refresh={reloadVersions}
            />
          )}
          {dialog?.kind === 'transfer' && editor && currentData && (
            <TransferDialog
              version={version}
              transfer={dialog.transfer}
              remove={dialog.remove}
              onClose={close}
              dirty={currentData.quality.total !== currentData.quality.valid}
            />
          )}
        </>
      )}
      {!version && !versionsLoading && !versionsError && !result.error && !result.loading && (
        <Empty title="Версия не найдена" />
      )}
    </div>
  )
}
