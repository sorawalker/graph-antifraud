import { memo, useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { rules, signalCount } from '@/entities/alert'
import { RunStatus, runStatusLabels } from '@/entities/analysis-run'
import { StartAnalysis, StartAnalysisLink } from '@/features/start-analysis'
import { useListRuns, type Rule, type Run, type User } from '@/shared/api'
import { date, num } from '@/shared/lib'
import { Select, Empty, Loading, Notice } from '@/shared/ui'
import './runs.css'

function duration(start: string, end: string | null) {
  if (!end) return 'Нет данных'
  return num((Date.parse(end) - Date.parse(start)) / 1000, 3) + ' с'
}
const Execution = memo(function Execution({ run: r }: { run: Run }) {
  return (
    <tr role="row">
      <td role="cell" className="record-wide" data-label="Набор и инициатор">
        <a href={'#/catalog/' + r.version_id}>
          {r.name} · v{r.revision}
        </a>
        <small>
          {date(r.created_at)} · {r.user}
        </small>
      </td>
      <td role="cell" data-label="Статус">
        <RunStatus status={r.status} />
        {r.error && <small className="run-error">{r.error}</small>}
      </td>
      <td role="cell" data-label="Окно, допуск, клиенты">
        {r.params.window_minutes} мин · {r.params.tolerance_percent} % · от {r.params.min_clients} чел.
        <small>Правила {r.rule_version}</small>
      </td>
      <td role="cell" data-label="Время задания">
        {duration(r.created_at, r.finished_at)}
        <small>Ожидание · {duration(r.created_at, r.started_at)}</small>
        {r.timings && (
          <details>
            <summary>По правилам</summary>
            {(Object.keys(rules) as Rule[]).map((key) => (
              <small key={key}>
                {rules[key]} · {num(r.timings![key] / 1000)} мс
              </small>
            ))}
          </details>
        )}
      </td>
      <td role="cell" data-label="Результат">
        {r.status === 'done' ? (
          <a href={'#/signals?run=' + r.id}>{signalCount(r.alert_count)}</a>
        ) : (
          'Нет результата'
        )}
      </td>
    </tr>
  )
})

export default function Runs({
  user,
  showForm,
  version,
}: {
  user: User
  showForm: boolean
  version: string
}) {
  const { data, error, isFetching, refetch } = useListRuns({
    query: {
      refetchInterval: ({ state }) =>
        state.status === 'success' &&
        state.data?.some((run) => run.status === 'running' || run.status === 'queued')
          ? 1500
          : false,
      refetchIntervalInBackground: true,
    },
  })
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('newest')
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('ru')
    const rows = data?.filter(
      (run) =>
        (!filter || run.status === filter) &&
        (!term || [run.name, run.user].some((value) => value.toLocaleLowerCase('ru').includes(term))),
    )
    if (sort === 'signals') {
      const count = (run: Run) => (run.status === 'done' ? run.alert_count : -1)
      rows?.sort((a, b) => count(b) - count(a))
    } else if (sort === 'oldest') {
      rows?.reverse()
    }
    return rows
  }, [data, filter, query, sort])
  return (
    <section className="panel">
      <div className="pad stack">
        <div className="run-controls">
          <label>
            Поиск
            <span className="search-field">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                placeholder="Набор или инициатор"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </span>
          </label>
          <label>
            Статус запуска
            <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Все статусы</option>
              {Object.entries(runStatusLabels).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Сортировка
            <Select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Сначала новые</option>
              <option value="oldest">Сначала старые</option>
              <option value="signals">Больше сигналов</option>
            </Select>
          </label>
          <div className="row">
            <button
              className="icon-only"
              title="Обновить список"
              aria-label="Обновить список"
              onClick={() => refetch()}
              disabled={isFetching}
            >
              <RefreshCw size={17} aria-hidden="true" />
            </button>
            {user.role !== 'auditor' && <StartAnalysisLink />}
          </div>
        </div>
        {visible && (
          <p role="status" className="small muted">
            Запусков в выборке · {num(visible.length)} из {num(data?.length ?? 0)}
          </p>
        )}
      </div>
      {error ? (
        <div className="pad">
          <Notice error={error} retry={() => refetch()} />
        </div>
      ) : !visible ? (
        <Loading>Загружаем историю запусков…</Loading>
      ) : !visible.length ? (
        <Empty title={filter || query ? 'Нет подходящих запусков' : 'Запусков пока нет'}>
          {filter || query ? (
            <button
              onClick={() => {
                setFilter('')
                setQuery('')
                setSort('newest')
              }}
            >
              Сбросить фильтры
            </button>
          ) : user.role !== 'auditor' ? (
            <p>Откройте «Новый анализ», чтобы выбрать набор данных и параметры проверки.</p>
          ) : (
            <p>Здесь появятся задания, которые запустят аналитики.</p>
          )}
        </Empty>
      ) : (
        <div className="table-scroll">
          <table className="run-table records" role="table" aria-label="История запусков">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  Набор и инициатор
                </th>
                <th scope="col" role="columnheader">
                  Статус
                </th>
                <th scope="col" role="columnheader">
                  Окно, допуск, клиенты
                </th>
                <th scope="col" role="columnheader">
                  Время задания
                </th>
                <th scope="col" role="columnheader">
                  Результат
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {visible.map((r) => (
                <Execution key={r.id} run={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {showForm && user.role !== 'auditor' && (
        <StartAnalysis
          key={version}
          version={version}
          onClose={() => {
            location.hash = '/runs'
          }}
          onCreated={() => {
            setFilter('')
            setQuery('')
            setSort('newest')
            void refetch()
          }}
        />
      )}
    </section>
  )
}
