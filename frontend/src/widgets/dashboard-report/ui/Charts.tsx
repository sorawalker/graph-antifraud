import { useId, useMemo, useState } from 'react'
import { categories, kinds } from '@/entities/dataset'
import type { EcologyReport, Snapshot } from '@/shared/api'
import { date, bytes, pct, num } from '@/shared/lib'
import { Select, Empty } from '@/shared/ui'

const metrics = {
  bytes: 'Объём',
  score: 'Индекс',
  defects: 'Дефекты',
  redundancy: 'Избыточность',
  stale: 'Неактивность',
}
const groups = {
  by_category: 'Категории',
  by_type: 'Типы файлов',
  by_department: 'Подразделения',
  by_kind: 'Виды копий',
}
type Group = keyof typeof groups
type Metric = keyof typeof metrics

export function HistoryChart({ history }: { history: Snapshot[] }) {
  const [metric, setMetric] = useState<Metric>('bytes')
  const [focus, setFocus] = useState<number>()
  const timeline = useId()
  const { points, max, width, x, y, path, caption, tableRows } = useMemo(() => {
    const points = history.map((item) => item[metric])
    const max = Math.max(
      metric === 'score' ? 100 : metric === 'bytes' ? 1 : 0.01,
      ...points.map((v) => v ?? 0),
    )
    const width = Math.max(1, history.length - 1)
    function caption(v: number | null) {
      if (v === null) return 'Нет оценки'
      if (metric === 'score') return num(v) + ' из 100'
      return metric === 'bytes' ? bytes(v) : pct(v)
    }
    const x = (i: number) => (history.length === 1 ? 50 : (100 * i) / width)
    const y = (v: number) => 100 - (100 * v) / max
    const path = points
      .map((v, i) => (v === null ? '' : (points[i - 1] == null ? 'M' : 'L') + x(i) + ' ' + y(v)))
      .join(' ')
    const tableRows = history.map((item, i) => (
      <tr key={item.id}>
        <td>{i + 1}</td>
        <td>{date(item.created_at)}</td>
        <td>{caption(points[i])}</td>
      </tr>
    ))
    return { points, max, width, x, y, path, caption, tableRows }
  }, [history, metric])
  const index = Math.min(focus ?? width, history.length - 1)
  return (
    <section className="panel pad history">
      <div className="spread chart-heading">
        <h2>Изменения по снимкам</h2>
        <label>
          Показатель
          <Select
            className="auto chart-choice"
            aria-label="Показатель динамики"
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {Object.entries(metrics).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {!history.length ? (
        <Empty title="История появится после импорта" />
      ) : (
        <>
          <label htmlFor={timeline} className="chart-caption row">
            <strong>{caption(points[index])}</strong>
            <span>
              Снимок {index + 1} · {date(history[index].created_at)}
            </span>
          </label>
          <div className="chart-plot">
            {[0, 1, 2, 3, 4].map((t) => (
              <div key={t} className="axis-line" style={{ bottom: t * 25 + '%' }}>
                <span>
                  {metric === 'bytes'
                    ? bytes((max * t) / 4)
                    : metric === 'score'
                      ? num((max * t) / 4)
                      : pct((max * t) / 4)}
                </span>
              </div>
            ))}
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              {points.length > 1 && !points.includes(null) && (
                <path d={path + 'L100 100 L0 100 Z'} fill="var(--brand-soft)" />
              )}
              <path
                stroke="var(--brand)"
                fill="none"
                strokeWidth={2.7}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                d={path}
              />
            </svg>
            {points.map((v, i) =>
              v !== null && (points.length <= 15 || i === index) ? (
                <span
                  key={i}
                  className={'point' + (i === index ? ' active' : '')}
                  style={{ left: x(i) + '%', top: y(v) + '%' }}
                />
              ) : null,
            )}
            <input
              id={timeline}
              className="timeline"
              type="range"
              min={0}
              max={history.length - 1}
              value={index}
              aria-label="Выбрать снимок"
              aria-valuetext={caption(points[index]) + ' · ' + date(history[index].created_at)}
              onChange={(e) => setFocus(Number(e.target.value))}
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                setFocus(
                  Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (history.length - 1))),
                )
              }}
              onPointerLeave={() => setFocus(undefined)}
            />
            <div className="chart-x">
              {points.map((_, i) =>
                i === 0 ||
                i === points.length - 1 ||
                (points.length > 5 && i % Math.ceil(width / 4) === 0 && width - i >= width / 6) ? (
                  <span key={i} style={{ left: x(i) + '%' }}>
                    № {i + 1}
                  </span>
                ) : null,
              )}
            </div>
          </div>
          <details className="chart-table">
            <summary>Значения по снимкам</summary>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="История показателя">
              <table aria-label="Значения по снимкам">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Дата и время</th>
                    <th>{metrics[metric]}</th>
                  </tr>
                </thead>
                <tbody>{tableRows}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  )
}

function label(group: Group, name: string) {
  if (group === 'by_category') return categories[name as keyof typeof categories] || name
  if (group === 'by_kind') return kinds[name as keyof typeof kinds] || name
  return group === 'by_type' ? name.toUpperCase() : name
}

export function BreakdownChart({ report }: { report: EcologyReport }) {
  const [group, setGroup] = useState<Group>('by_category')
  const entries = report[group]
  const rows = useMemo(() => [...entries].sort((a, b) => b.bytes - a.bytes), [entries])
  return (
    <section className="panel pad">
      <div className="spread chart-heading">
        <h2>Объём файлов</h2>
        <label>
          Группировка
          <Select
            className="auto chart-choice"
            aria-label="Группировать объём"
            value={group}
            onChange={(e) => setGroup(e.target.value as Group)}
          >
            {Object.entries(groups).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {!report.bytes ? (
        <Empty title="Нет сохранённых файлов" />
      ) : (
        <>
          <div className="chart-caption row">
            <strong>{bytes(report.bytes)}</strong>
            <span>Всего</span>
          </div>
          <ul className="distribution" aria-label="Распределение объёма">
            {rows.map((entry) => {
              const name = label(group, entry.name)
              const volume = bytes(entry.bytes)
              const share = pct(entry.bytes / report.bytes)
              return (
                <li key={entry.name}>
                  <div className="spread">
                    <span>
                      {name} <small className="muted">· {num(entry.objects)}</small>
                    </span>
                    <span className="row">
                      <strong>{volume}</strong>
                      <span className="muted">{share}</span>
                    </span>
                  </div>
                  <meter
                    aria-label={name}
                    value={entry.bytes}
                    max={report.bytes}
                    aria-valuetext={volume + ' · ' + share}
                  />
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
