import { lazy, Suspense, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Fingerprint,
  MoveRight,
  RefreshCw,
  Repeat2,
  Route,
  ScanEye,
  X,
} from 'lucide-react'
import { rules, signalCount, statuses } from '@/entities/alert'
import { useGetAlert, useListAlerts, type Alert, type User } from '@/shared/api'
import { amount, date, num, operationTime } from '@/shared/lib'
import { Select, Empty, Loading, Notice } from '@/shared/ui'
import { useAlertReview } from '../model/useAlertReview'
import './signals.css'

const EvidenceGraph = lazy(() => import('./EvidenceGraph'))
const color = { new: 'blue', review: 'warn', confirmed: 'bad', rejected: '' }
const icons = { cycle: Repeat2, transit: Route, shared: Fingerprint }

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
  return <span className={'tag ' + color[status]}>{statuses[status]}</span>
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
      <section className="panel pad signal-head stack">
        <div className="spread">
          <div className="row">
            <RuleName rule={a.rule} />
            <Status status={a.status} />
            <span className="muted small mono">#{a.id.slice(0, 8)}</span>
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
      <section className="panel">
        <div className="spread pad">
          <h2>Операции в сигнале</h2>
          <span className="muted small">Время указано для вашего часового пояса</span>
        </div>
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
                    <button className="link" aria-pressed={t.id === chosen} onClick={() => select(t.id)}>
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
      </section>
    </div>
  )
}

function Inbox({ run }: { run: string }) {
  const { data, error, refetch, isFetching } = useListAlerts(run ? { run_id: run } : undefined)
  const [text, search] = useState('')
  const [status, filterStatus] = useState('')
  const [rule, filterRule] = useState('')
  const [page, setPage] = useState(0)
  const q = text.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      data?.filter(
        (a) =>
          (!rule || a.rule === rule) &&
          (!status || a.status === status) &&
          (!q || [a.id, a.name, a.explanation, ...a.ids].some((s) => s.toLowerCase().includes(q))),
      ) || [],
    [data, rule, status, q],
  )
  const size = 20
  const last = Math.max(0, Math.ceil(filtered.length / size) - 1)
  const current = Math.min(page, last)
  const start = current * size
  return (
    <section className="panel">
      <div className="pad stack">
        <div className="spread">
          <div className="signal-list-title">
            <h2>{data ? signalCount(filtered.length) : 'Список сигналов'}</h2>
            <p className="hint">Совпадение с правилом требует проверки аналитика.</p>
          </div>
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
            <input
              type="search"
              placeholder="Набор, сигнал, ID перевода"
              value={text}
              onChange={(e) => {
                search(e.target.value)
                setPage(0)
              }}
            />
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
          <label>
            Статус сигнала
            <Select
              value={status}
              onChange={(e) => {
                filterStatus(e.target.value)
                setPage(0)
              }}
            >
              <option value="">Все статусы</option>
              {Object.entries(statuses).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>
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
                        <small className="mono">#{a.id.slice(0, 8)}</small>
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
              <div className="row">
                <button className="compact" disabled={!current} onClick={() => setPage(current - 1)}>
                  <ChevronLeft size={16} aria-hidden="true" />
                  Назад
                </button>
                <button
                  className="compact"
                  disabled={current === last}
                  onClick={() => setPage(current + 1)}
                >
                  Далее
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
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
