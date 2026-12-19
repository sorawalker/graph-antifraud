import { ArrowRight, Lightbulb } from 'lucide-react'
import {
  type Dashboard,
  type EcologyReport,
  type Estimate,
  type User,
  useGetDashboard,
} from '@/shared/api'
import { bytes, num, pct } from '@/shared/lib'
import { Loading, Notice } from '@/shared/ui'
import { DashboardReport } from '@/widgets/dashboard-report'
import { estimateText } from '../lib/estimate-text'
import './ecology.css'

const actions = {
  delete: 'Удаление',
  archive: 'Архивация',
  repair: 'Исправление данных',
  review_duplicates: 'Проверка дубликатов',
}

function Quality({ data: d }: { data: Dashboard }) {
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
function Costs({ data: d }: { data: Dashboard }) {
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
function Recommendations({ report: r }: { report: EcologyReport }) {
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

export default function EcologyPage({ user }: { user: User }) {
  const { data, error, isFetching, refetch } = useGetDashboard()
  const refresh = () => void refetch()
  if (error) return <Notice error={error} retry={refresh} />
  if (!data) return <Loading />
  return (
    <DashboardReport
      data={data}
      loading={isFetching}
      refresh={refresh}
      editable={user.role !== 'auditor'}
      beforeCharts={<Quality data={data} />}
    >
      <Costs data={data} />
      <Recommendations report={data.report} />
    </DashboardReport>
  )
}
