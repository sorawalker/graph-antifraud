import { lazy } from 'react'
import { ArrowRight } from 'lucide-react'
import type { User } from '@/entities/user'
import { Empty } from '@/shared/ui'
import type { readRoute } from './navigation'

const Overview = lazy(() => import('@/pages/overview'))
const Ecology = lazy(() => import('@/pages/ecology'))
const Catalog = lazy(() => import('@/pages/catalog'))
const Runs = lazy(() => import('@/pages/runs'))
const Signals = lazy(() => import('@/pages/signals'))
const Audit = lazy(() => import('@/pages/audit'))
const Backups = lazy(() => import('@/pages/backups'))
const Settings = lazy(() => import('@/pages/settings'))
const Users = lazy(() => import('@/pages/users'))
const Author = lazy(() => import('@/pages/author'))

type Props = { route: ReturnType<typeof readRoute>; user: User; refreshUser: () => void }

export function PageContent({ route: { page, id, query }, user, refreshUser }: Props) {
  switch (page) {
    case 'overview':
      return <Overview user={user} />
    case 'ecology':
      return <Ecology user={user} />
    case 'catalog':
      return <Catalog user={user} id={id} />
    case 'runs':
      return <Runs user={user} showForm={id === 'new'} version={query.get('version') || ''} />
    case 'signals':
      return <Signals user={user} id={id} run={query.get('run') || ''} />
    case 'audit':
      return <Audit />
    case 'backups':
      return <Backups />
    case 'settings':
      return <Settings editable={user.role === 'admin'} />
    case 'users':
      return <Users user={user} refreshUser={refreshUser} />
    case 'author':
      return <Author />
    default:
      return (
        <section className="panel">
          <Empty
            title={
              page === 'missing' ? 'Проверьте адрес страницы' : 'Эта страница недоступна для вашей роли'
            }
          >
            <a href="#/overview">
              На страницу обзора <ArrowRight size={16} />
            </a>
          </Empty>
        </section>
      )
  }
}
