import { type ReactNode, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { ImportDatasetLink } from '@/features/manage-dataset'
import { type Dashboard, download, exportDashboardFile } from '@/shared/api'
import { date, num } from '@/shared/lib'
import { Empty, Notice } from '@/shared/ui'
import { BreakdownChart, HistoryChart } from './Charts'
import './dashboard-report.css'

type DashboardReportProps = {
  data: Dashboard
  loading: boolean
  error: unknown
  summary: ReactNode
  refresh: () => void
  editable: boolean
  actions?: ReactNode
  beforeCharts?: ReactNode
  children?: ReactNode
}

export function DashboardReport({
  data,
  loading,
  error,
  summary,
  refresh,
  editable,
  actions,
  beforeCharts,
  children,
}: DashboardReportProps) {
  const [problem, setProblem] = useState<unknown>(null)
  const [downloading, setDownloading] = useState(false)
  async function save() {
    setDownloading(true)
    setProblem(null)
    try {
      download(await exportDashboardFile(), 'ecology.json')
    } catch (e) {
      setProblem(e)
    } finally {
      setDownloading(false)
    }
  }
  const r = data.report
  return (
    <div className="stack dashboard">
      <div className="spread dash-tools">
        <div className="row muted small">
          <button
            className="ghost icon-only compact"
            aria-label="Обновить показатели"
            title="Обновить показатели"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw className={loading ? 'spin' : ''} size={16} />
          </button>
          <span>Данные на {date(data.at)}</span>
        </div>
        <div className="row">
          {actions ?? (
            <button className="primary" onClick={save} disabled={downloading}>
              <Download size={17} />
              {downloading ? 'Загрузка…' : 'Скачать отчёт'}
            </button>
          )}
        </div>
      </div>
      <Notice error={error} retry={refresh} />
      <Notice error={problem} />
      {summary}
      {!r.objects ? (
        <section className="panel">
          <Empty title="Каталог пока пуст">
            <p>
              {editable
                ? 'Загрузите файл CSV или JSON либо выберите демонстрационные переводы в форме импорта.'
                : 'После первого импорта здесь появятся показатели каталога.'}
            </p>
            {editable && <ImportDatasetLink>Добавить первый набор</ImportDatasetLink>}
          </Empty>
        </section>
      ) : (
        <>
          {beforeCharts}
          <div className="charts">
            <HistoryChart history={data.history} />
            <BreakdownChart report={r} />
          </div>
          {children}
        </>
      )}
      <footer className="inventory-meta">
        <span>Узлы · {num(data.nodes)}</span>
        <span>Связи · {num(data.edges)}</span>
        <span>Пользователи · {num(data.users)}</span>
      </footer>
    </div>
  )
}
