// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { HistoryChart, BreakdownChart } from './Charts'
import type { EcologyReport } from '@/shared/api'
afterEach(cleanup)
it('reuses the series while moving the cursor and recomputes it for new snapshots', () => {
  let reads = 0
  const first = {
    id: 'a',
    created_at: '2025-01-15T09:00:00Z',
    score: null,
    redundancy: 0,
    stale: 0,
    defects: 0,
    get bytes() {
      reads++
      return 100
    },
  }
  const second = { ...first, id: 'b', bytes: 200 }
  const { rerender } = render(<HistoryChart history={[first, second]} />)
  const before = reads
  const slider = screen.getByRole('slider')
  fireEvent.change(slider, { target: { value: '0' } })
  expect(slider.getAttribute('aria-valuetext')).toContain('100')
  expect(reads).toBe(before)
  rerender(<HistoryChart history={[{ ...first, bytes: 300 }, second]} />)
  expect(slider.getAttribute('aria-valuetext')).toContain('300')
})
it('keeps an undefined score distinct from a measured zero', () => {
  const first = {
    id: 'a',
    created_at: '2025-01-15T09:00:00Z',
    bytes: 0,
    score: null,
    redundancy: 0,
    stale: 0,
    defects: 0,
  }
  render(<HistoryChart history={[first, { ...first, id: 'b', score: 0, bytes: 1000, defects: 0.05 }]} />)
  fireEvent.change(screen.getByLabelText('Показатель динамики'), { target: { value: 'score' } })
  expect(screen.getAllByText('Нет оценки').length).toBeGreaterThan(0)
  expect(screen.getAllByText('0 из 100').length).toBeGreaterThan(0)
  fireEvent.change(screen.getByLabelText('Показатель динамики'), { target: { value: 'defects' } })
  expect(screen.getAllByText(/5\s%/).length).toBeGreaterThan(0)
})
it('can group storage by department without changing a department named after a category', () => {
  const group = [{ name: 'training', bytes: 2000, objects: 1 }]
  render(
    <BreakdownChart
      report={{ bytes: 2000, by_department: group, by_category: group } as EcologyReport}
    />,
  )
  expect(screen.getByText('Учебные')).toBeTruthy()
  const bar = screen.getByRole('meter')
  expect(bar.getAttribute('value')).toBe('2000')
  expect(bar.getAttribute('max')).toBe('2000')
  expect(bar.getAttribute('aria-valuetext')).toMatch(/2\sкБ.*100\s%/)
  fireEvent.change(screen.getByLabelText('Группировать объём'), { target: { value: 'by_department' } })
  expect(screen.getByText('training')).toBeTruthy()
})
it('explains an empty distribution without drawing a scale for zero bytes', () => {
  render(<BreakdownChart report={{ bytes: 0, by_category: [] } as unknown as EcologyReport} />)
  expect(screen.getByText('Нет сохранённых файлов')).toBeTruthy()
  expect(screen.queryByRole('meter')).toBeNull()
})
