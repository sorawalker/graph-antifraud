import { describe, expect, it } from 'vitest'
import type { components } from '../src/schema'
import {
  catalogRows,
  defaultFilters,
  parseTransferAmount,
  transferMutation,
  transferRows,
} from '../src/catalogData'

type Version = components['schemas']['Version']
const oct = '2026-10-25T10:00:00+03:00'
const nov = '2026-11-25T10:00:00+03:00'
function version(id: string, format: 'csv' | 'json', bytes: number, accessed_at: string): Version {
  return {
    id,
    series: 'root',
    name: 'Операции',
    category: 'training',
    department: 'Аналитика',
    revision: 1,
    format,
    kind: 'original',
    owner: 'owner',
    created_at: oct,
    modified_at: oct,
    accessed_at,
    archived_at: null,
    bytes,
    compressed_bytes: 10,
    sha256: 'hash',
    quality: { total: 0, valid: 0, duplicates: 0, missing: 0, invalid: 0, conflict: 0 },
    import_us: 0,
    archive_days: 30,
    delete_days: 60,
  }
}

describe('инвентаризация', () => {
  const versions = [
    version('a', 'csv', 200, oct),
    version('b', 'json', 100, oct),
    version('c', 'csv', 110, nov),
    version('d', 'csv', 90, oct),
  ]
  it('совмещает формат, диапазон размера и дату последнего обращения', () => {
    expect(
      catalogRows(versions, {
        ...defaultFilters,
        format: 'csv',
        min: '100',
        accessedBefore: '2026-10-25',
      }).map((v) => v.id),
    ).toEqual(['a'])
  })
  it('сортирует по числовому размеру и сохраняет исходный порядок массива', () => {
    expect(catalogRows(versions, { ...defaultFilters, sort: 'smallest' }).map((v) => v.id)).toEqual([
      'd',
      'b',
      'c',
      'a',
    ])
    expect(versions.map((v) => v.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('отличает полную копию от новой версии', () => {
    const duplicate = { ...versions[1], duplicate_of: 'a' }
    const revision = { ...versions[2], revision: 2 }
    expect(catalogRows([duplicate, revision], { ...defaultFilters, copies: 'duplicates' })).toEqual([
      duplicate,
    ])
    expect(catalogRows([duplicate, revision], { ...defaultFilters, copies: 'revisions' })).toEqual([
      revision,
    ])
  })
})

describe('изменение переводов', () => {
  it('требует явного подтверждения отбора корректных строк', () => {
    expect(() => transferMutation('v', null, true, false)).toThrow('Подтвердите')
    expect(transferMutation('v', 'row-1', true, true)).toEqual(
      '/versions/v/transfers/row-1?valid_only=true',
    )
    expect(transferMutation('v', null, false, false)).toEqual('/versions/v/transfers')
  })
})

describe('сортировка по времени перевода', () => {
  const transfers = [
    ['later', '2026-10-25T10:00:00.123456789Z'],
    ['same-offset', '2026-10-25T13:00:00.123456788+03:00'],
    ['same-utc', '2026-10-25T10:00:00.123456788Z'],
    ['next', '2026-10-25T10:00:01Z'],
    ['trailing-zero', '2026-10-25T10:00:00.100Z'],
    ['short', '2026-10-25T10:00:00.1Z'],
    ['previous', '2026-10-25T09:59:59.999999999Z'],
  ].map(([id, occurred_at]) => ({
    id,
    occurred_at,
    from: '',
    to: '',
    from_client: '',
    to_client: '',
    amount_minor: 1,
    currency: 'RUB',
    device: '',
    ip: '',
  }))

  it('упорядочивает наносекунды и сохраняет порядок равных отметок с разными смещениями и дробями', () => {
    expect(transferRows(transfers, '', 'oldest').map((row) => row.id)).toEqual([
      'previous',
      'trailing-zero',
      'short',
      'same-offset',
      'same-utc',
      'later',
      'next',
    ])
    expect(transferRows(transfers, '', 'newest').map((row) => row.id)).toEqual([
      'next',
      'later',
      'same-offset',
      'same-utc',
      'trailing-zero',
      'short',
      'previous',
    ])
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
