import { ArrowRight } from 'lucide-react'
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

function EcologySummary({ data }: { data: Dashboard }) {
  const { report } = data
  return (
    <section className="ecology-summary" aria-labelledby="ecology-index">
      <div className="pad">
        <h2 id="ecology-index">Экоиндекс</h2>
        <div className="ecology-score">
          {report.score === null ? (
            <strong className="ecology-unrated">Нет оценки</strong>
          ) : (
            <>
              <strong>{num(report.score, 1)}</strong>
              <span>из 100</span>
            </>
          )}
        </div>
      </div>
      <dl className="pad">
        <div>
          <dt>Исходные файлы</dt>
          <dd>{bytes(report.bytes)}</dd>
        </div>
        <div>
          <dt>Стоимость хранения в месяц</dt>
          <dd>{estimateText(report.total_cost.rub_per_month)} ₽</dd>
        </div>
        <div>
          <dt>Энергия в месяц</dt>
          <dd>{estimateText(report.total_cost.kwh_per_month)} кВт·ч</dd>
        </div>
      </dl>
      <nav className="row ecology-scope" aria-label="Состав отчёта">
        <a href="#/catalog">Наборы данных · {num(report.objects)}</a>
        <span>
          Прошли проверку · {num(report.quality.valid)} из {num(report.quality.total)} операций
        </span>
        <a href="#/signals">
          Сигналы · {num(data.alerts)}, подтверждено · {num(data.confirmed)}
        </a>
      </nav>
    </section>
  )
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
        ['Сжатие gzip', r.compression_ratio === null ? 'Нет оценки' : num(r.compression_ratio) + '×'],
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
    <section className="stack ecology-quality">
      <div className="spread">
        <h2>Состав индекса</h2>
        <a href="#/settings" className="small">
          Правила хранения <ArrowRight size={15} />
        </a>
      </div>
      <div className="eco-groups">
        {groups.map((g) => (
          <div key={g.name}>
            <div className="eco-factor">
              <h3>{g.name}</h3>
              <span className="small muted">Вес {g.weight} %</span>
            </div>
            <div className="eco-ratio">
              <strong>{pct(g.v)}</strong>
              <div className="meter" aria-hidden="true">
                <div style={{ width: pctWidth(g.v) }} />
              </div>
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
        Индекс равен 100 минус сумма взвешенных долей в процентах. Объём файлов сам по себе не снижает
        индекс. Сигнал по корректно заполненной операции не считается дефектом.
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
    <section className="ecology-section">
      <div className="pad">
        <h2>Хранение за месяц</h2>
        <p className="hint">
          Тариф {estimateText(d.settings.rub_per_gb)} ₽/ГБ · расход {estimateText(d.settings.kwh_per_gb)}{' '}
          кВт·ч/ГБ
        </p>
      </div>
      <div className="table-scroll">
        <table className="records costs" role="table" aria-label="Расходы на хранение за месяц">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                Группа
              </th>
              <th scope="col" role="columnheader">
                Объём
              </th>
              <th scope="col" role="columnheader">
                Стоимость, ₽
              </th>
              <th scope="col" role="columnheader">
                Энергия, кВт·ч
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map(([name, e]) => (
              <tr role="row" key={name}>
                <th role="rowheader" scope="row" className="record-wide">
                  {name}
                </th>
                <td role="cell" data-label="Объём">
                  {bytes(e.bytes)}
                </td>
                <td role="cell" data-label="Стоимость, ₽">
                  {estimateText(e.rub_per_month)}
                </td>
                <td role="cell" data-label="Энергия, кВт·ч">
                  {estimateText(e.kwh_per_month)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pad small muted">
        Расчёт учитывает только исходные файлы в десятичных ГБ. Неактивные и избыточные данные могут
        пересекаться. База PostgreSQL занимает {bytes(d.postgres_bytes)} и в расчёт не входит.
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
    <section className="ecology-section pad stack">
      <h2>Рекомендации</h2>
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
                  <span className="tag info">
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
          <table className="records" role="table" aria-label="Кандидаты на архивирование и удаление">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  Кандидат
                </th>
                <th scope="col" role="columnheader">
                  Действие
                </th>
                <th scope="col" role="columnheader">
                  Возраст, дней
                </th>
                <th scope="col" role="columnheader">
                  Можно освободить
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {candidates.map((c) => (
                <tr key={c.id} role="row">
                  <td role="cell" className="record-wide" data-label="Кандидат">
                    <a href={'#/catalog/' + c.id}>
                      {c.name} · {c.id.slice(0, 6)}
                    </a>
                  </td>
                  <td role="cell" data-label="Действие">
                    {c.action}
                  </td>
                  <td role="cell" data-label="Возраст, дней">
                    {num(c.age_days)}
                  </td>
                  <td role="cell" data-label="Можно освободить">
                    {bytes(c.savings.bytes)}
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

export default function EcologyPage({ user }: { user: User }) {
  const { data, error, isFetching, refetch } = useGetDashboard()
  const refresh = () => void refetch()
  if (!data && error) return <Notice error={error} retry={refresh} />
  if (!data) return <Loading variant="dashboard">Загружаем отчёт о качестве данных…</Loading>
  return (
    <DashboardReport
      data={data}
      loading={isFetching}
      error={error}
      summary={
        <div className="ecology-sheet">
          <EcologySummary data={data} />
          {data.report.objects > 0 && <Quality data={data} />}
        </div>
      }
      refresh={refresh}
      editable={user.role !== 'auditor'}
      beforeCharts={<Costs data={data} />}
    >
      <Recommendations report={data.report} />
    </DashboardReport>
  )
}
