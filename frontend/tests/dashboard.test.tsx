// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { HistoryChart, BreakdownChart, estimateText } from '../src/Charts'
import type { Schemas } from '../src/api'
afterEach(cleanup)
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
      report={{ bytes: 2000, by_department: group, by_category: group } as Schemas['EcologyReport']}
    />,
  )
  expect(screen.getByText('Учебные')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Группировать объём'), { target: { value: 'by_department' } })
  expect(screen.getByText('training')).toBeTruthy()
})
it('shows small non-zero monthly estimates in usable units', () => {
  expect(estimateText(0.0000000189)).toContain('189')
  expect(estimateText(0)).toEqual('0')
})
