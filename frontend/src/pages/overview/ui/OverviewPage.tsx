import { ArrowRight } from 'lucide-react'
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
  if (!data) return <Loading>Загружаем последние запуски…</Loading>
  return (
    <section className="panel">
      <div className="spread recent-heading">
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
          <table className="records recent" role="table" aria-label="Последние запуски">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  Набор данных
                </th>
                <th scope="col" role="columnheader">
                  Инициатор
                </th>
                <th scope="col" role="columnheader">
                  Время запуска
                </th>
                <th scope="col" role="columnheader">
                  Статус
                </th>
                <th scope="col" role="columnheader">
                  Результат
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {data.slice(0, 5).map((r) => (
                <tr key={r.id} role="row">
                  <td role="cell" className="record-wide">
                    <a href={'#/catalog/' + r.version_id}>
                      {r.name} · v{r.revision}
                    </a>
                  </td>
                  <td role="cell" data-label="Инициатор">
                    {r.user}
                  </td>
                  <td role="cell" data-label="Время запуска">
                    {date(r.created_at)}
                  </td>
                  <td role="cell" data-label="Статус">
                    <RunStatus status={r.status} />
                  </td>
                  <td role="cell" data-label="Результат">
                    {r.status === 'done' ? (
                      <a href={'#/signals?run=' + r.id}>{signalCount(r.alert_count)}</a>
                    ) : (
                      'Нет результата'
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
      beforeCharts={<RecentRuns data={runs.data} error={runs.error} />}
    />
  )
}
