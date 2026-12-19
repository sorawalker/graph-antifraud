import { describe, expect, it } from 'vitest'
import { parseTransferAmount, transferParams } from './fields'

describe('изменение переводов', () => {
  it('требует явного подтверждения отбора корректных строк', () => {
    expect(() => transferParams(true, false)).toThrow('Подтвердите')
    expect(transferParams(true, true)).toEqual({ valid_only: true })
    expect(transferParams(false, false)).toBeUndefined()
  })
})

describe('сумма перевода', () => {
  it.each(['9007199254740991.1', '9007199254740992', '0', '-1', '1e2', '0x10', '1.0', ''])(
    'отклоняет ввод %j',
    (source) => {
      expect(() => parseTransferAmount(source)).toThrow('целую сумму')
    },
  )

  it.each([
    ['1', 1],
    ['9007199254740991', Number.MAX_SAFE_INTEGER],
  ])('принимает целое %j', (source, amount) => {
    expect(parseTransferAmount(source)).toBe(amount)
  })
})
