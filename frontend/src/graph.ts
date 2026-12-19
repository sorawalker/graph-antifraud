import type { EdgeDefinition, NodeDefinition, Position } from 'cytoscape'
import type { components } from './schema'
import { amount } from './format'

type Rule = components['schemas']['Rule']
type Transfer = components['schemas']['Transfer']

const accountId = (id: string) => `account:${id}`
export const transferId = (id: string) => `transfer:${id}`

const shorten = (value: string, limit: number) => {
  const chars = Array.from(value)
  return chars.length <= limit
    ? value
    : `${chars.slice(0, limit - 5).join('')}…${chars.slice(-4).join('')}`
}

export function projectGraph(
  rule: Rule,
  transfers: Transfer[],
  sharedBy?: components['schemas']['Alert']['shared_by'],
) {
  const nodes: NodeDefinition[] = []
  const edges: EdgeDefinition[] = []
  const accounts = new Set<string>()
  const senders = new Set<string>()
  const recipients = new Set<string>()

  for (const transfer of transfers) {
    accounts.add(transfer.from)
    accounts.add(transfer.to)
    senders.add(transfer.from)
    recipients.add(transfer.to)
    edges.push({
      classes: 'transfer',
      data: {
        id: transferId(transfer.id),
        operationId: transfer.id,
        source: accountId(transfer.from),
        target: accountId(transfer.to),
        label: amount(transfer.amount_minor, transfer.currency),
      },
    })
  }

  for (const account of accounts) {
    nodes.push({
      classes: 'account',
      data: { id: accountId(account), label: shorten(account, 14) },
    })
  }

  const first = transfers[0]
  let shared: { id: string; kind: 'device' | 'ip'; value: string } | undefined
  if (rule === 'shared' && first && transfers.length > 1) {
    // Only older responses need the device-first fallback for identical evidence.
    if (
      sharedBy !== 'ip' &&
      first.device &&
      transfers.every((transfer) => transfer.device === first.device)
    ) {
      shared = { kind: 'device', value: first.device, id: `device:${first.device}` }
    } else if (
      sharedBy !== 'device' &&
      first.ip &&
      recipients.size === 1 &&
      transfers.every((transfer) => transfer.ip === first.ip)
    ) {
      shared = { kind: 'ip', value: first.ip, id: `ip:${first.ip}` }
    }
  }

  if (shared) {
    nodes.push({
      classes: `artifact artifact-${shared.kind}`,
      data: { id: shared.id, label: shorten(shared.value, 19) },
    })
    for (const sender of senders) {
      edges.push({
        classes: `association association-${shared.kind}`,
        data: { id: `assoc:${sender}`, source: accountId(sender), target: shared.id },
      })
    }
    if (shared.kind === 'ip' && first) {
      edges.push({
        classes: 'ip-recipient',
        data: { id: 'ip-recipient', source: shared.id, target: accountId(first.to) },
      })
    }
  }

  return {
    nodes,
    edges,
    shared,
    accounts: [...accounts],
    senders: [...senders],
    recipients: [...recipients],
  }
}

export function graphPositions(
  rule: Rule,
  { accounts, senders, recipients, shared }: ReturnType<typeof projectGraph>,
  narrow: boolean,
): Record<string, Position> {
  const positions: Record<string, Position> = {}

  if (rule === 'cycle') {
    const radius = narrow ? 78 : 180
    accounts.forEach((id, index) => {
      const angle = (2 * Math.PI * index) / accounts.length
      positions[accountId(id)] = { x: radius * Math.cos(angle), y: 108 * Math.sin(angle) }
    })
  } else if (rule === 'shared') {
    const gap = narrow ? 84 : 202
    const recipientOnly = recipients.filter((id) => !senders.includes(id))
    const top = shared ? 80 : 0
    for (const [ids, x] of [
      [senders, -gap],
      [recipientOnly, gap],
    ] as const) {
      ids.forEach((id, index) => {
        positions[accountId(id)] = {
          x,
          y: top + ((Math.max(senders.length, recipientOnly.length) - ids.length) / 2 + index) * 67,
        }
      })
    }
    if (shared) positions[shared.id] = { x: 0, y: 0 }
  } else {
    const columns = narrow ? 2 : 3
    const step = narrow ? 164 : 218
    accounts.forEach((id, index) => {
      const row = Math.floor(index / columns)
      const column = index % columns
      positions[accountId(id)] = {
        x: (row % 2 ? columns - 1 - column : column) * step,
        y: row * (narrow ? 102 : 128),
      }
    })
  }

  return positions
}
