import { ChevronLeft, ChevronRight } from 'lucide-react'

export function CatalogPager({
  page,
  count,
  size,
  onPage,
}: {
  page: number
  count: number
  size: number
  onPage: (page: number) => void
}) {
  const pages = Math.ceil(count / size)
  if (pages <= 1) return null
  return (
    <nav className="row" aria-label="Страницы таблицы">
      <button
        type="button"
        className="compact icon-only"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        aria-label="Предыдущая страница"
        title="Предыдущая страница"
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span className="small" role="status">
        {page + 1} из {pages}
      </span>
      <button
        type="button"
        className="compact icon-only"
        disabled={page + 1 >= pages}
        onClick={() => onPage(page + 1)}
        aria-label="Следующая страница"
        title="Следующая страница"
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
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
