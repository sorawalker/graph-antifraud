import { Suspense, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react'
import { type User, roles } from '@/entities/user'
import { Brand, Loading, ThemeToggle } from '@/shared/ui'
import { menu, readRoute } from '../router/navigation'
import { PageContent } from '../router/PageContent'
import { PageBoundary } from './PageBoundary'
import { SectionSearch } from './SectionSearch'
import './workspace.css'

type WorkspaceProps = { user: User; logout: () => void; refreshUser: () => void }

function loadingVariant(page: string, id?: string) {
  if (page === 'overview' || page === 'ecology') return 'dashboard'
  if (page === 'author') return 'profile'
  if (page === 'settings') return 'form'
  if (page === 'signals' && id) return 'investigation'
  if (page === 'catalog' && id && id !== 'import') return 'detail'
  return 'table'
}
export function Workspace({ user, logout, refreshUser }: WorkspaceProps) {
  const [hash, setHash] = useState(location.hash)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState(false)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('zveno.navigation') === 'hidden'
    } catch {
      return false
    }
  })
  const toggleLabel = hidden ? 'Показать меню' : 'Скрыть меню'
  const ToggleIcon = hidden ? PanelLeftOpen : PanelLeftClose
  function toggleNavigation() {
    setHidden(!hidden)
    try {
      localStorage.setItem('zveno.navigation', hidden ? 'visible' : 'hidden')
    } catch {
      // The preference still applies for this session when storage is disabled.
    }
  }
  const nav = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const route = readRoute(hash, user.role)
  const { page, title, id, query } = route
  function closeMenu() {
    setOpen(false)
    requestAnimationFrame(() => menuButton.current?.focus())
  }
  useEffect(() => {
    const navigate = () => {
      setHash(location.hash)
      setSearch(false)
      setOpen(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    const group = nav.current?.querySelector('[aria-current]')?.closest('details')
    if (group) group.open = true
    document.title = title + ' · Звено'
  }, [title])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu()
    }
    nav.current?.querySelector('a')?.focus()
    window.addEventListener('keydown', onKey)
    const media = window.matchMedia('(min-width: 961px)')
    const close = () => setOpen(false)
    media.addEventListener('change', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      media.removeEventListener('change', close)
    }
  }, [open])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.code !== 'KeyK')
        return
      if (open || document.querySelector('dialog[open]') || document.fullscreenElement) return
      event.preventDefault()
      setSearch(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [open])
  const items = menu(user.role)
  const groups = [...new Set(items.map((item) => item.group))]
  function sectionLink(item: (typeof items)[number]) {
    return (
      <a
        key={item.path}
        className={item.path === 'author' ? 'author-nav' : undefined}
        onClick={() => {
          if (open) {
            setOpen(false)
            requestAnimationFrame(() => content.current?.focus({ preventScroll: true }))
          }
        }}
        href={'#/' + item.path}
        aria-current={page === item.path ? 'page' : undefined}
      >
        <item.icon size={17} strokeWidth={1.75} aria-hidden="true" />
        {item.name}
      </a>
    )
  }
  const parent =
    page === 'catalog' && id && id !== 'import' ? 'catalog' : page === 'signals' && id ? 'signals' : ''
  const backLabel = parent === 'catalog' ? 'К каталогу' : 'К списку сигналов'
  return (
    <div className={'workspace' + (open ? ' menu-open' : '') + (hidden ? ' menu-hidden' : '')}>
      <a
        href="#content"
        hidden={open}
        className="skip"
        onClick={(e) => {
          e.preventDefault()
          content.current?.focus()
        }}
      >
        К содержимому
      </a>
      <header className="workspace-bar" inert={open}>
        <div className="bar-start">
          <button
            className="ghost icon-only desktop"
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={!hidden}
            aria-controls="navigation"
            onClick={toggleNavigation}
          >
            <ToggleIcon size={20} aria-hidden="true" />
          </button>
          <button
            ref={menuButton}
            className="ghost icon-only mobile"
            aria-label="Открыть меню"
            aria-expanded={open}
            aria-controls="navigation"
            onClick={() => setOpen(true)}
          >
            <Menu size={21} aria-hidden="true" />
          </button>
          <Brand />
        </div>
        <button
          className="section-trigger"
          aria-label="Быстрый переход"
          title="Быстрый переход"
          aria-keyshortcuts="Control+k Meta+k"
          aria-haspopup="dialog"
          onClick={() => setSearch(true)}
        >
          <Search size={16} aria-hidden="true" />
          <span>Перейти в раздел</span>
          <kbd>Ctrl K</kbd>
        </button>
        <ThemeToggle />
        <div className="profile" title={user.login + ' · ' + roles[user.role]}>
          <span className="avatar" aria-hidden="true">
            {user.login.slice(0, 1).toUpperCase()}
          </span>
          <div className="profile-text">
            <strong>{user.login}</strong>
            <small>{roles[user.role]}</small>
          </div>
        </div>
        <button className="icon-only ghost" aria-label="Выйти" title="Выйти" onClick={logout}>
          <LogOut size={18} />
        </button>
      </header>
      {search && <SectionSearch role={user.role} onClose={() => setSearch(false)} />}
      {open && <div className="veil" aria-hidden="true" onClick={closeMenu} />}
      <aside className="sidebar" id="navigation">
        <header className="mobile spread">
          <Brand />
          <button className="ghost icon-only" aria-label="Закрыть меню" onClick={closeMenu}>
            <X size={21} />
          </button>
        </header>
        <nav ref={nav} aria-label="Разделы">
          {groups.map((group) => {
            const links = items.filter((item) => item.group === group).map(sectionLink)
            if (!group || group === 'Проект') return links
            return (
              <details key={group} open>
                <summary>
                  {group}
                  <ChevronDown size={15} aria-hidden="true" />
                </summary>
                {links}
              </details>
            )
          })}
        </nav>
        <div className="mobile drawer-profile">
          <strong>{user.login}</strong>
          <small>{roles[user.role]}</small>
        </div>
      </aside>
      <main id="content" ref={content} className="main" tabIndex={-1} inert={open}>
        <div className="content">
          <header className="page-heading">
            {parent && (
              <a
                href={
                  '#/' +
                  parent +
                  (parent === 'signals' && query.get('run')
                    ? '?run=' + encodeURIComponent(query.get('run')!)
                    : '')
                }
                className="button icon-only"
                aria-label={backLabel}
                title={backLabel}
              >
                <ChevronLeft size={20} />
              </a>
            )}
            <h1>{title}</h1>
          </header>
          <PageBoundary key={page}>
            <Suspense
              fallback={
                <Loading variant={loadingVariant(page, id)}>{`Открываем раздел «${title}»…`}</Loading>
              }
            >
              <PageContent route={route} user={user} refreshUser={refreshUser} />
            </Suspense>
          </PageBoundary>
        </div>
      </main>
    </div>
  )
}
