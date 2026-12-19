import { useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import type { User } from '@/entities/user'
import { login, register as createAccount, message } from '@/shared/api'
import { Brand, Notice } from '@/shared/ui'
import { Example } from './Example'
import './login.css'

export default function LoginPage({ onLogin }: { onLogin: (user: User) => void }) {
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
      const authenticate = register ? createAccount : login
      const user = await authenticate(
        {
          login: String(form.get('login') ?? ''),
          password: String(form.get('password') ?? ''),
        },
        { sessionCheck: true },
      )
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
