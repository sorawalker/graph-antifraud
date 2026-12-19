import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { signalCount } from '@/entities/alert'
import { RunStatus } from '@/entities/analysis-run'
import { ImportDatasetLink } from '@/features/manage-dataset'
import { StartAnalysisLink } from '@/features/start-analysis'
import { type Run, type User, useGetDashboard, useListRuns } from '@/shared/api'
import { date } from '@/shared/lib'
import { Empty, Loading, Notice } from '@/shared/ui'
import { DashboardReport } from '@/widgets/dashboard-report'
import './overview.css'

function RecentRuns({ data, error }: { data?: Run[]; error: unknown }) {
  if (error) return <Notice error={error} />
  if (!data) return <Loading />
  return (
    <section className="panel">
      <div className="spread pad">
        <h2>Последние запуски</h2>
        <a href="#/runs" className="small">
          Все запуски <ArrowRight size={15} />
        </a>
      </div>
      {!data.length ? (
        <Empty title="Ещё нет запусков">
          <p>Анализ найдёт циклы, транзитные цепочки и связи по устройству или IP.</p>
        </Empty>
      ) : (
        <div className="table-scroll">
          <table className="recent">
            <thead>
              <tr>
                <th>Набор данных</th>
                <th>Инициатор</th>
                <th>Время запуска</th>
                <th>Статус</th>
                <th>Результат</th>
              </tr>
            </thead>
            <tbody>
              {data.slice(0, 5).map((r) => (
                <tr key={r.id}>
                  <td>
                    <a href={'#/catalog/' + r.version_id}>
                      {r.name} · v{r.revision}
                    </a>
                  </td>
                  <td>{r.user}</td>
                  <td>{date(r.created_at)}</td>
                  <td>
                    <RunStatus status={r.status} />
                  </td>
                  <td>
                    {r.status === 'done' ? (
                      <a href={'#/signals?run=' + r.id}>
                        {signalCount(r.alert_count)} <ArrowUpRight size={14} />
                      </a>
                    ) : (
                      '—'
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
  if (error) return <Notice error={error} retry={refresh} />
  if (!data) return <Loading />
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
    >
      <RecentRuns data={runs.data} error={runs.error} />
    </DashboardReport>
  )
}
