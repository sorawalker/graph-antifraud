import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { api, ApiError, message, type Schemas } from './api'
import { Loading, Notice, notify } from './ui'

type User = Schemas['User']
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" width="38" height="38" alt="" />
      <span>
        Звено<small>Графовый антифрод</small>
      </span>
    </div>
  )
}

function Example() {
  return (
    <aside className="auth-example">
      <div className="example-top">
        <span className="example-signal" />
        Пример сигнала
      </div>
      <svg
        className="example-graph"
        viewBox="0 0 620 485"
        role="img"
        aria-label="Деньги проходят со счёта А на Б, затем на В и возвращаются на А."
      >
        <defs>
          <pattern id="grid" width="21" height="21" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".85" fill="#a9c8ff" opacity=".44" />
          </pattern>
          <radialGradient id="spot">
            <stop stopColor="#6383ff" stopOpacity=".5" />
            <stop offset="1" stopColor="#4869ff" stopOpacity="0" />
          </radialGradient>
          <marker
            id="arrow"
            markerWidth="7"
            markerHeight="7"
            refX="5"
            refY="3"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0 0L6 3 0 6Z" fill="#c1f7e9" />
          </marker>
        </defs>
        <rect width="620" height="485" fill="url(#grid)" />
        <circle cx="307" cy="239" r="279" fill="url(#spot)" />
        <g fill="none" stroke="#accaff" strokeWidth="1.15" opacity=".49">
          <path d="M-20 142 98 77 310 83 517 53 572 221 648 256M-30 365 138 343 82 223 97 77M-24 264 82 223 310 83 400 -14M131 532 138 343 243 459 482 347 617 442M310 83 572 221 482 347 621 325M0 441 138 343 282 257 482 347 517 53 658 107M282 257 310 83" />
          <circle cx="309" cy="240" r="215" strokeDasharray="3 7" />
          <circle cx="309" cy="240" r="278" strokeDasharray="3 7" />
        </g>
        {[
          [98, 77],
          [82, 223],
          [517, 53],
          [572, 221],
          [243, 459],
          [282, 257],
          [571, 413],
          [60, 386],
        ].map(([x, y]) => (
          <g key={x}>
            <circle cx={x} cy={y} r="11" fill="#9dbaff" opacity=".13" />
            <circle cx={x} cy={y} r="4.5" fill="#aec9ff" />
          </g>
        ))}
        <g fill="none" stroke="#c1f7e9" strokeWidth="3" markerEnd="url(#arrow)">
          <path d="M344 101Q448 168 477 301" />
          <path d="M444 361Q314 409 178 357" />
          <path d="M143 303Q158 171 272 103" />
        </g>
        {(
          [
            [310, 83, 'А'],
            [482, 347, 'Б'],
            [138, 343, 'В'],
          ] as const
        ).map(([x, y, label]) => (
          <g key={label} transform={`translate(${x} ${y})`}>
            <circle r="55" fill="#dbe9ff" opacity=".12" />
            <circle r="45" stroke="#c7e4ff" fill="none" opacity=".45" />
            <circle r="34" fill={label === 'А' ? '#adf6dc' : 'white'} />
            <text textAnchor="middle" fill="#193696" fontSize="25" fontWeight="800" y="9">
              {label}
            </text>
          </g>
        ))}
        {(
          [
            [157, 184, '14 200 ₽'],
            [444, 179, '15 000 ₽'],
            [310, 389, '14 500 ₽'],
          ] as const
        ).map(([x, y, label]) => (
          <g transform={`translate(${x} ${y})`} key={label}>
            <rect x="-55" y="-19" width="110" height="38" rx="10" fill="#173ba6" stroke="#799aff" />
            <text textAnchor="middle" y="6" fill="white" fontSize="17" fontWeight="650">
              {label}
            </text>
          </g>
        ))}
      </svg>
      <div className="example-note">
        <h2>Циклический перевод</h2>
        <p>
          За 16 минут деньги прошли через два других счёта и вернулись отправителю. Аналитику предстоит
          проверить причину возврата.
        </p>
      </div>
    </aside>
  )
}

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [register, setRegister] = useState(false)
  const [visible, toggle] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const user = await api<User>(register ? '/register' : '/login', 'POST', Object.fromEntries(form))
      onLogin(user)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <section className="entry">
        <Brand />
        <div className="login-box">
          <h1>{register ? 'Регистрация' : 'Вход в систему'}</h1>
          <p>
            {register
              ? 'Новый пользователь получит роль аналитика.'
              : 'Анализ банковских переводов и проверка качества данных'}
          </p>
          <form onSubmit={submit} className="stack" key={String(register)}>
            <label>
              Логин
              <input
                name="login"
                autoComplete="username"
                required
                maxLength={64}
                placeholder="Введите логин"
              />
            </label>
            <div>
              <label htmlFor="password">Пароль</label>
              <div className="password">
                <input
                  id="password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  required
                  maxLength={72}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  placeholder={register ? 'От 8 до 72 байт' : 'Введите пароль'}
                />
                <button
                  className="ghost icon-only"
                  type="button"
                  aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                  onClick={() => toggle(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </div>
            <Notice error={error} />
            <button className="primary" type="submit" disabled={busy}>
              {busy ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти'}
              <ArrowRight size={18} />
            </button>
          </form>
          <p className="switch-mode">
            {register ? 'Уже есть аккаунт?' : 'Нет аккаунта?'}{' '}
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setError('')
                toggle(false)
              }}
            >
              {register ? 'Войти' : 'Зарегистрироваться'}
            </button>
          </p>
        </div>
        <footer>Учебная система · Экология данных</footer>
      </section>
      <Example />
    </main>
  )
}

type Child = (user: User, logout: () => void, refreshUser: () => void) => ReactNode

export function Session({ children }: { children: Child }) {
  const [user, setUser] = useState<User | null>()
  const [error, setError] = useState('')
  const [revision, invalidate] = useState(0)
  const refresh = useCallback(() => invalidate((n) => n + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<User>('/me', 'GET', undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUser(result)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.status === 401) setUser(null)
        else setError(message(err))
      })
    function end() {
      setUser(null)
      notify('Сессия истекла. Войдите ещё раз.')
    }
    window.addEventListener('session-ended', end)
    window.addEventListener('refresh-user', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('session-ended', end)
      window.removeEventListener('refresh-user', refresh)
    }
  }, [revision, refresh])

  async function logout() {
    try {
      await api<void>('/logout', 'POST')
      setUser(null)
      location.hash = '/overview'
    } catch (err) {
      setError(message(err))
    }
  }
  if (error)
    return (
      <main className="standalone">
        <Brand />
        <Notice error={error} retry={refresh} />
      </main>
    )
  if (user === undefined)
    return (
      <main className="standalone">
        <Loading />
      </main>
    )
  if (!user) return <Login onLogin={setUser} />
  return children(user, logout, refresh)
}
