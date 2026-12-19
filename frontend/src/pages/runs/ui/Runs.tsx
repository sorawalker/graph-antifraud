import { useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { rules, signalCount } from '@/entities/alert'
import { RunStatus, runStatusLabels } from '@/entities/analysis-run'
import { StartAnalysis, StartAnalysisLink } from '@/features/start-analysis'
import { useListRuns, type Rule, type Run, type User } from '@/shared/api'
import { date, num } from '@/shared/lib'
import { Empty, Loading, Notice } from '@/shared/ui'
import './runs.css'

function duration(start: string, end: string | null) {
  if (!end) return '—'
  return num((Date.parse(end) - Date.parse(start)) / 1000, 3) + ' с'
}
function Execution({ run: r }: { run: Run }) {
  return (
    <tr>
      <td>
        <a href={'#/catalog/' + r.version_id}>
          {r.name} · v{r.revision}
        </a>
        <small>
          {date(r.created_at)} · {r.user}
        </small>
      </td>
      <td>
        <RunStatus status={r.status} />
        {r.error && <small className="run-error">{r.error}</small>}
      </td>
      <td>
        {r.params.window_minutes} мин · {r.params.tolerance_percent} % · от {r.params.min_clients} чел.
        <small>Правила {r.rule_version}</small>
      </td>
      <td>
        {duration(r.created_at, r.finished_at)}
        <small>Ожидание {duration(r.created_at, r.started_at)}</small>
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
      <td>
        {r.status === 'done' ? (
          <a className="nowrap" href={'#/signals?run=' + r.id}>
            {signalCount(r.alert_count)} <ArrowUpRight size={15} />
          </a>
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
}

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
  const visible = data?.filter((r) => !filter || r.status === filter)
  return (
    <section className="panel">
      <div className="spread pad">
        <div>
          <h2>История запусков</h2>
          <p className="hint">Активные задания обновляются автоматически.</p>
        </div>
        <div className="row">
          <select
            className="auto"
            aria-label="Статус запуска"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Все статусы</option>
            {Object.entries(runStatusLabels).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
          <button
            className="icon-only"
            title="Обновить список"
            aria-label="Обновить список"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={17} />
          </button>
          {user.role !== 'auditor' && <StartAnalysisLink />}
        </div>
      </div>
      {error ? (
        <div className="pad">
          <Notice error={error} retry={() => refetch()} />
        </div>
      ) : !visible ? (
        <Loading />
      ) : !visible.length ? (
        <Empty title={filter ? 'Нет запусков с таким статусом' : 'Здесь появятся результаты анализа'}>
          {!filter && <p>Для проверки трёх схем выберите набор данных и задайте параметры анализа.</p>}
        </Empty>
      ) : (
        <div className="table-scroll">
          <table className="run-table">
            <thead>
              <tr>
                <th>Набор и инициатор</th>
                <th>Статус</th>
                <th>Окно · допуск · клиенты</th>
                <th>Время задания</th>
                <th>Результат</th>
              </tr>
            </thead>
            <tbody>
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
            void refetch()
          }}
        />
      )}
    </section>
  )
}
