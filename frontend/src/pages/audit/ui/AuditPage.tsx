import { useMemo, useState } from 'react'
import { useListAudit } from '@/shared/api'
import { num } from '@/shared/lib'
import { Pager, Empty, Loading, Notice } from '@/shared/ui'
import { searchAudit } from '../model/searchAudit'
import './audit.css'

export function AuditPage() {
  const { data, error, isPending, refetch } = useListAudit()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const rows = useMemo(() => (data ? searchAudit(data, query) : []), [data, query])
  const size = 25
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1))

  return (
    <div className="stack wrap-anywhere">
      <Notice error={error} retry={() => void refetch()} />
      {isPending && <Loading>Загружаем журнал действий…</Loading>}
      {data && (
        <section className="panel" aria-label="События журнала">
          <div className="pad row audit-toolbar">
            <label className="audit-search">
              Поиск по журналу
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value)
                  setPage(0)
                }}
                placeholder="Пользователь, действие, код или дата"
              />
            </label>
            <p className="muted small" role="status">
              Найдено записей · {num(rows.length)} из {num(data.length)}
            </p>
            <Pager page={current} count={rows.length} size={size} onPage={setPage} />
          </div>
          {rows.length ? (
            <div className="table-scroll">
              <table className="records audit-table" role="table" aria-label="Журнал действий">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      Дата и время
                    </th>
                    <th scope="col" role="columnheader">
                      Пользователь
                    </th>
                    <th scope="col" role="columnheader">
                      Действие
                    </th>
                    <th scope="col" role="columnheader">
                      Подробности
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.slice(current * size, (current + 1) * size).map((event) => (
                    <tr key={event.id} role="row">
                      <td role="cell" data-label="Дата и время">
                        {event.time}
                      </td>
                      <td role="cell" data-label="Пользователь">
                        {event.user}
                      </td>
                      <td role="cell" data-label="Действие" className="record-wide audit-action">
                        {event.label}
                      </td>
                      <td
                        role="cell"
                        data-label="Подробности"
                        className="record-wide muted audit-detail"
                      >
                        {event.description || 'Нет подробностей'}
                      </td>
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
