// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Session } from '../src/Session'

afterEach(cleanup)
it('keeps content private when offline, retries, and signs in', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ error: 'Требуется вход' }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ id: 'abc', login: 'maria', role: 'analyst' }))
  vi.stubGlobal('fetch', fetch)
  render(<Session>{(user) => <b>Доступ для {user.login}</b>}</Session>)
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
  render(<Session>{() => <div>Личные данные</div>}</Session>)
  fireEvent.click(await screen.findByText('Зарегистрироваться'))
  fireEvent.change(screen.getByLabelText('Логин'), { target: { value: 'test' } })
  fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'test-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }))
  expect((await screen.findByRole('alert')).textContent).toContain('занят')
  expect(screen.queryByText('Личные данные')).toBeNull()
})
