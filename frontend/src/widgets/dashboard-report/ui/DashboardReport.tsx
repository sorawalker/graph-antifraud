import { type ReactNode, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { ImportDatasetLink } from '@/features/manage-dataset'
import { type Dashboard, download, exportDashboardFile } from '@/shared/api'
import { date, bytes, num } from '@/shared/lib'
import { Empty, Notice } from '@/shared/ui'
import { BreakdownChart, HistoryChart } from './Charts'
import './dashboard-report.css'

function OverviewStats({ data: d }: { data: Dashboard }) {
  const r = d.report
  return (
    <section className="stats panel" aria-label="Сводные показатели">
      <a className="stat" href="#/signals">
        <span>Сигналы</span>
        <strong>{num(d.alerts)}</strong>
        <p>Подтверждено · {num(d.confirmed)}</p>
      </a>
      <a className="stat" href="#/catalog">
        <span>Наборы данных</span>
        <strong>{num(r.objects)}</strong>
        <p>Исходники · {bytes(r.bytes)}</p>
      </a>
      <a className="stat" href="#/ecology">
        <span>Операции</span>
        <strong>{num(r.quality.total)}</strong>
        <p>Прошли проверку · {num(r.quality.valid)}</p>
      </a>
      <a className="stat score-stat" href="#/ecology">
        <span>Экоиндекс</span>
        {r.score === null ? (
          <strong className="unrated">Нет оценки</strong>
        ) : (
          <strong>
            {num(r.score, 1)} <small>из 100</small>
          </strong>
        )}
        <p>Состав индекса</p>
      </a>
    </section>
  )
}

type DashboardReportProps = {
  data: Dashboard
  loading: boolean
  refresh: () => void
  editable: boolean
  actions?: ReactNode
  beforeCharts?: ReactNode
  children?: ReactNode
}

export function DashboardReport({
  data,
  loading,
  refresh,
  editable,
  actions,
  beforeCharts,
  children,
}: DashboardReportProps) {
  const [problem, setProblem] = useState<unknown>(null)
  async function save() {
    setProblem(null)
    try {
      download(await exportDashboardFile(), 'ecology.json')
    } catch (e) {
      setProblem(e)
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
          <span>На {date(data.at)}</span>
        </div>
        <div className="row">
          {actions ?? (
            <button className="primary" onClick={save}>
              <Download size={17} />
              Скачать отчёт
            </button>
          )}
        </div>
      </div>
      <Notice error={problem} />
      <OverviewStats data={data} />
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
