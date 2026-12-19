import { type ReactNode, useState } from 'react'
import {
  ArrowUpRight,
  Database,
  Download,
  FileCheck2,
  Leaf,
  RefreshCw,
  ScrollText,
  ShieldAlert,
} from 'lucide-react'
import { ImportDatasetLink } from '@/features/manage-dataset'
import { type Dashboard, download, exportDashboardFile } from '@/shared/api'
import { date, bytes, num } from '@/shared/lib'
import { Empty, Notice } from '@/shared/ui'
import { BreakdownChart, HistoryChart } from './Charts'
import './dashboard-report.css'

function OverviewStats({ data: d }: { data: Dashboard }) {
  const r = d.report
  return (
    <section className="stats" aria-label="Сводные показатели">
      <a className="stat score-stat panel" href="#/ecology">
        <div>
          <span className="row">
            <Leaf size={17} />
            Экоиндекс
          </span>
          <strong>
            {r.score === null ? '—' : num(r.score, 1)} <small>/ 100</small>
          </strong>
          <p>
            {r.score === null ? 'Нет оценки' : 'Разбор индекса'} <ArrowUpRight size={14} />
          </p>
        </div>
        <svg viewBox="0 0 42 42" aria-hidden="true">
          <circle cx="21" cy="21" r="16" stroke="#516be2" />
          <circle
            cx="21"
            cy="21"
            r="16"
            stroke="#abf7df"
            pathLength={100}
            strokeDasharray={`${r.score ?? 0} 100`}
            strokeLinecap="round"
            transform="rotate(-90 21 21)"
          />
        </svg>
      </a>
      <a className="panel stat" href="#/catalog">
        <span className="row">
          <Database size={17} />
          Наборы данных
        </span>
        <strong>{num(r.objects)}</strong>
        <p>{bytes(r.bytes)} исходных файлов</p>
      </a>
      <a className="panel stat" href="#/ecology">
        <span className="row">
          <FileCheck2 size={17} />
          Операции
        </span>
        <strong>{num(r.quality.total)}</strong>
        <p>Прошли проверку · {num(r.quality.valid)}</p>
      </a>
      <a className="panel stat" href="#/signals">
        <span className="row">
          <ShieldAlert size={17} />
          Сигналы
        </span>
        <strong>{num(d.alerts)}</strong>
        <p>Подтверждено · {num(d.confirmed)}</p>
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
          {date(data.at)}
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
      <div className="inventory-meta">
        <span>
          <ScrollText size={15} /> PostgreSQL · {bytes(data.postgres_bytes)}
        </span>
        <span>Узлы · {num(data.nodes)}</span>
        <span>Связи · {num(data.edges)}</span>
        <span>Пользователи · {num(data.users)}</span>
      </div>
    </div>
  )
}
