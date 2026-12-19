import '@fontsource-variable/manrope'
import './base.css'
import './workspace.css'
import { lazy, StrictMode, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ChevronLeft, LogOut, Menu, X, GraduationCap, ExternalLink } from 'lucide-react'
import { Session, Brand } from './Session'
import { type Schemas, useData } from './api'
import { Loading, Toast, Empty, Notice } from './ui'
import { menu, readRoute } from './navigation'
import { roles } from './format'

const Dashboard = lazy(() => import('./Dashboard'))
const Catalog = lazy(() => import('./Catalog'))
const Runs = lazy(() => import('./Runs'))
const Signals = lazy(() => import('./Signals'))
const Administration = lazy(() => import('./Administration'))

function Author() {
  const { data, error, reload } = useData<Schemas['Author']>('/author')
  if (error) return <Notice error={error} retry={reload} />
  if (!data) return <Loading />
  function day(iso: string) {
    return iso ? new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', { dateStyle: 'long' }) : '—'
  }
  const contact = data.contact || 'https://github.com/sorawalker'
  return (
    <article className="panel author stack">
      <div className="row">
        <span className="subject-icon">
          <GraduationCap size={28} />
        </span>
        <div>
          <h2>{data.name || 'sorawalker'}</h2>
          <p className="muted">{data.group || 'Учебный проект'}</p>
        </div>
      </div>
      <p>{data.university || 'Финансовый университет при Правительстве Российской Федерации'}</p>
      <section>
        <h3>Курсовая работа по дисциплине «Экология данных»</h3>
        <p>Система выявления мошеннических схем в банке средствами графовой СУБД</p>
      </section>
      <section>
        <h3>Опыт работы с технологиями</h3>
        <p>
          {data.experience ||
            'Разработка API на Go и Gin, работа с PostgreSQL, Neo4j и Kafka. Клиент на React и TypeScript.'}
        </p>
      </section>
      <div className="fields">
        <div>
          <p className="muted">Начало работы</p>
          <strong>{day(data.started)}</strong>
        </div>
        <div>
          <p className="muted">Завершение</p>
          <strong>{day(data.finished)}</strong>
        </div>
      </div>
      <div>
        <h3>Как связаться</h3>
        {/^https:\/\//.test(contact) ? (
          <a href={contact} target="_blank" rel="noopener noreferrer">
            {contact} <ExternalLink size={15} />
          </a>
        ) : (
          contact
        )}
      </div>
    </article>
  )
}

type WorkspaceProps = { user: Schemas['User']; logout: () => void; refreshUser: () => void }
function Workspace({ user, logout, refreshUser }: WorkspaceProps) {
  const [hash, setHash] = useState(location.hash)
  const [open, setOpen] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { page, title, id, query } = readRoute(hash, user.role)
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
  function content() {
    switch (page) {
      case 'overview':
      case 'ecology':
        return <Dashboard ecology={page === 'ecology'} user={user} />
      case 'catalog':
        return <Catalog user={user} id={id} />
      case 'runs':
        return <Runs user={user} showForm={id === 'new'} version={query.get('version') || ''} />
      case 'signals':
        return <Signals user={user} id={id} run={query.get('run') || ''} />
      case 'audit':
      case 'backups':
      case 'settings':
      case 'users':
        return <Administration page={page} user={user} refreshUser={refreshUser} />
      case 'author':
        return <Author />
      default:
        return (
          <section className="panel">
            <Empty
              title={
                page === 'missing'
                  ? 'Проверьте адрес страницы'
                  : 'Эта страница недоступна для вашей роли'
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
  const items = menu(user.role)
  const parent =
    page === 'catalog' && title === 'Карточка набора'
      ? 'catalog'
      : page === 'signals' && id
        ? 'signals'
        : ''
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
          <Suspense fallback={<Loading />}>{content()}</Suspense>
        </div>
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Session>
      {(user, logout, refreshUser) => (
        <Workspace user={user} logout={logout} refreshUser={refreshUser} />
      )}
    </Session>
    <Toast />
  </StrictMode>,
)
