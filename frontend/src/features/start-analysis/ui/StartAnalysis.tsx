import { useState, type FormEvent } from 'react'
import { Play } from 'lucide-react'
import { startRun, useListVersions } from '@/shared/api'
import { num } from '@/shared/lib'
import { Empty, Loading, Modal, Notice, notify } from '@/shared/ui'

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
  const eligible = data?.filter((v) => !v.archived_at && v.quality.valid > 0) ?? []
  const [selected, select] = useState(version)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<unknown>()
  const source = eligible.find((v) => v.id === selected) || (selected ? undefined : eligible[0])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source) return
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
            <button type="button" disabled={busy} onClick={onClose}>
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
