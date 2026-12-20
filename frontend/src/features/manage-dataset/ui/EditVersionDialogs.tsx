import { useState } from 'react'
import {
  deleteVersion,
  setVersionArchived,
  updateVersionMetadata,
  type Metadata,
  type Version,
} from '@/shared/api'
import { notify } from '@/shared/ui'
import { CatalogInputError, field } from '../model/fields'
import { useInvalidateVersions } from '../model/useInvalidateVersions'
import { DatasetForm, MetadataFields } from './DatasetForm'

export function MetadataDialog({ version, onClose }: { version: Version; onClose: () => void }) {
  const invalidateVersions = useInvalidateVersions()
  async function save(values: FormData) {
    const name = field(values, 'name')
    const department = field(values, 'department')
    if (!name || !department)
      throw new CatalogInputError('Укажите название и подразделение', name ? 'department' : 'name')
    await updateVersionMetadata(version.id, {
      name,
      department,
      category: field(values, 'category') as Metadata['category'],
    })
    notify('Метаданные сохранены')
    invalidateVersions()
    onClose()
  }
  return (
    <DatasetForm title="Редактирование метаданных" submit="Сохранить" onClose={onClose} perform={save}>
      <MetadataFields metadata={version} />
    </DatasetForm>
  )
}

export function LifecycleDialog({
  version,
  remove,
  onClose,
  onRemoved,
}: {
  version: Version
  remove: boolean
  onClose: () => void
  onRemoved: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const invalidateVersions = useInvalidateVersions()
  const archived = Boolean(version.archived_at)
  const action = remove ? 'Удалить версию' : archived ? 'Вернуть из архива' : 'Архивировать версию'
  async function save() {
    if (!confirmed) return
    if (remove) {
      await deleteVersion(version.id, { confirm: confirmed })
      invalidateVersions(version.id)
      notify('Версия удалена')
      onRemoved()
    } else {
      await setVersionArchived(version.id, { archived: !archived })
      notify(archived ? 'Версия возвращена из архива' : 'Версия архивирована')
      invalidateVersions()
      onClose()
    }
  }
  return (
    <DatasetForm
      title={action}
      submit={action}
      onClose={onClose}
      perform={save}
      danger={remove}
      disabled={!confirmed}
    >
      <p>
        <strong>{version.name}</strong> · версия {version.revision}
      </p>
      <div className={remove ? 'catalog-warning catalog-warning-danger' : 'catalog-warning'}>
        <p>
          {remove
            ? 'Исходный файл, операции и результаты анализа этой версии будут удалены без возможности отмены.'
            : archived
              ? 'Версия снова будет доступна для редактирования и запуска анализа.'
              : 'Версия будет доступна для просмотра. Редактирование и новые запуски анализа станут недоступны.'}
        </p>
        <label className="catalog-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {remove ? 'Подтверждаю удаление и потерю результатов' : 'Подтверждаю действие с архивом'}
        </label>
      </div>
    </DatasetForm>
  )
}
