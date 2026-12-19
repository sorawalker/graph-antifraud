// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Loading } from './feedback'

afterEach(cleanup)

it.each(['table', 'dashboard', 'form', 'profile', 'graph', 'detail', 'investigation'] as const)(
  'renders a decorative %s skeleton with an accessible status',
  (variant) => {
    render(<Loading variant={variant}>Загружаем данные…</Loading>)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Загружаем данные…')
    expect(status.querySelector('[aria-hidden="true"]')?.textContent).toBe('')
    expect(status.querySelector('svg, button, input')).toBeNull()
  },
)
