import { useId, useState } from 'react'
import {
  addTransfer,
  removeTransfer,
  replaceTransfer,
  type Transfer,
  type TransferInput,
  type Version,
} from '@/shared/api'
import { notify } from '@/shared/ui'
import { CatalogInputError, field, parseTransferAmount, transferParams } from '../model/fields'
import { useInvalidateVersions } from '../model/useInvalidateVersions'
import { DatasetForm } from './DatasetForm'

export function TransferDialog({
  version,
  transfer,
  remove,
  onClose,
  dirty,
  onSaved,
}: {
  version: Version
  transfer: Transfer | null
  remove: boolean
  onClose: () => void
  dirty: boolean
  onSaved: (id: string) => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const timeHintId = useId()
  const invalidateVersions = useInvalidateVersions()
  const action = remove ? 'Удалить перевод' : transfer ? 'Изменить перевод' : 'Добавить перевод'
  async function save(values: FormData) {
    const params = transferParams(dirty, confirmed)
    const input: TransferInput | undefined =
      remove && transfer
        ? undefined
        : {
            id: transfer?.id ?? field(values, 'id'),
            from: field(values, 'from'),
            to: field(values, 'to'),
            from_client: field(values, 'from_client'),
            to_client: field(values, 'to_client'),
            amount_minor: parseTransferAmount(field(values, 'amount_minor')),
            currency: field(values, 'currency').toUpperCase(),
            occurred_at: field(values, 'occurred_at'),
            device: field(values, 'device'),
            ip: field(values, 'ip'),
          }
    if (input) {
      if (!/^[A-Za-z0-9._-]{1,96}$/.test(input.id))
        throw new CatalogInputError(
          'Используйте буквы латиницы, цифры, точку, дефис или подчёркивание',
          'id',
        )
      const missing = (['from', 'to', 'from_client', 'to_client'] as const).find((key) => !input[key])
      if (missing) throw new CatalogInputError('Заполните обязательное поле', missing)
      if (
        !/T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(input.occurred_at) ||
        !Number.isFinite(Date.parse(input.occurred_at))
      )
        throw new CatalogInputError('Укажите дату и время с часовым поясом', 'occurred_at')
    }
    const result = input
      ? transfer
        ? await replaceTransfer(version.id, transfer.id, input, params)
        : await addTransfer(version.id, input, params)
      : await removeTransfer(version.id, transfer!.id, params)
    invalidateVersions()
    notify('Создана версия ' + result.revision)
    onSaved(result.id)
  }
  return (
    <DatasetForm
      title={action}
      submit={remove ? 'Удалить в новой версии' : 'Сохранить новую версию'}
      onClose={onClose}
      perform={save}
      danger={remove}
      wide={!remove}
      disabled={dirty && !confirmed}
    >
      <p className="muted small">Изменение сохранится в новой версии набора.</p>
      {remove ? (
        <p>
          Удалить перевод <strong>{transfer?.id}</strong> из новой версии?
        </p>
      ) : (
        <div className="fields">
          <label className="full">
            Идентификатор
            <input
              name="id"
              required
              readOnly={Boolean(transfer)}
              defaultValue={transfer?.id}
              maxLength={96}
              pattern={'[A-Za-z0-9._\\-]+'}
            />
          </label>
          <label>
            Счёт отправителя
            <input name="from" maxLength={128} required defaultValue={transfer?.from} />
          </label>
          <label>
            Счёт получателя
            <input name="to" maxLength={128} required defaultValue={transfer?.to} />
          </label>
          <label>
            Клиент отправителя
            <input name="from_client" maxLength={128} required defaultValue={transfer?.from_client} />
          </label>
          <label>
            Клиент получателя
            <input name="to_client" maxLength={128} required defaultValue={transfer?.to_client} />
          </label>
          <label>
            Сумма в минимальных единицах
            <input
              inputMode="numeric"
              name="amount_minor"
              required
              defaultValue={transfer?.amount_minor}
            />
          </label>
          <label>
            Валюта
            <input
              name="currency"
              maxLength={3}
              pattern="[A-Za-z]{3}"
              required
              defaultValue={transfer?.currency ?? 'RUB'}
            />
          </label>
          <div className="full">
            <label>
              Время с часовым поясом
              <input
                name="occurred_at"
                required
                aria-describedby={timeHintId}
                defaultValue={transfer?.occurred_at ?? new Date().toISOString()}
              />
            </label>
            <p className="hint" id={timeHintId}>
              ISO 8601, например <code>2026-01-15T12:00:00+03:00</code>
            </p>
          </div>
          <label>
            Устройство
            <input name="device" maxLength={128} defaultValue={transfer?.device} />
          </label>
          <label>
            IP-адрес
            <input name="ip" defaultValue={transfer?.ip} />
          </label>
        </div>
      )}
      {dirty && (
        <div className="catalog-warning catalog-warning-dirty">
          <label className="catalog-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Создать версию только из строк, прошедших проверку
          </label>
        </div>
      )}
    </DatasetForm>
  )
}
