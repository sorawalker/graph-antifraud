import { useId, useState, type FormEvent } from 'react'
import { Play } from 'lucide-react'
import { startRun, useListVersions } from '@/shared/api'
import { num } from '@/shared/lib'
import { Select, Empty, Loading, Modal, Notice, notify } from '@/shared/ui'
import './start-analysis.css'

export function StartAnalysis({
  version,
  onCreated,
  onClose,
}: {
  version: string
  onCreated: () => void
  onClose: () => void
}) {
  const { data, error, refetch } = useListVersions()
  const fieldId = useId()
  const eligible = data?.filter((v) => !v.archived_at && v.quality.valid > 0) ?? []
  const [selected, select] = useState(version)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<unknown>()
  const source = eligible.find((v) => v.id === selected) || (selected ? undefined : eligible[0])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source || busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setProblem(undefined)
    try {
      await startRun(source.id, {
        window_minutes: Number(form.get('window')),
        tolerance_percent: Number(form.get('tolerance')),
        min_clients: Number(form.get('clients')),
      })
      notify('Задание добавлено в очередь')
      onCreated()
      onClose()
    } catch (e) {
      setProblem(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Новый анализ" onClose={onClose} busy={busy}>
      {error ? (
        <Notice error={error} retry={() => refetch()} />
      ) : !data ? (
        <Loading variant="form">Загружаем версии наборов…</Loading>
      ) : !eligible.length ? (
        <Empty title="Нет доступных наборов">
          <p>Для запуска нужен набор вне архива хотя бы с одним корректным переводом.</p>
          <a className="button primary" href="#/catalog/import">
            Импортировать набор
          </a>
        </Empty>
      ) : (
        <form onSubmit={submit} className="stack">
          <div className="analysis-field">
            <label htmlFor={fieldId + '-source'}>Набор данных</label>
            <Select
              id={fieldId + '-source'}
              aria-describedby={source ? fieldId + '-source-help' : undefined}
              value={source?.id || ''}
              onChange={(e) => select(e.target.value)}
              required
            >
              {!source && <option value="">Выберите доступную версию</option>}
              {eligible.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · v{v.revision} · {v.id.slice(0, 6)}
                </option>
              ))}
            </Select>
            {source && (
              <small className="muted" id={fieldId + '-source-help'}>
                Для анализа доступны {num(source.quality.valid)} из {num(source.quality.total)} операций.
              </small>
            )}
          </div>
          <div className="analysis-field">
            <label htmlFor={fieldId + '-window'}>Временное окно, мин</label>
            <input
              id={fieldId + '-window'}
              aria-describedby={fieldId + '-window-help'}
              name="window"
              type="number"
              defaultValue={60}
              min={1}
              max={1440}
              required
            />
            <small className="muted" id={fieldId + '-window-help'}>
              До 1440 минут между первым и последним переводом схемы.
            </small>
          </div>
          <div className="analysis-field">
            <label htmlFor={fieldId + '-tolerance'}>Отклонение сумм при транзите, %</label>
            <input
              id={fieldId + '-tolerance'}
              aria-describedby={fieldId + '-tolerance-help'}
              name="tolerance"
              type="number"
              defaultValue={5}
              min={0}
              max={50}
              required
            />
            <small className="muted" id={fieldId + '-tolerance-help'}>
              Допуск от 0 до 50 % относительно суммы предыдущего перевода.
            </small>
          </div>
          <div className="analysis-field">
            <label htmlFor={fieldId + '-clients'}>Минимум клиентов с общим признаком</label>
            <input
              id={fieldId + '-clients'}
              aria-describedby={fieldId + '-clients-help'}
              name="clients"
              type="number"
              defaultValue={3}
              min={3}
              max={20}
              required
            />
            <small className="muted" id={fieldId + '-clients-help'}>
              От 3 до 20 клиентов с общим устройством либо общими IP и счётом получателя.
            </small>
          </div>
          <Notice error={problem} />
          <div className="actions">
            <button type="button" disabled={busy} onClick={onClose}>
              Отмена
            </button>
            <button className="primary" disabled={!source || busy}>
              <Play size={16} aria-hidden="true" />
              Запустить анализ
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
