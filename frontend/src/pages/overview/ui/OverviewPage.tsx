import { ArrowRight } from 'lucide-react'
import { signalCount } from '@/entities/alert'
import { RunStatus } from '@/entities/analysis-run'
import { ImportDatasetLink } from '@/features/manage-dataset'
import { StartAnalysisLink } from '@/features/start-analysis'
import { type Dashboard, type Run, type User, useGetDashboard, useListRuns } from '@/shared/api'
import { bytes, date, num } from '@/shared/lib'
import { Empty, Loading, Notice } from '@/shared/ui'
import { DashboardReport } from '@/widgets/dashboard-report'
import './overview.css'

function OverviewSummary({ data }: { data: Dashboard }) {
  const { report } = data
  return (
    <aside className="overview-context" aria-label="Сводные показатели">
      <h2>Сигналы по переводам</h2>
      <p className="overview-outcome">
        <strong>{num(data.alerts)}</strong> всего
      </p>
      <p className="overview-confirmed">
        Подтверждено · <b>{num(data.confirmed)}</b>
      </p>
      <a href="#/signals" className="overview-link">
        Открыть сигналы <ArrowRight size={16} aria-hidden="true" />
      </a>
      <dl className="overview-ledger" aria-label="Данные для анализа">
        <div>
          <dt>
            <a href="#/catalog">Наборы в каталоге</a>
          </dt>
          <dd>
            <strong>{num(report.objects)}</strong>
            <small>{bytes(report.bytes)} исходников</small>
          </dd>
        </div>
        <div>
          <dt>
            <a href="#/ecology">Операции</a>
          </dt>
          <dd>
            <strong>{num(report.quality.total)}</strong>
            <small>{num(report.quality.valid)} прошли проверку</small>
          </dd>
        </div>
        <div>
          <dt>
            <a href="#/ecology">Экоиндекс</a>
          </dt>
          <dd>
            <strong>{report.score === null ? 'Нет оценки' : num(report.score, 1)}</strong>
            {report.score !== null && <small>из 100</small>}
          </dd>
        </div>
      </dl>
    </aside>
  )
}

function RecentRuns({ data, error, retry }: { data?: Run[]; error: unknown; retry: () => void }) {
  const runs = data?.slice(0, 5)
  const maxSignals = Math.max(
    0,
    ...(runs ?? []).map((run) => (run.status === 'done' ? run.alert_count : 0)),
  )
  return (
    <section className="overview-runs">
      <div className="spread recent-heading">
        <h2>Последние запуски</h2>
        <a href="#/runs" className="overview-link">
          Все запуски <ArrowRight size={15} aria-hidden="true" />
        </a>
      </div>
      <Notice error={error} retry={retry} />
      {!runs ? (
        !error && <Loading>Загружаем последние запуски…</Loading>
      ) : runs.length === 0 ? (
        <Empty title="Ещё нет запусков">
          <p>Анализ найдёт циклы, транзитные цепочки и связи по устройству или IP.</p>
        </Empty>
      ) : (
        <div className="table-scroll">
          <table className="recent" aria-label="Последние запуски">
            <thead>
              <tr>
                <th scope="col">Набор и время запуска</th>
                <th scope="col">Статус</th>
                <th scope="col">Сигналы</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <th scope="row">
                    <a href={'#/catalog/' + run.version_id}>
                      {run.name} · v{run.revision}
                    </a>
                    <small>
                      {date(run.created_at)} · {run.user}
                    </small>
                  </th>
                  <td>
                    <RunStatus status={run.status} />
                  </td>
                  <td>
                    {run.status === 'done' ? (
                      <a className="recent-outcome" href={'#/signals?run=' + run.id}>
                        <span>{signalCount(run.alert_count)}</span>
                        {maxSignals > 0 && (
                          <span className="recent-scale" aria-hidden="true">
                            <span style={{ width: (100 * run.alert_count) / maxSignals + '%' }} />
                          </span>
                        )}
                      </a>
                    ) : (
                      <span className="muted small">Нет результата</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default function OverviewPage({ user }: { user: User }) {
  const { data, error, isFetching, refetch } = useGetDashboard()
  const runs = useListRuns()
  const refresh = () => {
    void refetch()
    void runs.refetch()
  }
  if (!data && error) return <Notice error={error} retry={refresh} />
  if (!data) return <Loading variant="dashboard">Загружаем обзор…</Loading>
  const editable = user.role !== 'auditor'
  return (
    <DashboardReport
      data={data}
      loading={isFetching}
      refresh={refresh}
      editable={editable}
      actions={
        editable ? (
          <>
            <ImportDatasetLink primary={false} />
            {data.report.objects > 0 && <StartAnalysisLink />}
          </>
        ) : undefined
      }
      summary={
        <div className="overview-sheet">
          <RecentRuns data={runs.data} error={runs.error} retry={() => void runs.refetch()} />
          <OverviewSummary data={data} />
        </div>
      }
      error={error}
    />
  )
}
