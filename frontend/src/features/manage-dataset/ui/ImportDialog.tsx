import { useId, useState } from 'react'
import {
  generateSample,
  importVersion,
  type FileFormat,
  type ImportVersionBody,
  type Version,
} from '@/shared/api'
import { Select, notify } from '@/shared/ui'
import { kinds } from '@/entities/dataset'
import { CatalogInputError, field } from '../model/fields'
import { useInvalidateVersions } from '../model/useInvalidateVersions'
import { DatasetForm, MetadataFields } from './DatasetForm'

export function ImportDialog({
  versions,
  onClose,
  onImported,
}: {
  versions: Version[]
  onClose: () => void
  onImported: (id: string) => void
}) {
  const [source, setSource] = useState('file')
  const fileHintId = useId()
  const invalidateVersions = useInvalidateVersions()
  async function submitImport(values: FormData) {
    const name = field(values, 'name')
    const department = field(values, 'department')
    if (!department) throw new CatalogInputError('Укажите подразделение', 'department')
    let file = values.get('file')
    if (source === 'file') {
      if (
        !(file instanceof File) ||
        !/\.(csv|json)$/i.test(file.name) ||
        !file.size ||
        file.size > 5 * 1024 * 1024
      ) {
        throw new CatalogInputError('Выберите непустой CSV или JSON объёмом до 5 МБ', 'file')
      }
    } else {
      const format = field(values, 'format') as FileFormat
      const sample = await generateSample({ format, dirty: source === 'dirty' })
      file = new File(
        [sample],
        'Учебные переводы' + (source === 'dirty' ? ' с ошибками' : '') + '.' + format,
      )
    }
    const version = await importVersion({
      file,
      name: name || undefined,
      department,
      category: field(values, 'category') as ImportVersionBody['category'],
      kind: field(values, 'kind') as ImportVersionBody['kind'],
      parent_id: field(values, 'parent_id') || undefined,
    })
    invalidateVersions()
    notify('Версия импортирована')
    onImported(version.id)
  }
  return (
    <DatasetForm
      title="Импорт набора данных"
      submit="Импортировать"
      onClose={onClose}
      perform={submitImport}
    >
      <div className="fields">
        <label className="full">
          Источник
          <Select value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="file">Выбрать файл</option>
            <option value="clean">Демоданные · корректные записи</option>
            <option value="dirty">Демоданные · записи с ошибками</option>
          </Select>
        </label>
        {source === 'file' ? (
          <div className="full">
            <label>
              Файл
              <input
                type="file"
                name="file"
                accept=".csv,.json,text/csv,application/json"
                aria-describedby={fileHintId}
                required
              />
            </label>
            <p className="hint" id={fileHintId}>
              CSV или JSON, до 5 МБ
            </p>
          </div>
        ) : (
          <label className="full">
            Формат демоданных
            <Select name="format">
              <option value="json">JSON</option>
              <option value="csv">CSV</option>
            </Select>
          </label>
        )}
      </div>
      <MetadataFields importing />
      <div className="fields">
        <label>
          Вид версии
          <Select name="kind">
            {Object.entries(kinds).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Исходная версия
          <Select name="parent_id">
            <option value="">Создать новый набор</option>
            {versions
              .filter((v) => !v.archived_at)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · версия {v.revision}
                </option>
              ))}
          </Select>
        </label>
      </div>
    </DatasetForm>
  )
}
