import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useListVersions, type User, type Version } from '@/shared/api'
import { bytes, date, num } from '@/shared/lib'
import { Select, Empty, Loading, Notice } from '@/shared/ui'
import { categories, kinds } from '@/entities/dataset'
import { ImportDatasetLink, ImportDialog } from '@/features/manage-dataset'
import { catalogRows, defaultFilters } from '../model/catalogRows'
import { CatalogDetail } from './CatalogDetail'
import { CatalogPager, openVersion, VersionRef } from './CatalogParts'
import './catalog.css'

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
          <h2>Инвентаризация</h2>
          {mayEdit && <ImportDatasetLink />}
        </div>
        <div className="catalog-filters catalog-primary-filters">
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
            <Select value={filters.format} onChange={(e) => change('format', e.target.value)}>
              <option value="">Все форматы</option>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </Select>
          </label>
          <label>
            Статус
            <Select value={filters.status} onChange={(e) => change('status', e.target.value)}>
              <option value="">Все статусы</option>
              <option value="active">В работе</option>
              <option value="archive">В архиве</option>
            </Select>
          </label>
          <label>
            Сортировка
            <Select value={filters.sort} onChange={(e) => change('sort', e.target.value)}>
              <option value="newest">Сначала новые</option>
              <option value="name">По названию</option>
              <option value="largest">По убыванию размера</option>
              <option value="smallest">По возрастанию размера</option>
              <option value="accessed">Недавно открытые</option>
              <option value="inactive">Давно не открывались</option>
              <option value="modified">Недавно изменённые</option>
            </Select>
          </label>
        </div>
        <details className="catalog-filter-details">
          <summary>Дополнительные фильтры</summary>
          <div className="catalog-filters">
            <label>
              Категория
              <Select value={filters.category} onChange={(e) => change('category', e.target.value)}>
                <option value="">Все категории</option>
                {Object.entries(categories).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Вид версии
              <Select value={filters.kind} onChange={(e) => change('kind', e.target.value)}>
                <option value="">Все виды</option>
                {Object.entries(kinds).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Копии и версии
              <Select value={filters.copies} onChange={(e) => change('copies', e.target.value)}>
                <option value="">Все версии</option>
                <option value="duplicates">Полные дубликаты</option>
                <option value="revisions">После первой версии</option>
              </Select>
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
          <span className="muted small" role="status">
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
          <div className="table-scroll">
            <table
              className="records catalog-inventory"
              role="table"
              aria-label="Таблица инвентаризации"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Набор и версия
                  </th>
                  <th scope="col" role="columnheader">
                    Файл и проверка
                  </th>
                  <th scope="col" role="columnheader">
                    Категория и владелец
                  </th>
                  <th scope="col" role="columnheader">
                    Даты
                  </th>
                  <th scope="col" role="columnheader">
                    Политика хранения
                  </th>
                  <th scope="col" role="columnheader">
                    Идентификаторы
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {filtered.slice(currentPage * size, (currentPage + 1) * size).map((v) => (
                  <tr key={v.id} role="row">
                    <td className="record-wide" role="cell">
                      <VersionRef id={v.id}>
                        <strong>{v.name}</strong>
                      </VersionRef>
                      <small className="muted">
                        Версия {num(v.revision)} · {kinds[v.kind]}
                      </small>
                      <span className={v.archived_at ? 'tag warn' : 'tag good'}>
                        {v.archived_at ? 'В архиве' : 'В работе'}
                      </span>
                      {v.archived_at && <small>Архивировано {date(v.archived_at)}</small>}
                      {v.duplicate_of && (
                        <small>
                          <VersionRef id={v.duplicate_of}>Полный дубликат</VersionRef>
                        </small>
                      )}
                    </td>
                    <td role="cell" data-label="Файл и проверка">
                      <span className="tag">{v.format.toUpperCase()}</span>
                      <small>{num(v.bytes)} байт</small>
                      <small className="muted">Gzip {num(v.compressed_bytes)} байт</small>
                      <small>
                        {num(v.quality.valid)} из {num(v.quality.total)} строк корректны
                      </small>
                      <small className="muted">Импорт за {num(v.import_us / 1000, 2)} мс</small>
                    </td>
                    <td role="cell" data-label="Категория и владелец">
                      {categories[v.category]}
                      <small>{v.department}</small>
                      <small className="muted">Владелец {v.owner}</small>
                    </td>
                    <td role="cell" data-label="Даты">
                      <dl className="catalog-cell-facts">
                        <div>
                          <dt>Последнее обращение</dt>
                          <dd>{date(v.accessed_at)}</dd>
                        </div>
                        <div>
                          <dt>Создано</dt>
                          <dd>{date(v.created_at)}</dd>
                        </div>
                        <div>
                          <dt>Изменено</dt>
                          <dd>{date(v.modified_at)}</dd>
                        </div>
                      </dl>
                    </td>
                    <td role="cell" data-label="Политика хранения">
                      <dl className="catalog-cell-facts">
                        <div>
                          <dt>До архива</dt>
                          <dd>{num(v.archive_days)} дн.</dd>
                        </div>
                        <div>
                          <dt>До рассмотрения удаления</dt>
                          <dd>{num(v.delete_days)} дн.</dd>
                        </div>
                      </dl>
                    </td>
                    <td className="record-wide" role="cell" data-label="Идентификаторы">
                      <dl className="catalog-cell-facts">
                        <div>
                          <dt>SHA-256</dt>
                          <dd className="mono">{v.sha256}</dd>
                        </div>
                        <div>
                          <dt>Версия</dt>
                          <dd className="mono">{v.id}</dd>
                        </div>
                        <div>
                          <dt>Серия</dt>
                          <dd className="mono">{v.series}</dd>
                        </div>
                      </dl>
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

function CatalogList({ user, importing }: { user: User; importing: boolean }) {
  const versions = useListVersions()
  const mayEdit = user.role !== 'auditor'
  return (
    <div className="stack">
      <Notice error={versions.error} retry={versions.refetch} />
      {versions.isFetching && !versions.data ? (
        <Loading>Загружаем версии наборов…</Loading>
      ) : (
        <Inventory versions={versions.data ?? []} mayEdit={mayEdit} />
      )}
      {importing &&
        (mayEdit ? (
          <ImportDialog
            versions={versions.data ?? []}
            onImported={openVersion}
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

export default function Catalog({ user, id }: { user: User; id?: string }) {
  if (id && id !== 'import') return <CatalogDetail key={id} id={id} user={user} />
  return <CatalogList user={user} importing={id === 'import'} />
}
