import { useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { categories } from '@/entities/dataset'
import { updateSettings, type Settings } from '@/shared/api'
import { Notice, notify } from '@/shared/ui'
import './settings.css'

export function SettingsForm({
  initial,
  editable,
  refreshing,
  refresh,
}: {
  initial: Settings
  editable: boolean
  refreshing: boolean
  refresh: () => void
}) {
  const [saved, setSaved] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const policy = saved.policies.map(({ id }) => ({
      id,
      archive_days: Number(fields.get(`${id}-archive`)),
      delete_days: Number(fields.get(`${id}-delete`)),
    }))
    if (policy.some((row) => row.delete_days < row.archive_days)) {
      setError('Срок хранения должен быть не короче срока до архивации для каждой категории')
      return
    }
    const input: Settings = {
      dark_days: Number(fields.get('dark_days')),
      rub_per_gb: Number(fields.get('rub_per_gb')),
      kwh_per_gb: Number(fields.get('kwh_per_gb')),
      policies: policy,
    }
    setError(null)
    setSaving(true)
    try {
      setSaved(await updateSettings(input))
      refresh()
      notify('Правила хранения сохранены')
    } catch (error) {
      setError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="stack settings-form wrap-anywhere" onSubmit={(event) => void save(event)}>
      <fieldset
        className="stack settings-fieldset"
        disabled={!editable || saving || refreshing}
        key={JSON.stringify(saved)}
      >
        <section className="panel pad stack">
          <div>
            <h2>Сроки по категориям</h2>
            <p className="muted small section-description">
              Срок хранения должен быть не короче срока до архивации.
            </p>
          </div>
          <div className="table-scroll">
            <table className="records settings-rules" role="table" aria-label="Сроки по категориям">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Категория данных
                  </th>
                  <th scope="col" role="columnheader">
                    До архивации, дней
                  </th>
                  <th scope="col" role="columnheader">
                    Срок хранения, дней
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {saved.policies.map((row) => (
                  <tr key={row.id} role="row">
                    <th scope="row" role="rowheader" className="record-wide">
                      {categories[row.id]}
                    </th>
                    <td role="cell" data-label="До архивации, дней">
                      <input
                        type="number"
                        name={`${row.id}-archive`}
                        aria-describedby="archive-help"
                        aria-label={`${categories[row.id]}, до архивации, дней`}
                        min="1"
                        max="36500"
                        required
                        defaultValue={row.archive_days}
                      />
                    </td>
                    <td role="cell" data-label="Срок хранения, дней">
                      <input
                        type="number"
                        name={`${row.id}-delete`}
                        aria-describedby="delete-help"
                        aria-label={`${categories[row.id]}, срок хранения, дней`}
                        min="1"
                        max="36500"
                        required
                        defaultValue={row.delete_days}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="settings-notes small muted">
            <p id="archive-help">
              <strong>Архивация</strong> происходит автоматически после указанного числа дней без
              обращения к версии.
            </p>
            <p id="delete-help">
              <strong>Срок хранения</strong> отсчитывается с создания версии. Решение об удалении
              принимает администратор.
            </p>
          </div>
        </section>
        <section className="panel pad stack">
          <div>
            <h2>Параметры оценки</h2>
            <p className="muted small section-description">
              Применяются при расчёте отчёта об экологии данных.
            </p>
          </div>
          <div className="settings-parameters">
            <label>
              Порог неактивности, дней
              <input
                type="number"
                name="dark_days"
                min="1"
                max="36500"
                required
                defaultValue={saved.dark_days}
              />
            </label>
            <label>
              Тариф, ₽/ГБ в месяц
              <input
                type="number"
                name="rub_per_gb"
                min="0"
                max="1000000000"
                step="any"
                required
                defaultValue={saved.rub_per_gb}
              />
            </label>
            <label>
              Расход энергии, кВт·ч/ГБ в месяц
              <input
                type="number"
                name="kwh_per_gb"
                min="0"
                max="1000000000"
                step="any"
                required
                defaultValue={saved.kwh_per_gb}
              />
            </label>
          </div>
        </section>
        <Notice error={error} />
        {editable && (
          <div className="actions">
            <button type="submit" className="primary">
              <Save size={16} aria-hidden="true" />
              {saving ? 'Сохраняем…' : 'Сохранить правила'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}
