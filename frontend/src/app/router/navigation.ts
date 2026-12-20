import {
  LayoutDashboard,
  Database,
  Workflow,
  ShieldAlert,
  ChartNoAxesCombined,
  Archive,
  UsersRound,
  History,
  Settings2,
  ContactRound,
} from 'lucide-react'
import type { Role } from '@/entities/user'

const pages = [
  { path: 'overview', name: 'Обзор', icon: LayoutDashboard, group: '' },
  { path: 'catalog', name: 'Наборы данных', icon: Database, group: 'Расследования' },
  { path: 'runs', name: 'Анализ', icon: Workflow, group: 'Расследования' },
  { path: 'signals', name: 'Сигналы', icon: ShieldAlert, group: 'Расследования' },
  { path: 'ecology', name: 'Экология данных', icon: ChartNoAxesCombined, group: 'Хранение' },
  { path: 'settings', name: 'Правила хранения', icon: Settings2, group: 'Хранение' },
  { path: 'backups', name: 'Резервные копии', icon: Archive, group: 'Хранение' },
  { path: 'audit', name: 'Журнал действий', icon: History, group: 'Администрирование' },
  { path: 'users', name: 'Пользователи', icon: UsersRound, group: 'Администрирование' },
  { path: 'author', name: 'Об авторе', icon: ContactRound, group: 'Проект' },
] as const

export type Page = (typeof pages)[number]['path'] | 'missing' | 'forbidden'

export function menu(role: Role) {
  return pages.filter(({ path }) => {
    if (path === 'users' || path === 'backups') return role === 'admin'
    if (path === 'audit') return role !== 'analyst'
    return true
  })
}
export function readRoute(hash: string, role: Role) {
  const [url, search] = hash.replace(/^#\/?/, '').split('?')
  const [section, id, ...extra] = (url || 'overview').split('/')
  const found = pages.find((item) => item.path === section)
  let page: Page = found?.path || 'missing'
  if (
    extra.length ||
    (id && !/^[a-zA-Z0-9-]+$/.test(id)) ||
    (id && !['catalog', 'runs', 'signals'].includes(page)) ||
    (page === 'runs' && id && id !== 'new')
  )
    page = 'missing'
  else if (
    found &&
    (!menu(role).includes(found) ||
      (role === 'auditor' &&
        ((page === 'catalog' && id === 'import') || (page === 'runs' && id === 'new'))))
  )
    page = 'forbidden'
  let title: string = found?.name || 'Страница не найдена'
  if (page === 'forbidden') title = 'Нет доступа'
  else if (page === 'missing') title = 'Страница не найдена'
  else if (page === 'catalog' && id && id !== 'import') title = 'Карточка набора'
  else if (page === 'signals' && id) title = 'Проверка сигнала'
  return { page, id, title, query: new URLSearchParams(search) }
}
