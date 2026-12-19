import { expect, it } from 'vitest'
import { amount, bytes, pct, operationTime } from './format'

it('formats minor units exactly and uses decimal units for storage', () => {
  expect(amount(110, 'RUB')).toContain('1,10')
  expect(amount(90, 'JPY')).not.toContain(',')
  expect(amount(901, 'KWD')).toContain('0,901')
  expect(amount(Number.MAX_SAFE_INTEGER, 'RUB')).toContain(',91')
  expect(bytes(1e9)).toMatch(/1\sГБ/)
  expect(pct(0.31234)).toContain('31,23')
})

it('retains the fractional seconds used by the graph rules', () => {
  expect(operationTime('2025-01-15T00:01:02.000000001Z')).toContain(':02.000000001')
  expect(operationTime('2025-01-15T00:01:02Z')).toMatch(/:02$/)
})
