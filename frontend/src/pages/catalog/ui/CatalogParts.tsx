import { Copy } from 'lucide-react'
import type { Version } from '@/shared/api'
import { date, num } from '@/shared/lib'
import { notify } from '@/shared/ui'

export function VersionIdentifiers({
  version,
  includeMetadata,
}: {
  version: Version
  includeMetadata?: boolean
}) {
  const values = [
    ['SHA-256', version.sha256],
    ['Идентификатор версии', version.id],
    ['Идентификатор серии', version.series],
  ]
  if (version.duplicate_of) values.push(['Версия, которую дублирует запись', version.duplicate_of])
  return (
    <details className="catalog-code-details">
      <summary>{includeMetadata ? 'Сведения о версии' : 'Идентификаторы'}</summary>
      <dl className="catalog-identifiers">
        {includeMetadata && (
          <>
            <div>
              <dt>Создано</dt>
              <dd>{date(version.created_at)}</dd>
            </div>
            <div>
              <dt>Изменено</dt>
              <dd>{date(version.modified_at)}</dd>
            </div>
            <div>
              <dt>Размер файла</dt>
              <dd>
                {num(version.bytes)} байт · Gzip {num(version.compressed_bytes)} байт
              </dd>
            </div>
            <div>
              <dt>Импорт</dt>
              <dd>{num(version.import_us / 1000, 2)} мс</dd>
            </div>
          </>
        )}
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
                    notify('Скопировано')
                  } catch {
                    notify('Не удалось скопировать. Выделите значение вручную.')
                  }
                }}
              >
                <Copy size={15} aria-hidden="true" />
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </details>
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
