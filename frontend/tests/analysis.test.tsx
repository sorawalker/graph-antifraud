// @vitest-environment jsdom
import { it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { fireEvent, screen, cleanup, waitFor } from '@testing-library/react'
import { StartAnalysis } from '@/features/start-analysis'
import Runs from '@/pages/runs'
import Signals from '@/pages/signals'
import type { User } from '@/shared/api'
import { render } from './render'
afterEach(cleanup)
beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
})
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})
const user: User = { id: '1', login: 'test', role: 'analyst' }
it('refreshes queued runs and shows the completed result', async () => {
  const run = {
    id: 'r',
    name: 'Операции',
    user: 'test',
    revision: 3,
    created_at: '2025-01-01T10:00:00Z',
    params: { window_minutes: 60, tolerance_percent: 5, min_clients: 3 },
    status: 'queued',
  }
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json([run]))
      .mockResolvedValueOnce(
        Response.json([
          {
            ...run,
            status: 'done',
            alert_count: 7,
            started_at: '2025-01-01T10:00:00.500Z',
            finished_at: '2025-01-01T10:00:01.100Z',
          },
        ]),
      ),
  )
  render(<Runs user={user} showForm={false} version="" />)
  expect(await screen.findByText('В очереди')).toBeTruthy()
  const link = await screen.findByRole('link', { name: /7 сигналов/ }, { timeout: 3500 })
  expect(link.getAttribute('href')).toBe('#/signals?run=r')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'нет совпадений' } })
  expect(screen.queryByRole('link', { name: /7 сигналов/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
  expect(screen.getByRole('link', { name: /7 сигналов/ })).toBeTruthy()
})

it('starts analysis for the selected version with the form parameters', async () => {
  const version = { id: 'version', name: 'Тест', revision: 1, quality: { valid: 3, total: 3 } }
  const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async (path) => {
    if (path === '/api/versions') return Response.json([version])
    if (path === '/api/versions/version/runs') return Response.json({ id: 'r' }, { status: 202 })
    return Response.json([])
  })
  vi.stubGlobal('fetch', fetch)
  const onCreated = vi.fn()
  const onClose = vi.fn()
  render(<StartAnalysis version={version.id} onCreated={onCreated} onClose={onClose} />)

  fireEvent.click(await screen.findByRole('button', { name: 'Запустить анализ' }))
  const request = fetch.mock.calls.find(([path]) => path === '/api/versions/version/runs')
  expect(request?.[1]).toMatchObject({
    method: 'POST',
    body: '{"window_minutes":60,"tolerance_percent":5,"min_clients":3}',
  })
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
  expect(onClose).toHaveBeenCalledOnce()
})

const detail = {
  alert: {
    id: 'b'.repeat(64),
    version_id: 'x',
    name: 'Тест',
    revision: 1,
    rule: 'cycle',
    explanation: 'Три перевода',
    ids: [],
    status: 'new',
    created_at: '2025-01-01T10:00:00Z',
    params: { window_minutes: 60, tolerance_percent: 5, min_clients: 3 },
  },
  evidence: [],
}
it('hides decision actions for auditors', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(detail)))
  render(<Signals user={{ ...user, role: 'auditor' }} id={detail.alert.id} run="" />)
  expect(await screen.findByText('Три перевода')).toBeTruthy()
  expect(await screen.findByText('Нет переводов для отображения.')).toBeTruthy()
  expect(screen.queryByText('Взять на проверку')).toBeNull()
})
it('can only confirm a signal after review', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(Response.json({ status: 'review' }))
    .mockResolvedValueOnce(Response.json({ ...detail, alert: { ...detail.alert, status: 'review' } }))
  vi.stubGlobal('fetch', fetch)
  render(<Signals user={user} id={detail.alert.id} run="" />)
  const start = await screen.findByRole('button', { name: 'Взять на проверку' })
  expect(screen.queryByText('Подтвердить')).toBeNull()
  fireEvent.click(start)
  expect(await screen.findByRole('button', { name: 'Подтвердить' })).toBeTruthy()
  expect(fetch.mock.calls[1][1].body).toBe('{"status":"review"}')
})
