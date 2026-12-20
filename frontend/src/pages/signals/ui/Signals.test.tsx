// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../../../tests/render'
import Signals from './Signals'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('показывает число сигналов по статусам внутри найденной выборки', async () => {
  const alert = {
    rule: 'cycle',
    name: 'Проверка',
    explanation: 'Переводы вернулись на исходный счёт',
    revision: 1,
    created_at: '2025-01-01T10:00:00Z',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json([
        { ...alert, id: 'a'.repeat(64), status: 'new', ids: ['op-1'] },
        { ...alert, id: 'b'.repeat(64), status: 'review', ids: ['op-2'] },
      ]),
    ),
  )

  render(<Signals user={{ id: 'user', login: 'test', role: 'analyst' }} run="" />)
  fireEvent.click(await screen.findByRole('button', { name: 'На проверке 1' }))
  expect(screen.getAllByRole('link', { name: 'Открыть' })).toHaveLength(1)

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'op-1' } })
  expect(screen.getByRole('button', { name: 'На проверке 0' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByText('Совпадений нет')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
  expect(screen.getAllByRole('link', { name: 'Открыть' })).toHaveLength(2)
})
