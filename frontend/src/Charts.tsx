import { useId, useState } from 'react'
import type { Schemas } from './api'
import { date, bytes, pct, num, categories, kinds } from './format'
import { Empty } from './ui'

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
const palette = ['#3156da', '#1aab98', '#f7a444', '#8d6fe0', '#397f9a', '#db6798']
type Group = keyof typeof groups
type Metric = keyof typeof metrics
type Report = Schemas['EcologyReport']

export function estimateText(n: number) {
  return n.toLocaleString('ru-RU', { maximumSignificantDigits: 5 })
}

export function HistoryChart({ history }: { history: Schemas['Snapshot'][] }) {
  const [metric, setMetric] = useState<Metric>('bytes')
  const [focus, setFocus] = useState<number>()
  const gradient = useId()
  const points = history.map((item) => item[metric])
  const max = Math.max(
    metric === 'score' ? 100 : metric === 'bytes' ? 1 : 0.01,
    ...points.map((v) => v ?? 0),
  )
  const width = Math.max(1, history.length - 1)
  const index = Math.min(focus ?? width, history.length - 1)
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
  return (
    <section className="panel pad">
      <div className="spread">
        <h2>Динамика</h2>
        <select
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
        </select>
      </div>
      {!history.length ? (
        <Empty title="История появится после импорта" />
      ) : (
        <>
          <div className="chart-caption row">
            <strong>{caption(points[index])}</strong>
            <span>
              Снимок {index + 1} · {date(history[index].created_at)}
            </span>
          </div>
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
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="#406beb" stopOpacity=".22" />
                  <stop offset="1" stopColor="#406beb" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {points.length > 1 && !points.includes(null) && (
                <path d={path + 'L100 100 L0 100 Z'} fill={'url(#' + gradient + ')'} />
              )}
              <path
                stroke="#3156da"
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
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Дата и время</th>
                    <th>{metrics[metric]}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item, i) => (
                    <tr key={item.id}>
                      <td>{i + 1}</td>
                      <td>{date(item.created_at)}</td>
                      <td>{caption(points[i])}</td>
                    </tr>
                  ))}
                </tbody>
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

export function BreakdownChart({ report }: { report: Report }) {
  const [group, setGroup] = useState<Group>('by_category')
  const rows = [...report[group]].sort((a, b) => b.bytes - a.bytes)
  let offset = 0
  const segments = rows.map(({ bytes: b }, i) => {
    const left = offset
    offset += report.bytes ? (100 * b) / report.bytes : 0
    return palette[i % palette.length] + ' ' + left + '% ' + offset + '%'
  })
  return (
    <section className="panel pad">
      <div className="spread">
        <h2>Объём данных</h2>
        <select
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
        </select>
      </div>
      {!report.bytes ? (
        <Empty title="Нет сохранённых файлов" />
      ) : (
        <div className="distribution">
          <div className="donut" style={{ background: 'conic-gradient(' + segments.join(',') + ')' }}>
            <strong>{bytes(report.bytes)}</strong>
            <small>Всего</small>
          </div>
          <div className="legend">
            {rows.map((entry, i) => (
              <div className="legend-entry" key={entry.name}>
                <span className="legend-swatch" style={{ background: palette[i % palette.length] }} />
                <span>
                  {label(group, entry.name)} <small>· {entry.objects}</small>
                </span>
                <strong>{bytes(entry.bytes)}</strong>
                <span className="muted">{pct(entry.bytes / report.bytes)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
