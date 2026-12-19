import { lazy, Suspense, useState } from 'react'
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
import { api, message, useData, type Schemas } from './api'
import { date, operationTime, amount, rules, statuses, num } from './format'
import { Empty, Loading, Notice, notify } from './ui'
import { signalCount } from './Runs'
import './analysis.css'

const EvidenceGraph = lazy(() => import('./EvidenceGraph'))
type Alert = Schemas['Alert']
type AlertRecord = { alert: Alert; evidence: Schemas['Transfer'][] }
const color = { new: 'blue', review: 'warn', confirmed: 'bad', rejected: '' }
const icons = { cycle: Repeat2, transit: Route, shared: Fingerprint }

export function RuleName({ rule }: { rule: Alert['rule'] }) {
  const Icon = icons[rule]
  return (
    <span className="signal-ref">
      <Icon size={17} />
      <strong>{rules[rule]}</strong>
    </span>
  )
}
function Status({ status }: { status: Alert['status'] }) {
  return <span className={'tag ' + color[status]}>{statuses[status]}</span>
}
function Investigation({ id, canEdit }: { id: string; canEdit: boolean }) {
  const { data, error, reload, loading } = useData<AlertRecord>('/alerts/' + encodeURIComponent(id))
  const [selected, select] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function decide(status: Schemas['AlertDecision']['status']) {
    setBusy(true)
    setProblem('')
    try {
      await api('/alerts/' + id, 'PATCH', { status })
      notify('Статус изменён · ' + statuses[status])
      reload()
    } catch (e) {
      setProblem(message(e))
    } finally {
      setBusy(false)
    }
  }
  if (error) return <Notice error={error} retry={reload} />
  if (!data) return <Loading />
  const { alert: a, evidence } = data
  const disabled = busy || loading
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
                  <ScanEye size={16} />
                  Взять на проверку
                </button>
              )}
              {a.status === 'review' && (
                <>
                  <button disabled={disabled} onClick={() => decide('rejected')}>
                    <X size={16} />
                    Отклонить
                  </button>
                  <button className="primary" disabled={disabled} onClick={() => decide('confirmed')}>
                    <Check size={16} />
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
              Все сигналы запуска <ArrowUpRight size={14} />
            </a>
          </div>
          {a.status === 'review' && canEdit && (
            <small className="muted">
              Решение по сигналу фиксируется в журнале. Изменить его после подтверждения или отклонения
              нельзя.
            </small>
          )}
        </div>
        <Notice
          error={problem}
          retry={() => {
            setProblem('')
            reload()
          }}
        />
      </section>
      <Suspense fallback={<Loading />}>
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
          <table className="signal-evidence">
            <thead>
              <tr>
                <th>Операция</th>
                <th>Время</th>
                <th>Отправитель</th>
                <th>Получатель</th>
                <th className="right">Сумма</th>
                <th>Устройство и IP</th>
              </tr>
            </thead>
            <tbody>
              {evidence.map((t) => (
                <tr
                  key={t.id}
                  className={t.id === chosen ? 'selected' : ''}
                  onClick={() => select(t.id)}
                >
                  <td>
                    <button className="link" aria-pressed={t.id === chosen} onClick={() => select(t.id)}>
                      {t.id}
                    </button>
                  </td>
                  <td>{operationTime(t.occurred_at)}</td>
                  <td>
                    {t.from}
                    <small>{t.from_client}</small>
                  </td>
                  <td>
                    {t.to}
                    <small>{t.to_client}</small>
                  </td>
                  <td className="right">
                    <strong>{amount(t.amount_minor, t.currency)}</strong>
                  </td>
                  <td>
                    {t.device || '—'}
                    <small>{t.ip || '—'}</small>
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
  const { data, error, reload, loading } = useData<Alert[]>(
    run ? '/alerts?run_id=' + encodeURIComponent(run) : '/alerts',
  )
  const [text, search] = useState('')
  const [status, filterStatus] = useState('')
  const [rule, filterRule] = useState('')
  const [page, setPage] = useState(0)
  const q = text.trim().toLowerCase()
  const filtered =
    data?.filter(
      (a) =>
        (!rule || a.rule === rule) &&
        (!status || a.status === status) &&
        (!q || [a.id, a.name, a.explanation, ...a.ids].some((s) => s.toLowerCase().includes(q))),
    ) || []
  const size = 20
  const last = Math.max(0, Math.ceil(filtered.length / size) - 1)
  const current = Math.min(page, last)
  const start = current * size
  return (
    <section className="panel">
      <div className="pad stack">
        <div className="spread">
          <div>
            <h2>{data ? signalCount(filtered.length) : 'Список сигналов'}</h2>
            <p className="hint">Совпадение с правилом требует проверки аналитика.</p>
          </div>
          <div className="row">
            {run && (
              <a href="#/signals" className="button compact">
                Все запуски <X size={14} />
              </a>
            )}
            <button
              className="icon-only"
              title="Обновить список"
              aria-label="Обновить список"
              disabled={loading}
              onClick={reload}
            >
              <RefreshCw size={17} />
            </button>
          </div>
        </div>
        {run && data?.length ? (
          <div className="row small muted">
            Выбран запуск {date(data[0].created_at)} · {data[0].name} · v{data[0].revision}
          </div>
        ) : null}
        <div className="row">
          <input
            className="signal-search"
            type="search"
            aria-label="Поиск по сигналам"
            placeholder="Набор, сигнал или ID перевода"
            value={text}
            onChange={(e) => {
              search(e.target.value)
              setPage(0)
            }}
          />
          <select
            aria-label="Правило"
            className="auto"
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
          </select>
          <select
            aria-label="Статус сигнала"
            className="auto"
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
          </select>
        </div>
      </div>
      {error ? (
        <div className="pad">
          <Notice error={error} retry={reload} />
        </div>
      ) : !data ? (
        <Loading />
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
              История запусков <MoveRight size={16} />
            </a>
          )}
        </Empty>
      ) : (
        <>
          <div className="table-scroll">
            <table className="signals">
              <thead>
                <tr>
                  <th>Правило и сигнал</th>
                  <th>Основание</th>
                  <th>Набор данных</th>
                  <th>Статус</th>
                  <th>Проверка</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(start, start + size).map((a) => {
                  const href = '#/signals/' + a.id + (run ? '?run=' + encodeURIComponent(run) : '')
                  return (
                    <tr key={a.id}>
                      <td>
                        <a href={href}>
                          <RuleName rule={a.rule} />
                        </a>
                        <small className="mono">#{a.id.slice(0, 8)}</small>
                      </td>
                      <td>{a.explanation}</td>
                      <td>
                        {a.name} · v{a.revision}
                        <small>{date(a.created_at)}</small>
                      </td>
                      <td>
                        <Status status={a.status} />
                      </td>
                      <td>
                        <a href={href} className="link">
                          Открыть <ArrowUpRight size={15} />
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
                  <ChevronLeft size={16} />
                  Назад
                </button>
                <button
                  className="compact"
                  disabled={current === last}
                  onClick={() => setPage(current + 1)}
                >
                  Далее
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default function Signals({ user, id, run }: { user: Schemas['User']; id?: string; run: string }) {
  return id ? (
    <Investigation id={id} canEdit={user.role !== 'auditor'} key={id} />
  ) : (
    <Inbox run={run} key={run} />
  )
}
