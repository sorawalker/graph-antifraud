import { useEffect, useState, type FormEvent } from 'react'
import { ArrowUpRight, CircleCheck, CircleX, Clock3, LoaderCircle, Play, RefreshCw } from 'lucide-react'
import { api, message, useData, type Schemas } from './api'
import { date, num, rules } from './format'
import { Empty, Loading, Modal, Notice, notify } from './ui'
import './analysis.css'

type Run = Schemas['Run']
const labels = { queued: 'В очереди', running: 'Выполняется', done: 'Завершён', failed: 'Ошибка' }
const styles = { queued: 'warn', running: 'blue', done: 'good', failed: 'bad' }
const icons = { queued: Clock3, running: LoaderCircle, done: CircleCheck, failed: CircleX }

function NewRun({ version, onCreated }: { version: string; onCreated: () => void }) {
  const { data, error, reload } = useData<Schemas['Version'][]>('/versions')
  const eligible = data?.filter((v) => !v.archived_at && v.quality.valid > 0) ?? []
  const [selected, select] = useState(version)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const source = eligible.find((v) => v.id === selected) || (selected ? undefined : eligible[0])
  const close = () => {
    location.hash = '/runs'
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setProblem('')
    try {
      await api('/versions/' + source.id + '/runs', 'POST', {
        window_minutes: Number(form.get('window')),
        tolerance_percent: Number(form.get('tolerance')),
        min_clients: Number(form.get('clients')),
      })
      notify('Задание добавлено в очередь')
      onCreated()
      close()
    } catch (e) {
      setProblem(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Новый анализ" onClose={close} busy={busy}>
      {error ? (
        <Notice error={error} retry={reload} />
      ) : !data ? (
        <Loading />
      ) : !eligible.length ? (
        <Empty title="Нет доступных наборов">
          <p>Для запуска нужен набор вне архива хотя бы с одним корректным переводом.</p>
          <a className="button primary" href="#/catalog/import">
            Импортировать набор
          </a>
        </Empty>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            Набор данных
            <select value={source?.id || ''} onChange={(e) => select(e.target.value)} required>
              {!source && <option value="">Выберите доступную версию</option>}
              {eligible.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · v{v.revision} · {v.id.slice(0, 6)}
                </option>
              ))}
            </select>
            {source && (
              <small className="muted">
                Пройдут анализ {num(source.quality.valid)} из {num(source.quality.total)} операций
              </small>
            )}
          </label>
          <label>
            Временное окно, мин
            <input name="window" type="number" defaultValue={60} min={1} max={1440} required />
            <small className="muted">Интервал между первым и последним переводом схемы.</small>
          </label>
          <label>
            Отклонение сумм при транзите, %
            <input name="tolerance" type="number" defaultValue={5} min={0} max={50} required />
            <small className="muted">Максимальная разница соседних сумм относительно предыдущей.</small>
          </label>
          <label>
            Минимум клиентов с общим признаком
            <input name="clients" type="number" defaultValue={3} min={3} max={20} required />
            <small className="muted">Общее устройство либо общий IP и счёт получателя.</small>
          </label>
          <Notice error={problem} />
          <div className="actions">
            <button type="button" disabled={busy} onClick={close}>
              Отмена
            </button>
            <button className="primary" disabled={!source || busy}>
              <Play size={16} />
              Запустить анализ
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

const plurals = new Intl.PluralRules('ru')
export function signalCount(n: number) {
  const form = plurals.select(n)
  return num(n) + ' ' + (form === 'one' ? 'сигнал' : form === 'few' ? 'сигнала' : 'сигналов')
}
export function RunStatus({ status }: { status: Run['status'] }) {
  const Icon = icons[status]
  return (
    <span className={'tag ' + styles[status]}>
      <Icon size={14} className={status === 'running' ? 'spin' : ''} />
      {labels[status]}
    </span>
  )
}
function duration(start: string, end: string | null) {
  if (!end) return '—'
  return num((Date.parse(end) - Date.parse(start)) / 1000, 3) + ' с'
}
function Execution({ run: r }: { run: Run }) {
  return (
    <tr>
      <td>
        <a href={'#/catalog/' + r.version_id}>
          {r.name} · v{r.revision}
        </a>
        <small>
          {date(r.created_at)} · {r.user}
        </small>
      </td>
      <td>
        <RunStatus status={r.status} />
        {r.error && <small className="run-error">{r.error}</small>}
      </td>
      <td>
        {r.params.window_minutes} мин · {r.params.tolerance_percent} % · от {r.params.min_clients} чел.
        <small>Правила {r.rule_version}</small>
      </td>
      <td>
        {duration(r.created_at, r.finished_at)}
        <small>Ожидание {duration(r.created_at, r.started_at)}</small>
        {r.timings && (
          <details>
            <summary>По правилам</summary>
            {(Object.keys(rules) as Schemas['Rule'][]).map((key) => (
              <small key={key}>
                {rules[key]} · {num(r.timings![key] / 1000)} мс
              </small>
            ))}
          </details>
        )}
      </td>
      <td>
        {r.status === 'done' ? (
          <a className="nowrap" href={'#/signals?run=' + r.id}>
            {signalCount(r.alert_count)} <ArrowUpRight size={15} />
          </a>
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
}

export default function Runs({
  user,
  showForm,
  version,
}: {
  user: Schemas['User']
  showForm: boolean
  version: string
}) {
  const { data, error, loading, reload } = useData<Run[]>('/runs')
  const [filter, setFilter] = useState('')
  useEffect(() => {
    if (loading || !data?.some((r) => r.status === 'running' || r.status === 'queued')) return
    const timer = setTimeout(reload, 1500)
    return () => clearTimeout(timer)
  }, [data, loading, reload])
  const visible = data?.filter((r) => !filter || r.status === filter)
  return (
    <section className="panel">
      <div className="spread pad">
        <div>
          <h2>История запусков</h2>
          <p className="hint">Активные задания обновляются автоматически.</p>
        </div>
        <div className="row">
          <select
            className="auto"
            aria-label="Статус запуска"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Все статусы</option>
            {Object.entries(labels).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
          <button
            className="icon-only"
            title="Обновить список"
            aria-label="Обновить список"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw size={17} />
          </button>
          {user.role !== 'auditor' && (
            <a href="#/runs/new" className="button primary">
              <Play size={16} />
              Новый анализ
            </a>
          )}
        </div>
      </div>
      {error ? (
        <div className="pad">
          <Notice error={error} retry={reload} />
        </div>
      ) : !visible ? (
        <Loading />
      ) : !visible.length ? (
        <Empty title={filter ? 'Нет запусков с таким статусом' : 'Здесь появятся результаты анализа'}>
          {!filter && <p>Для проверки трёх схем выберите набор данных и задайте параметры анализа.</p>}
        </Empty>
      ) : (
        <div className="table-scroll">
          <table className="run-table">
            <thead>
              <tr>
                <th>Набор и инициатор</th>
                <th>Статус</th>
                <th>Окно · допуск · клиенты</th>
                <th>Время задания</th>
                <th>Результат</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <Execution key={r.id} run={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {showForm && user.role !== 'auditor' && (
        <NewRun
          key={version}
          version={version}
          onCreated={() => {
            setFilter('')
            reload()
          }}
        />
      )}
    </section>
  )
}
