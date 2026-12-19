import { useMemo, useState } from 'react'
import { ArrowDownToLine, Filter, FolderOpen, Search } from 'lucide-react'
import { useData, type Schemas } from './api'
import { bytes, categories, date, kinds, num } from './format'
import { Empty, Loading, Notice } from './ui'
import { catalogRows, defaultFilters } from './catalogData'
import { ImportDialog } from './catalogForms'
import { CatalogDetail } from './catalogDetail'
import { CatalogPager, VersionRef } from './catalogParts'
import './catalog.css'

type Version = Schemas['Version']

function Inventory({ versions, mayEdit }: { versions: Version[]; mayEdit: boolean }) {
  const [filters, setFilters] = useState(defaultFilters)
  const [page, setPage] = useState(0)
  const filtered = useMemo(() => catalogRows(versions, filters), [versions, filters])
  const size = 25
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1))

  function change(key: keyof typeof defaultFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(0)
  }

  return (
    <section className="panel catalog-panel">
      <div className="pad stack">
        <div className="spread">
          <div className="row">
            <FolderOpen size={19} aria-hidden="true" />
            <h2>Инвентаризация</h2>
          </div>
          {mayEdit && (
            <a className="button primary" href="#/catalog/import">
              <ArrowDownToLine size={17} /> Импортировать
            </a>
          )}
        </div>
        <div className="catalog-filters">
          <label>
            Поиск
            <span className="catalog-search">
              <Search size={16} aria-hidden="true" />
              <input
                value={filters.query}
                onChange={(e) => change('query', e.target.value)}
                placeholder="Название, владелец, SHA-256"
              />
            </span>
          </label>
          <label>
            Формат
            <select value={filters.format} onChange={(e) => change('format', e.target.value)}>
              <option value="">Все форматы</option>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
          </label>
          <label>
            Статус
            <select value={filters.status} onChange={(e) => change('status', e.target.value)}>
              <option value="">Все статусы</option>
              <option value="active">В работе</option>
              <option value="archive">В архиве</option>
            </select>
          </label>
          <label>
            Сортировка
            <select value={filters.sort} onChange={(e) => change('sort', e.target.value)}>
              <option value="newest">Сначала новые</option>
              <option value="name">По названию</option>
              <option value="largest">По убыванию размера</option>
              <option value="smallest">По возрастанию размера</option>
              <option value="accessed">Недавно открытые</option>
              <option value="inactive">Давно не открывались</option>
              <option value="modified">Недавно изменённые</option>
            </select>
          </label>
        </div>
        <details className="catalog-filter-details">
          <summary>
            <Filter size={15} aria-hidden="true" /> Дополнительные фильтры
          </summary>
          <div className="catalog-filters">
            <label>
              Категория
              <select value={filters.category} onChange={(e) => change('category', e.target.value)}>
                <option value="">Все категории</option>
                {Object.entries(categories).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Вид версии
              <select value={filters.kind} onChange={(e) => change('kind', e.target.value)}>
                <option value="">Все виды</option>
                {Object.entries(kinds).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Копии и версии
              <select value={filters.copies} onChange={(e) => change('copies', e.target.value)}>
                <option value="">Все версии</option>
                <option value="duplicates">Полные дубликаты</option>
                <option value="revisions">После первой версии</option>
              </select>
            </label>
            <label>
              Размер от, байт
              <input
                type="number"
                min={0}
                step={1}
                value={filters.min}
                onChange={(e) => change('min', e.target.value)}
              />
            </label>
            <label>
              Размер до, байт
              <input
                type="number"
                min={0}
                step={1}
                value={filters.max}
                onChange={(e) => change('max', e.target.value)}
              />
            </label>
            <label>
              Обращение с
              <input
                type="date"
                value={filters.accessedAfter}
                onChange={(e) => change('accessedAfter', e.target.value)}
              />
            </label>
            <label>
              Обращение по
              <input
                type="date"
                value={filters.accessedBefore}
                onChange={(e) => change('accessedBefore', e.target.value)}
              />
            </label>
            <label>
              Неактивность от, дней
              <input
                type="number"
                min={1}
                step={1}
                value={filters.inactive}
                onChange={(e) => change('inactive', e.target.value)}
              />
            </label>
          </div>
        </details>
        <div className="spread">
          <span className="muted small">
            Версий {num(filtered.length)} из {num(versions.length)} ·{' '}
            {bytes(filtered.reduce((sum, v) => sum + v.bytes, 0))}
          </span>
          {Object.keys(defaultFilters).some(
            (key) =>
              filters[key as keyof typeof defaultFilters] !==
              defaultFilters[key as keyof typeof defaultFilters],
          ) && (
            <button
              type="button"
              className="compact ghost"
              onClick={() => {
                setFilters(defaultFilters)
                setPage(0)
              }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      </div>
      {filtered.length ? (
        <>
          <div className="table-scroll" tabIndex={0} aria-label="Таблица инвентаризации">
            <table className="catalog-inventory">
              <thead>
                <tr>
                  <th scope="col">Набор и версия</th>
                  <th scope="col">Формат и размер</th>
                  <th scope="col">Категория</th>
                  <th scope="col">Последнее обращение</th>
                  <th scope="col">Состояние</th>
                  <th scope="col">Подразделение и владелец</th>
                  <th scope="col">Создано</th>
                  <th scope="col">Изменено</th>
                  <th scope="col">SHA-256</th>
                  <th scope="col">Проверка строк</th>
                  <th scope="col">Политика хранения</th>
                  <th scope="col">Импорт, мс</th>
                  <th scope="col">Идентификаторы</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(currentPage * size, (currentPage + 1) * size).map((v) => (
                  <tr key={v.id}>
                    <td>
                      <VersionRef id={v.id}>
                        <strong>{v.name}</strong>
                      </VersionRef>
                      <small className="muted">
                        Версия {num(v.revision)} · {kinds[v.kind]}
                      </small>
                    </td>
                    <td>
                      <span className="tag">{v.format.toUpperCase()}</span>
                      <small>{num(v.bytes)} байт</small>
                      <small className="muted">Gzip {num(v.compressed_bytes)} байт</small>
                    </td>
                    <td>{categories[v.category]}</td>
                    <td>{date(v.accessed_at)}</td>
                    <td>
                      <span className={v.archived_at ? 'tag warn' : 'tag good'}>
                        {v.archived_at ? 'В архиве' : 'В работе'}
                      </span>
                      {v.archived_at && <small>{date(v.archived_at)}</small>}
                      {v.duplicate_of && (
                        <small>
                          <VersionRef id={v.duplicate_of}>Полный дубликат</VersionRef>
                        </small>
                      )}
                    </td>
                    <td>
                      {v.department}
                      <small className="muted">{v.owner}</small>
                    </td>
                    <td>{date(v.created_at)}</td>
                    <td>{date(v.modified_at)}</td>
                    <td className="mono catalog-checksum">{v.sha256}</td>
                    <td>
                      {num(v.quality.valid)} из {num(v.quality.total)} корректны
                    </td>
                    <td>
                      {num(v.archive_days)} дн. до архива
                      <small>{num(v.delete_days)} дн. до рассмотрения удаления</small>
                    </td>
                    <td>{num(v.import_us / 1000, 2)}</td>
                    <td className="mono catalog-checksum">
                      {v.id}
                      <small className="muted">{v.series}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > size && (
            <div className="pad">
              <CatalogPager page={currentPage} count={filtered.length} size={size} onPage={setPage} />
            </div>
          )}
        </>
      ) : (
        <div className="pad">
          <Empty title={versions.length ? 'Нет совпадений' : 'В каталоге пока нет наборов'}>
            <p>
              {versions.length
                ? 'Измените параметры поиска или сбросьте фильтры.'
                : mayEdit
                  ? 'Импортируйте файл или загрузите демонстрационные переводы.'
                  : 'Загруженные наборы появятся в этой таблице.'}
            </p>
          </Empty>
        </div>
      )}
    </section>
  )
}

function CatalogList({ user, importing }: { user: Schemas['User']; importing: boolean }) {
  const versions = useData<Version[]>('/versions')
  const mayEdit = user.role !== 'auditor'
  return (
    <div className="stack">
      <Notice error={versions.error} retry={versions.reload} />
      {versions.loading && !versions.data ? (
        <Loading />
      ) : (
        <Inventory versions={versions.data ?? []} mayEdit={mayEdit} />
      )}
      {importing &&
        (mayEdit ? (
          <ImportDialog
            versions={versions.data ?? []}
            onClose={() => {
              location.hash = '/catalog'
            }}
          />
        ) : (
          <Notice error="Импорт доступен администратору и аналитику." />
        ))}
    </div>
  )
}

export default function Catalog({ user, id }: { user: Schemas['User']; id?: string }) {
  if (id && id !== 'import') return <CatalogDetail key={id} id={id} user={user} />
  return <CatalogList user={user} importing={id === 'import'} />
}
