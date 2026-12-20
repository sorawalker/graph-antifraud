// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AuditPage from '@/pages/audit'
import BackupsPage from '@/pages/backups'
import SettingsPage from '@/pages/settings'
import UsersPage from '@/pages/users'

import { render } from './render'

const admin = { id: '1', login: 'admin', role: 'admin' } as const
const createdAt = '2026-01-01T10:00:00Z'
const intactBackup = {
  id: 'intact',
  kind: 'full',
  parent: '',
  created_at: createdAt,
  bytes: 42,
  sha256: 'abc',
  changed: 4,
  deleted: 0,
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mockFetch(data: unknown, mutation: unknown = undefined) {
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) =>
    Response.json(!init?.method || init.method === 'GET' ? data : (mutation ?? null)),
  )
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

it('обновляет сессию после изменения собственной роли', async () => {
  const fetcher = mockFetch([admin, { ...admin, id: '2', login: 'colleague' }], {
    ...admin,
    role: 'auditor',
  })
  const refreshUser = vi.fn()
  render(<UsersPage user={admin} refreshUser={refreshUser} />)

  const row = within(await screen.findByRole('row', { name: /^admin / }))
  fireEvent.change(row.getByRole('combobox'), { target: { value: 'auditor' } })
  fireEvent.click(row.getByRole('button', { name: 'Сохранить роль' }))

  await waitFor(() => expect(refreshUser).toHaveBeenCalledOnce())
  expect(fetcher.mock.calls).toContainEqual([
    '/api/users/1',
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ role: 'auditor' }) }),
  ])
})

it('даёт аудитору найти событие по русскому названию действия', async () => {
  mockFetch([
    { id: '1', user: 'admin', action: 'backup.full', detail: 'copy', created_at: createdAt },
    { id: '2', user: 'admin', action: 'login', detail: '', created_at: createdAt },
  ])
  render(<AuditPage />)

  expect(await screen.findByText('Вход в систему')).toBeTruthy()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'полной' } })

  expect(screen.getByText('Создание полной копии')).toBeTruthy()
  expect(screen.queryByText('Вход в систему')).toBeNull()
})

it('показывает повреждённую копию и результат восстановления целой', async () => {
  const fetcher = mockFetch([{ id: 'broken', error: 'checksum mismatch' }, intactBackup], {
    versions: 3,
    transfers: 5,
    alerts: 1,
    nodes: 7,
    edges: 5,
    rows: { versions: 3 },
  })
  render(<BackupsPage />)

  const broken = within(await screen.findByRole('row', { name: /broken/ }))
  expect(broken.getByText('Нарушена')).toBeTruthy()
  expect(broken.queryByRole('button')).toBeNull()

  fireEvent.click(within(screen.getByRole('row', { name: /intact/ })).getByRole('button'))
  expect(await screen.findByText('Восстановление проверено')).toBeTruthy()
  expect(fetcher.mock.calls).toContainEqual([
    '/api/backups/intact/restore',
    expect.objectContaining({ method: 'POST' }),
  ])
})

it('создаёт инкрементальную копию при наличии целой цепочки', async () => {
  const fetcher = mockFetch([{ id: 'broken', error: 'checksum mismatch' }, intactBackup])
  render(<BackupsPage />)
  await screen.findByText('intact')

  fireEvent.change(screen.getByRole('combobox', { name: 'Тип резервной копии' }), {
    target: { value: 'incremental' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Создать копию' }))
  await waitFor(() =>
    expect(fetcher.mock.calls).toContainEqual([
      '/api/backups',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'incremental' }) }),
    ]),
  )
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'GET')).toHaveLength(2),
  )
})

it('сохраняет тариф, удельный расход и все три правила хранения', async () => {
  const settings = {
    dark_days: 90,
    rub_per_gb: 2.2128,
    kwh_per_gb: 0.000189,
    policies: [
      { id: 'training', archive_days: 30, delete_days: 90 },
      { id: 'p2p', archive_days: 90, delete_days: 365 },
      { id: 'business', archive_days: 180, delete_days: 730 },
    ],
  }
  const expected = { ...settings, rub_per_gb: 3.5 }
  const fetcher = mockFetch(settings, expected)
  render(<SettingsPage editable />)

  expect(
    (await screen.findByRole<HTMLInputElement>('spinbutton', { name: /Расход энергии/ })).value,
  ).toBe('0.000189')
  fireEvent.change(screen.getByRole('spinbutton', { name: /Тариф/ }), { target: { value: '3.5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить правила' }))
  await waitFor(() =>
    expect(fetcher.mock.calls).toContainEqual([
      '/api/settings',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(expected) }),
    ]),
  )
})

it('ищет по коду действия во всём журнале и возвращает первую страницу', async () => {
  mockFetch(
    Array.from({ length: 26 }, (_, index) => ({
      id: String(index),
      user: 'user' + index,
      action: index === 0 ? 'version.read' : 'login',
      detail: '',
      created_at: createdAt,
    })),
  )
  render(<AuditPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Следующая страница' }))
  expect(screen.getByText('user25')).toBeTruthy()
  expect(screen.queryByText('user0')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'version.read' } })
  expect(screen.getByText('user0')).toBeTruthy()
  expect(screen.queryByText('user25')).toBeNull()
})
