import { lazy, Suspense, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Fingerprint,
  MoveRight,
  RefreshCw,
  Repeat2,
  Route,
  ScanEye,
  Search,
  X,
} from 'lucide-react'
import { rules, signalCount, statuses } from '@/entities/alert'
import { useGetAlert, useListAlerts, type Alert, type User } from '@/shared/api'
import { amount, date, num, operationTime } from '@/shared/lib'
import { Select, Empty, Loading, Notice, Pager } from '@/shared/ui'
import { useAlertReview } from '../model/useAlertReview'
import './signals.css'

const EvidenceGraph = lazy(() => import('./EvidenceGraph'))
const color = { new: 'info', review: 'warn', confirmed: 'good', rejected: '' }
const icons = { cycle: Repeat2, transit: Route, shared: Fingerprint }
const statusFilters = ['', 'new', 'review', 'confirmed', 'rejected'] as const

function RuleName({ rule }: { rule: Alert['rule'] }) {
  const Icon = icons[rule]
  return (
    <span className="signal-ref">
      <Icon size={17} aria-hidden="true" />
      <strong>{rules[rule]}</strong>
    </span>
  )
}
function Status({ status }: { status: Alert['status'] }) {
  return <span className={'tag signal-status ' + color[status]}>{statuses[status]}</span>
}
function Investigation({ id, canEdit }: { id: string; canEdit: boolean }) {
  const { data, error, refetch, isFetching } = useGetAlert(id)
  const [selected, select] = useState<string>()
  const { decide, busy, problem, clearProblem } = useAlertReview(id, refetch)
  if (error) return <Notice error={error} retry={() => refetch()} />
  if (!data) return <Loading variant="investigation">Загружаем сигнал и операции…</Loading>
  const { alert: a, evidence } = data
  const disabled = busy || isFetching
  const chosen = selected ?? evidence[0]?.id ?? ''
  return (
    <div className="stack">
      <section className="panel pad signal-head stack" aria-label="Основание и статус сигнала">
        <div className="spread">
          <div className="row">
            <h2>
              <RuleName rule={a.rule} />
            </h2>
            <Status status={a.status} />
            <span className="muted small mono" title={a.id}>
              #{a.id.slice(0, 8)}
            </span>
          </div>
          {canEdit && (
            <div className="actions">
              {a.status === 'new' && (
                <button className="primary" disabled={disabled} onClick={() => decide('review')}>
                  <ScanEye size={16} aria-hidden="true" />
                  Взять на проверку
                </button>
              )}
              {a.status === 'review' && (
                <>
                  <button disabled={disabled} onClick={() => decide('rejected')}>
                    <X size={16} aria-hidden="true" />
                    Отклонить
                  </button>
                  <button className="primary" disabled={disabled} onClick={() => decide('confirmed')}>
                    <Check size={16} aria-hidden="true" />
                    Подтвердить
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="signal-info">
          <p>{a.explanation}</p>
          <div className="row muted small">
            <a href={'#/catalog/' + a.version_id}>
              {a.name} · v{a.revision}
            </a>
            <span>Запуск {date(a.created_at)}</span>
            <a href={'#/signals?run=' + a.run_id}>
              Все сигналы запуска <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
          {a.status === 'review' && canEdit && (
            <small className="muted">
              Решение сохранится в журнале. После подтверждения или отклонения статус изменить нельзя.
            </small>
          )}
        </div>
        <Notice
          error={problem}
          retry={() => {
            clearProblem()
            void refetch()
          }}
        />
      </section>
      <Suspense fallback={<Loading variant="graph">Загружаем граф доказательств…</Loading>}>
        <EvidenceGraph
          rule={a.rule}
          sharedBy={a.shared_by}
          transfers={evidence}
          selected={chosen}
          onSelect={select}
        />
      </Suspense>
      <section className="panel" aria-labelledby="evidence-operations">
        <div className="spread evidence-heading">
          <div className="row">
            <h2 id="evidence-operations">Операции в сигнале</h2>
            <span className="tag">{num(evidence.length)}</span>
          </div>
          {evidence.length > 0 && <span className="muted small">Местное время</span>}
        </div>
        {evidence.length ? (
          <div className="table-scroll">
            <table className="signal-evidence records" role="table" aria-label="Операции в сигнале">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Операция
                  </th>
                  <th scope="col" role="columnheader">
                    Время
                  </th>
                  <th scope="col" role="columnheader">
                    Отправитель
                  </th>
                  <th scope="col" role="columnheader">
                    Получатель
                  </th>
                  <th scope="col" role="columnheader" className="right">
                    Сумма
                  </th>
                  <th scope="col" role="columnheader">
                    Устройство и IP
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {evidence.map((t) => (
                  <tr
                    role="row"
                    key={t.id}
                    className={t.id === chosen ? 'selected' : ''}
                    onClick={() => select(t.id)}
                  >
                    <td role="cell" data-label="Операция">
                      <button
                        className="link"
                        aria-pressed={t.id === chosen}
                        onClick={() => select(t.id)}
                      >
                        {t.id}
                      </button>
                    </td>
                    <td role="cell" data-label="Время">
                      {operationTime(t.occurred_at)}
                    </td>
                    <td role="cell" data-label="Отправитель">
                      {t.from}
                      <small>{t.from_client}</small>
                    </td>
                    <td role="cell" data-label="Получатель">
                      {t.to}
                      <small>{t.to_client}</small>
                    </td>
                    <td role="cell" className="right" data-label="Сумма">
                      <strong>{amount(t.amount_minor, t.currency)}</strong>
                    </td>
                    <td role="cell" data-label="Устройство и IP">
                      {t.device || 'Устройство не указано'}
                      <small>{t.ip || 'IP не указан'}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Нет операций в сигнале" />
        )}
      </section>
    </div>
  )
}

function Inbox({ run }: { run: string }) {
  const { data, error, refetch, isFetching } = useListAlerts(run ? { run_id: run } : undefined)
  const [text, search] = useState('')
  const [status, filterStatus] = useState<Alert['status'] | ''>('')
  const [rule, filterRule] = useState('')
  const [page, setPage] = useState(0)
  const q = text.trim().toLowerCase().replace(/^#/, '')
  const matches = useMemo(
    () =>
      data?.filter(
        (a) =>
          (!rule || a.rule === rule) &&
          (!q || [a.id, a.name, a.explanation, ...a.ids].some((s) => s.toLowerCase().includes(q))),
      ) || [],
    [data, rule, q],
  )
  const counts = { new: 0, review: 0, confirmed: 0, rejected: 0 }
  for (const alert of matches) counts[alert.status]++
  const filtered = status ? matches.filter((alert) => alert.status === status) : matches
  const size = 20
  const last = Math.max(0, Math.ceil(filtered.length / size) - 1)
  const current = Math.min(page, last)
  const start = current * size
  return (
    <section className="panel signal-inbox" aria-label="Очередь сигналов">
      <div className="signal-inbox__header">
        <div className="spread signal-inbox__title">
          <h2 aria-live="polite">{data ? signalCount(filtered.length) : 'Список сигналов'}</h2>
          <div className="row">
            {run && (
              <a href="#/signals" className="button compact">
                Все запуски <X size={14} aria-hidden="true" />
              </a>
            )}
            <button
              className="icon-only"
              title="Обновить список"
              aria-label="Обновить список"
              disabled={isFetching}
              onClick={() => refetch()}
            >
              <RefreshCw size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
        {run && data?.length ? (
          <div className="row small muted">
            Выбран запуск {date(data[0].created_at)} · {data[0].name} · v{data[0].revision}
          </div>
        ) : null}
        <div className="signal-filters">
          <label>
            Поиск по сигналам
            <span className="signal-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                placeholder="Набор, сигнал, ID перевода"
                value={text}
                onChange={(e) => {
                  search(e.target.value)
                  setPage(0)
                }}
              />
            </span>
          </label>
          <label>
            Правило
            <Select
              value={rule}
              onChange={(e) => {
                filterRule(e.target.value)
                setPage(0)
              }}
            >
              <option value="">Все правила</option>
              {Object.entries(rules).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>
      {data && data.length > 0 && (
        <div className="signal-status-filters" role="group" aria-label="Статус сигнала">
          {statusFilters.map((value) => (
            <button
              type="button"
              key={value}
              className="ghost compact"
              aria-pressed={status === value}
              onClick={() => {
                filterStatus(value)
                setPage(0)
              }}
            >
              {value ? statuses[value] : 'Все'}{' '}
              <span>{num(value ? counts[value] : matches.length)}</span>
            </button>
          ))}
        </div>
      )}
      {error ? (
        <div className="pad">
          <Notice error={error} retry={() => refetch()} />
        </div>
      ) : !data ? (
        <Loading>Загружаем сигналы…</Loading>
      ) : !filtered.length ? (
        <Empty title={data.length ? 'Совпадений нет' : 'Сигналов пока нет'}>
          {data.length ? (
            <button
              onClick={() => {
                search('')
                filterRule('')
                filterStatus('')
                setPage(0)
              }}
            >
              Сбросить фильтры
            </button>
          ) : (
            <a href="#/runs">
              История запусков <MoveRight size={16} aria-hidden="true" />
            </a>
          )}
        </Empty>
      ) : (
        <>
          <div className="table-scroll">
            <table className="signals records" role="table" aria-label="Список сигналов">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Правило и сигнал
                  </th>
                  <th scope="col" role="columnheader">
                    Основание
                  </th>
                  <th scope="col" role="columnheader">
                    Набор данных
                  </th>
                  <th scope="col" role="columnheader">
                    Статус
                  </th>
                  <th scope="col" role="columnheader">
                    Проверка
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {filtered.slice(start, start + size).map((a) => {
                  const href = '#/signals/' + a.id + (run ? '?run=' + encodeURIComponent(run) : '')
                  return (
                    <tr key={a.id} role="row">
                      <td role="cell" className="record-wide" data-label="Правило и сигнал">
                        <a href={href}>
                          <RuleName rule={a.rule} />
                        </a>
                        <small className="mono" title={a.id}>
                          #{a.id.slice(0, 8)}
                        </small>
                      </td>
                      <td role="cell" className="record-wide" data-label="Основание">
                        {a.explanation}
                      </td>
                      <td role="cell" data-label="Набор данных">
                        {a.name} · v{a.revision}
                        <small>{date(a.created_at)}</small>
                      </td>
                      <td role="cell" data-label="Статус">
                        <Status status={a.status} />
                      </td>
                      <td role="cell" data-label="Проверка">
                        <a href={href} className="link">
                          Открыть
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </a>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {last > 0 && (
            <div className="pager">
              <span>
                {num(start + 1)}–{num(Math.min(start + size, filtered.length))} из {num(filtered.length)}
              </span>
              <Pager page={current} count={filtered.length} size={size} onPage={setPage} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default function Signals({ user, id, run }: { user: User; id?: string; run: string }) {
  return id ? (
    <Investigation id={id} canEdit={user.role !== 'auditor'} key={id} />
  ) : (
    <Inbox run={run} key={run} />
  )
}
