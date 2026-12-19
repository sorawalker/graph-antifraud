import { ArrowDownToLine } from 'lucide-react'

export function ImportDatasetLink({
  primary = true,
  children = 'Импортировать',
}: {
  primary?: boolean
  children?: string
}) {
  return (
    <a className={primary ? 'button primary' : 'button'} href="#/catalog/import">
      <ArrowDownToLine size={17} aria-hidden="true" /> {children}
    </a>
  )
}
