// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import { it, expect, vi, afterEach } from 'vitest'
import { PageBoundary } from './PageBoundary'

afterEach(cleanup)

it('offers a reload after a failed page import and resets when navigating', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  function Broken(): never {
    throw new Error('module load failed')
  }
  const page = render(
    <PageBoundary key="broken">
      <Broken />
    </PageBoundary>,
  )
  expect(screen.getByRole('alert').textContent).toContain('Обновить страницу')
  page.rerender(
    <PageBoundary key="ok">
      <p>Список</p>
    </PageBoundary>,
  )
  expect(screen.getByText('Список')).toBeTruthy()
})
