import { expect, it } from 'vitest'
import { estimateText } from './estimate-text'

it('shows small non-zero monthly estimates in usable units', () => {
  expect(estimateText(0.0000000189)).toContain('189')
  expect(estimateText(0)).toEqual('0')
})
