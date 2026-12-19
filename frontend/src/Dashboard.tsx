import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownToLine,
  Database,
  Download,
  FileCheck2,
  Leaf,
  Play,
  RefreshCw,
  ShieldAlert,
  Lightbulb,
  ScrollText,
} from 'lucide-react'
import { type Schemas, download, message, useData } from './api'
import { date, bytes, num, pct } from './format'
import { Empty, Loading, Notice } from './ui'
import { BreakdownChart, HistoryChart, estimateText } from './Charts'
import { RunStatus, signalCount } from './Runs'
import './dashboard.css'

type DashboardData = Schemas['Dashboard']
type Report = Schemas['EcologyReport']
type Estimate = Schemas['Estimate']
const actions = {
  delete: 'Удаление',
  archive: 'Архивация',
  repair: 'Исправление данных',
  review_duplicates: 'Проверка дубликатов',
}
function OverviewStats({ data: d }: { data: DashboardData }) {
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

function RecentRuns({ data, error }: { data?: Schemas['Run'][]; error: string }) {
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

function Quality({ data: d }: { data: DashboardData }) {
  const r = d.report
  const groups = [
    {
      name: 'Избыточность',
      weight: 30,
      v: r.redundancy,
      rows: [
        ['Одинаковые файлы', pct(r.file_duplicate_share)],
        ['Повторные операции', pct(r.operation_duplicate_share)],
        ['Резервные наборы', pct(r.backup_share)],
        ['Производные версии', pct(r.derived_share)],
        ['Сжатие gzip', r.compression_ratio === null ? '—' : num(r.compression_ratio) + '×'],
      ],
    },
    {
      name: 'Неактивность',
      weight: 20,
      v: r.stale,
      rows: [
        ['Без обращений, дней', num(d.settings.dark_days)],
        ['Средний возраст, дней', num(r.avg_age_days)],
        ['Максимальный возраст, дней', num(r.max_age_days)],
        ['Срок хранения истёк', pct(r.expired_share)],
      ],
    },
    {
      name: 'Дефекты',
      weight: 50,
      v: r.defects,
      rows: [
        ['Пропуски', pct(r.missing_share)],
        ['Неверные значения', pct(r.invalid_share)],
        ['Противоречия', pct(r.conflict_share)],
        ['Операции в сигналах', num(d.suspicious_transfers)],
      ],
    },
  ]
  return (
    <section className="panel pad stack">
      <div className="spread">
        <h2>Состав индекса</h2>
        <a href="#/settings" className="small">
          Правила хранения <ArrowRight size={15} />
        </a>
      </div>
      <div className="eco-groups">
        {groups.map((g) => (
          <div key={g.name}>
            <div className="spread">
              <h3>{g.name}</h3>
              <span className="tag">Вес {g.weight} %</span>
            </div>
            <strong>{pct(g.v)}</strong>
            <div className="meter">
              <div style={{ width: pctWidth(g.v) }} />
            </div>
            <dl>
              {g.rows.map(([label, value]) => (
                <div key={label} className="spread">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <p className="muted small">
        Из 100 вычитается сумма долей с учётом весов. Объём сам по себе не снижает индекс. Подозрительные
        операции с корректными полями не входят в долю дефектов.
      </p>
    </section>
  )
}
function pctWidth(ratio: number) {
  return Math.max(0, Math.min(100, ratio * 100)) + '%'
}
function Costs({ data: d }: { data: DashboardData }) {
  const r = d.report
  const rows: [string, Estimate][] = [
    ['Все файлы', r.total_cost],
    ['Избыточные данные', r.redundant_cost],
    ['Неактивные данные', r.stale_cost],
  ]
  return (
    <section className="panel">
      <div className="pad">
        <h2>Хранение за месяц</h2>
        <p className="hint">
          Тариф {estimateText(d.settings.rub_per_gb)} ₽/ГБ · расход {estimateText(d.settings.kwh_per_gb)}{' '}
          кВт·ч/ГБ
        </p>
      </div>
      <div className="table-scroll">
        <table className="costs">
          <thead>
            <tr>
              <th>Группа</th>
              <th>Объём</th>
              <th>Стоимость, ₽</th>
              <th>Энергия, кВт·ч</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, e]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{bytes(e.bytes)}</td>
                <td>{estimateText(e.rub_per_month)}</td>
                <td>{estimateText(e.kwh_per_month)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pad small muted">
        За основу взят размер исходных файлов в десятичных ГБ. Неактивные и избыточные данные могут
        пересекаться. Расчёт не включает накладные расходы хранилищ.
      </p>
    </section>
  )
}
function Recommendations({ report: r }: { report: Report }) {
  const candidates = [
    ...r.archive_candidates.map((c) => ({ ...c, action: 'В архив' })),
    ...r.delete_candidates.map((c) => ({ ...c, action: 'К удалению' })),
  ]
  return (
    <section className="panel pad stack">
      <h2 className="row">
        <Lightbulb size={20} />
        Рекомендации
      </h2>
      {!r.recommendations.length ? (
        <p className="muted">У текущих наборов нет выявленных проблем хранения или качества.</p>
      ) : (
        <>
          {r.recommendations.map((rec) => (
            <div className="suggest" key={rec.action}>
              <div>
                <h3>{actions[rec.action]}</h3>
                <p className="hint">{rec.message}</p>
              </div>
              <div className="actions">
                {rec.score_delta !== null && (
                  <span className={'tag ' + (rec.score_delta >= 0 ? 'good' : 'warn')}>
                    {rec.score_delta > 0 ? '+' : ''}
                    {num(rec.score_delta)} п. индекса
                  </span>
                )}
                {rec.savings.bytes > 0 && (
                  <span className="tag blue">
                    {bytes(rec.savings.bytes)} · {estimateText(rec.savings.rub_per_month)} ₽/мес.
                  </span>
                )}
              </div>
            </div>
          ))}
          <p className="small muted">
            Каждый сценарий рассчитан отдельно. Их эффект нельзя складывать. Перевод в архив ограничивает
            изменения, физический размер файла сохраняется.
          </p>
        </>
      )}
      {candidates.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Кандидат</th>
                <th>Действие</th>
                <th>Возраст, дней</th>
                <th>Можно освободить</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td>
                    <a href={'#/catalog/' + c.id}>
                      {c.name} · {c.id.slice(0, 6)}
                    </a>
                  </td>
                  <td>{c.action}</td>
                  <td>{num(c.age_days)}</td>
                  <td>{bytes(c.savings.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default function Dashboard({ ecology, user }: { ecology: boolean; user: Schemas['User'] }) {
  const { data, error, loading, reload } = useData<DashboardData>('/dashboard')
  const runs = useData<Schemas['Run'][]>(ecology ? null : '/runs')
  const [problem, setProblem] = useState('')
  const editable = user.role !== 'auditor'
  const refresh = () => {
    reload()
    runs.reload()
  }
  async function save() {
    setProblem('')
    try {
      await download('/dashboard/export', 'ecology.json')
    } catch (e) {
      setProblem(message(e))
    }
  }
  if (error) return <Notice error={error} retry={refresh} />
  if (!data) return <Loading />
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
          {!ecology && editable ? (
            <>
              <a className="button" href="#/catalog/import">
                <ArrowDownToLine size={17} />
                Импортировать
              </a>
              {r.objects > 0 && (
                <a href="#/runs/new" className="button primary">
                  <Play size={16} />
                  Новый анализ
                </a>
              )}
            </>
          ) : (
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
            {editable && (
              <a href="#/catalog/import" className="button primary">
                <ArrowDownToLine size={17} />
                Добавить первый набор
              </a>
            )}
          </Empty>
        </section>
      ) : (
        <>
          {ecology && <Quality data={data} />}
          <div className="charts">
            <HistoryChart history={data.history} />
            <BreakdownChart report={r} />
          </div>
          {ecology ? (
            <>
              <Costs data={data} />
              <Recommendations report={r} />
            </>
          ) : (
            <RecentRuns data={runs.data} error={runs.error} />
          )}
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
