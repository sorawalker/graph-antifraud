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
import type { Schemas } from './api'

const pages = [
  { path: 'overview', name: 'Обзор', icon: LayoutDashboard, group: 'Рабочая область' },
  { path: 'catalog', name: 'Наборы данных', icon: Database, group: 'Рабочая область' },
  { path: 'runs', name: 'Анализ', icon: Workflow, group: 'Рабочая область' },
  { path: 'signals', name: 'Сигналы', icon: ShieldAlert, group: 'Рабочая область' },
  { path: 'ecology', name: 'Экология данных', icon: ChartNoAxesCombined, group: 'Отчёты и хранение' },
  { path: 'audit', name: 'Журнал действий', icon: History, group: 'Отчёты и хранение' },
  { path: 'settings', name: 'Правила хранения', icon: Settings2, group: 'Отчёты и хранение' },
  { path: 'backups', name: 'Резервные копии', icon: Archive, group: 'Отчёты и хранение' },
  { path: 'users', name: 'Пользователи', icon: UsersRound, group: 'Управление' },
  { path: 'author', name: 'Об авторе', icon: ContactRound, group: 'Проект' },
] as const

type Role = Schemas['Role']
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
