import { describe, expect, it } from 'vitest'
import type { components } from '../src/schema'
import { graphPositions, projectGraph } from '../src/graph'

type Transfer = components['schemas']['Transfer']

function tx(id: string, from: string, to: string, device = '', ip = ''): Transfer {
  return {
    id,
    from,
    to,
    from_client: from,
    to_client: to,
    amount_minor: 12549,
    currency: 'RUB',
    occurred_at: '2026-01-01T10:00:00Z',
    device,
    ip,
  }
}

describe('граф доказательств', () => {
  it('сохраняет направление и отдельный выбор параллельных операций', () => {
    const data = projectGraph('cycle', [tx('p1', 'A', 'B'), tx('p2', 'A', 'B'), tx('p3', 'B', 'A')])
    expect(data.nodes.map((node) => node.data.id)).toEqual(['account:A', 'account:B'])
    expect(data.edges.map((edge) => edge.data)).toMatchObject([
      { id: 'transfer:p1', source: 'account:A', target: 'account:B' },
      { id: 'transfer:p2', source: 'account:A', target: 'account:B' },
      { id: 'transfer:p3', source: 'account:B', target: 'account:A' },
    ])
  })

  it('добавляет общий IP только в связке с одним получателем', () => {
    const ip = '192.0.2.1'
    const transfers = [tx('p1', 'A', 'Z', '', ip), tx('p2', 'B', 'Z', '', ip)]
    const data = projectGraph('shared', transfers)
    expect(data.shared?.kind).toBe('ip')
    expect(data.edges.find((edge) => edge.classes === 'ip-recipient')?.data).toMatchObject({
      source: data.shared?.id,
      target: 'account:Z',
    })
    expect(projectGraph('shared', [transfers[0], tx('p2', 'B', 'X', '', ip)]).shared).toBeUndefined()
    expect(projectGraph('transit', transfers).shared).toBeUndefined()
  })

  it('показывает общее устройство для разных получателей и отдаёт ему приоритет', () => {
    const a = tx('p1', 'A', 'Y', 'mobile-1', '192.0.2.1')
    const b = tx('p2', 'B', 'Z', 'mobile-1', '192.0.2.1')
    expect(projectGraph('shared', [a, b]).shared?.kind).toBe('device')
    const sameRecipient = projectGraph('shared', [a, { ...b, to: 'Y' }])
    expect(sameRecipient.shared?.kind).toBe('device')
    expect(sameRecipient.edges.some((edge) => edge.classes === 'ip-recipient')).toBe(false)
  })

  it('детерминированно складывает транзитный путь в две колонки на узком экране', () => {
    const data = projectGraph('transit', [tx('p1', 'A', 'B'), tx('p2', 'B', 'C'), tx('p3', 'C', 'D')])
    const narrow = graphPositions('transit', data, true)
    expect(graphPositions('transit', data, true)).toEqual(narrow)
    expect(Object.keys(narrow)).toHaveLength(4)
    expect(narrow['account:A'].x).toBeLessThan(narrow['account:B'].x)
    expect(narrow['account:C'].y).toBeGreaterThan(narrow['account:B'].y)
    expect(narrow['account:C'].x).toBe(narrow['account:B'].x)
    expect(graphPositions('transit', data, false)['account:C'].y).toBe(0)
  })

  it('размещает признак над отправителями, а получателя отделяет по горизонтали', () => {
    const data = projectGraph('shared', [tx('p1', 'A', 'Z', 'd'), tx('p2', 'B', 'Z', 'd')])
    const positions = graphPositions('shared', data, true)
    expect(positions['device:d'].y).toBeLessThan(positions['account:A'].y)
    expect(positions['account:A'].x).toBeLessThan(positions['account:Z'].x)
    expect(positions['account:A'].y).toBeLessThan(positions['account:B'].y)
  })
})

it('follows the recorded IP reason when a larger device group overlaps it', () => {
  const rows = ['A', 'B', 'C'].map((from, i) => tx(String(i), from, 'Z', 'phone', '192.0.2.1'))
  expect(projectGraph('shared', rows, 'ip').shared?.kind).toBe('ip')
  expect(projectGraph('shared', rows, 'device').shared?.kind).toBe('device')
})
