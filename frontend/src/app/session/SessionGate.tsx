import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@/entities/user'
import LoginPage from '@/pages/login'
import { ApiError, currentUser, logout as endSession, message } from '@/shared/api'
import { Brand, Loading, Notice, notify } from '@/shared/ui'

function SessionQueries({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            gcTime: 5 * 60_000,
            retry: false,
            networkMode: 'always',
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
  )
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

type Child = (user: User, logout: () => void, refreshUser: () => void) => ReactNode

export function SessionGate({ children }: { children: Child }) {
  const [user, setUser] = useState<User | null>()
  const [error, setError] = useState('')
  const [revision, invalidate] = useState(0)
  const refresh = useCallback(() => invalidate((n) => n + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    currentUser({ signal: controller.signal, sessionCheck: true })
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
      await endSession()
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
        <Loading variant="form">Проверяем сеанс…</Loading>
      </main>
    )
  if (!user) return <LoginPage onLogin={setUser} />
  return (
    <SessionQueries key={user.id + ':' + user.role}>{children(user, logout, refresh)}</SessionQueries>
  )
}
