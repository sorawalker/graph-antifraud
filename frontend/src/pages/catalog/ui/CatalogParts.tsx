import { useState } from 'react'
import { Copy } from 'lucide-react'
import type { Version } from '@/shared/api'
import { date, num } from '@/shared/lib'
import { Modal } from '@/shared/ui'
import { categories, kinds } from '@/entities/dataset'

export function VersionIdentifiers({ version }: { version: Version }) {
  const [feedback, setFeedback] = useState<{ label: string; text: string }>()
  const values = [
    ['SHA-256', version.sha256],
    ['Идентификатор версии', version.id],
    ['Идентификатор серии', version.series],
  ]
  if (version.duplicate_of) values.push(['Версия, которую дублирует запись', version.duplicate_of])
  return (
    <dl className="catalog-identifiers">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className="catalog-code">
            <code className="mono">{value}</code>
            <button
              className="compact ghost icon-only"
              type="button"
              title={`Копировать: ${label}`}
              aria-label={`Копировать: ${label}`}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(value)
                  setFeedback({ label, text: 'Скопировано' })
                } catch {
                  setFeedback({ label, text: 'Не удалось скопировать. Выделите значение вручную.' })
                }
              }}
            >
              <Copy size={15} aria-hidden="true" />
            </button>
          </dd>
          {feedback?.label === label && (
            <dd role="status" className="small">
              {feedback.text}
            </dd>
          )}
        </div>
      ))}
    </dl>
  )
}

export function VersionPreview({ version, onClose }: { version: Version; onClose: () => void }) {
  const facts = [
    ['Категория', categories[version.category]],
    ['Подразделение', version.department],
    ['Владелец', version.owner],
    ['Создано', date(version.created_at)],
    ['Изменено', date(version.modified_at)],
    ['Последнее обращение', date(version.accessed_at)],
    ['Исходный размер', num(version.bytes) + ' байт'],
    ['Размер после Gzip', num(version.compressed_bytes) + ' байт'],
    ['Импорт', num(version.import_us / 1000, 2) + ' мс'],
    ['До архива без обращений', num(version.archive_days) + ' дн.'],
    ['До рассмотрения удаления', num(version.delete_days) + ' дн.'],
  ]
  if (version.archived_at) facts.push(['Архивировано', date(version.archived_at)])
  return (
    <Modal title="Сведения о версии" onClose={onClose}>
      <div className="catalog-preview-body stack">
        <div className="stack catalog-title">
          <h3>{version.name}</h3>
          <p className="muted small">
            Версия {num(version.revision)} · {kinds[version.kind]} ·{' '}
            {version.archived_at ? 'В архиве' : 'В работе'}
          </p>
        </div>
        <dl className="catalog-preview-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <VersionIdentifiers version={version} />
        <div className="row">
          <VersionRef id={version.id}>Открыть карточку версии</VersionRef>
          {version.duplicate_of && (
            <VersionRef id={version.duplicate_of}>Исходная версия дубликата</VersionRef>
          )}
        </div>
      </div>
    </Modal>
  )
}

function versionHref(id: string) {
  return '#/catalog/' + encodeURIComponent(id)
}

export function openVersion(id: string) {
  location.hash = versionHref(id)
}

export function VersionRef({ id, children }: { id: string; children: React.ReactNode }) {
  return <a href={versionHref(id)}>{children}</a>
}
