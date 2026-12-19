import { Suspense, useEffect, useRef, useState } from 'react'
import { ChevronLeft, LogOut, Menu, X } from 'lucide-react'
import { type User, roles } from '@/entities/user'
import { Brand, Loading } from '@/shared/ui'
import { menu, readRoute } from '../router/navigation'
import { PageContent } from '../router/PageContent'
import { PageBoundary } from './PageBoundary'
import './workspace.css'

type WorkspaceProps = { user: User; logout: () => void; refreshUser: () => void }
export function Workspace({ user, logout, refreshUser }: WorkspaceProps) {
  const [hash, setHash] = useState(location.hash)
  const [open, setOpen] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const route = readRoute(hash, user.role)
  const { page, title, id, query } = route
  useEffect(() => {
    const navigate = () => {
      setHash(location.hash)
      setOpen(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = title + ' · Звено'
  }, [title])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        menuButton.current?.focus()
      }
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
  const items = menu(user.role)
  const parent =
    page === 'catalog' && id && id !== 'import' ? 'catalog' : page === 'signals' && id ? 'signals' : ''
  return (
    <div className={'workspace' + (open ? ' menu-open' : '')}>
      <a
        href="#content"
        className="skip"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        К содержимому
      </a>
      {open && <div className="veil" onClick={() => setOpen(false)} />}
      <aside className="sidebar" id="navigation">
        <div className="spread">
          <Brand />
          <button
            className="ghost icon-only mobile"
            aria-label="Закрыть меню"
            onClick={() => {
              setOpen(false)
              menuButton.current?.focus()
            }}
          >
            <X size={21} />
          </button>
        </div>
        <nav ref={nav} aria-label="Разделы">
          {items.map((item, i) => (
            <div key={item.path} className={item.path === 'author' ? 'author-nav' : ''}>
              {item.group !== items[i - 1]?.group && item.path !== 'author' && (
                <div className="nav-section">{item.group}</div>
              )}
              <a
                onClick={() => setOpen(false)}
                href={'#/' + item.path}
                aria-current={page === item.path ? 'page' : undefined}
              >
                <item.icon size={19} strokeWidth={1.85} />
                {item.name}
              </a>
            </div>
          ))}
        </nav>
        <div className="profile">
          <div className="avatar">{user.login.slice(0, 1).toUpperCase()}</div>
          <div className="profile-text">
            <strong title={user.login}>{user.login}</strong>
            <small>{roles[user.role]}</small>
          </div>
          <button className="icon-only ghost" aria-label="Выйти" title="Выйти" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <main id="content" className="main" tabIndex={-1} inert={open}>
        <div className="content">
          <header className="page-heading">
            <button
              ref={menuButton}
              className="icon-only mobile"
              aria-label="Открыть меню"
              aria-expanded={open}
              aria-controls="navigation"
              onClick={() => setOpen(true)}
            >
              <Menu size={21} />
            </button>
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
                aria-label="Назад к списку"
              >
                <ChevronLeft size={20} />
              </a>
            )}
            <h1>{title}</h1>
          </header>
          <PageBoundary key={page}>
            <Suspense fallback={<Loading />}>
              <PageContent route={route} user={user} refreshUser={refreshUser} />
            </Suspense>
          </PageBoundary>
        </div>
      </main>
    </div>
  )
}
