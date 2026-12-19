// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { SessionGate } from './SessionGate'

afterEach(cleanup)
it('keeps content private when offline, retries, and signs in', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ error: 'Требуется вход' }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ id: 'abc', login: 'maria', role: 'analyst' }))
  vi.stubGlobal('fetch', fetch)
  render(<SessionGate>{(user) => <b>Доступ для {user.login}</b>}</SessionGate>)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText('Звено')).toBeTruthy()
  expect(screen.queryByText(/Доступ для/)).toBeNull()
  fireEvent.click(screen.getByText('Повторить'))
  fireEvent.change(await screen.findByLabelText('Логин'), { target: { value: 'maria' } })
  fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'test-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }))
  expect(await screen.findByText('Доступ для maria')).toBeTruthy()
  await waitFor(() =>
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/me', '/api/me', '/api/login']),
  )
})
it('announces duplicate registrations without exposing dashboard', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: 'Этот логин уже занят' }, { status: 409 })),
  )
  render(<SessionGate>{() => <div>Личные данные</div>}</SessionGate>)
  fireEvent.click(await screen.findByText('Зарегистрироваться'))
  fireEvent.change(screen.getByLabelText('Логин'), { target: { value: 'test' } })
  const password = screen.getByLabelText('Пароль')
  fireEvent.change(password, { target: { value: 'test-password' } })
  const hint = document.getElementById(password.getAttribute('aria-describedby') ?? '')
  expect(hint?.textContent).toContain('8 до 72 байт')
  expect(hint?.textContent).toContain('4 до 36 русских букв')
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }))
  expect((await screen.findByRole('alert')).textContent).toContain('занят')
  expect(screen.queryByText('Личные данные')).toBeNull()
})
it('discards data from the previous identity on session change', async () => {
  const { useQueryClient } = await import('@tanstack/react-query')
  function Account({ login }: { login: string }) {
    const client = useQueryClient()
    return (
      <button onClick={() => client.setQueryData(['cached'], login)}>
        {login} {client.getQueryData<string>(['cached']) ?? 'empty'}
      </button>
    )
  }
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: '1', login: 'maria', role: 'admin' }))
      .mockResolvedValueOnce(Response.json({ id: '2', login: 'oleg', role: 'analyst' })),
  )
  render(<SessionGate>{(user) => <Account login={user.login} />}</SessionGate>)
  fireEvent.click(await screen.findByText('maria empty'))
  window.dispatchEvent(new Event('refresh-user'))
  expect(await screen.findByText('oleg empty')).toBeTruthy()
})
it('does not refresh an open dataset and record a new access on network reconnect', async () => {
  const { onlineManager } = await import('@tanstack/react-query')
  const { useGetVersionData } = await import('@/shared/api')
  function Detail() {
    const { data } = useGetVersionData('v1')
    return <p>{data && 'Загружено'}</p>
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: '1', login: 'maria', role: 'analyst' }))
    .mockImplementation(async () => Response.json({ transfers: [] }))
  vi.stubGlobal('fetch', fetch)
  render(<SessionGate>{() => <Detail />}</SessionGate>)
  await screen.findByText('Загружено')
  onlineManager.setOnline(false)
  onlineManager.setOnline(true)
  await Promise.resolve()
  await Promise.resolve()
  expect(fetch.mock.calls.map((call) => call[0])).toEqual(['/api/me', '/api/versions/v1'])
})
