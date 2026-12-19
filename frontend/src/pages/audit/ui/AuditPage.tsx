import { useState } from 'react'
import { useListAudit } from '@/shared/api'
import { num } from '@/shared/lib'
import { Empty, Loading, Notice } from '@/shared/ui'
import { searchAudit } from '../model/searchAudit'
import './audit.css'

export function AuditPage() {
  const { data, error, isPending, refetch } = useListAudit()
  const [query, setQuery] = useState('')
  const rows = data ? searchAudit(data, query) : []

  return (
    <div className="stack wrap-anywhere">
      <Notice error={error} retry={() => void refetch()} />
      {isPending && <Loading />}
      {data && (
        <section className="panel" aria-label="События журнала">
          <div className="pad spread">
            <label className="audit-search">
              Поиск по журналу
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder="Пользователь, действие или дата"
              />
            </label>
            <p className="muted small" role="status">
              Записей в выборке · {num(rows.length)}
            </p>
          </div>
          {rows.length ? (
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
                      <td className="audit-time">{event.time}</td>
                      <td>{event.user}</td>
                      <td>{event.label}</td>
                      <td className="muted audit-detail">{event.description || '—'}</td>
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
