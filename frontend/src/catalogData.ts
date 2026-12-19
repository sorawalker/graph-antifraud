import type { components } from './schema'

type Version = components['schemas']['Version']
type Transfer = components['schemas']['Transfer']
export class CatalogInputError extends Error {}
export const defaultFilters = {
  query: '',
  format: '',
  category: '',
  kind: '',
  status: '',
  copies: '',
  min: '',
  max: '',
  accessedAfter: '',
  accessedBefore: '',
  inactive: '',
  sort: 'newest',
}

function versionOrder(a: Version, b: Version, order: string) {
  switch (order) {
    case 'name':
      return a.name.localeCompare(b.name, 'ru')
    case 'smallest':
      return a.bytes - b.bytes
    case 'largest':
      return b.bytes - a.bytes
    case 'accessed':
      return Date.parse(b.accessed_at) - Date.parse(a.accessed_at)
    case 'inactive':
      return Date.parse(a.accessed_at) - Date.parse(b.accessed_at)
    case 'modified':
      return Date.parse(b.modified_at) - Date.parse(a.modified_at)
    default:
      return Date.parse(b.created_at) - Date.parse(a.created_at)
  }
}

export function catalogRows(versions: Version[], filters: typeof defaultFilters) {
  const q = filters.query.trim().toLocaleLowerCase('ru')
  const after = filters.accessedAfter ? Date.parse(filters.accessedAfter + 'T00:00:00') : -Infinity
  const before = filters.accessedBefore ? new Date(filters.accessedBefore + 'T00:00:00') : null
  if (before) before.setDate(before.getDate() + 1)
  const inactiveBefore = filters.inactive ? Date.now() - Number(filters.inactive) * 86_400_000 : Infinity
  return versions
    .filter((v) => {
      const accessed = Date.parse(v.accessed_at)
      return (
        (!q ||
          [v.name, v.owner, v.department, v.id, v.sha256].some((field) =>
            field.toLocaleLowerCase('ru').includes(q),
          )) &&
        (!filters.format || v.format === filters.format) &&
        (!filters.category || v.category === filters.category) &&
        (!filters.kind || v.kind === filters.kind) &&
        (!filters.status || (filters.status === 'archive') === Boolean(v.archived_at)) &&
        (filters.copies !== 'duplicates' || Boolean(v.duplicate_of)) &&
        (filters.copies !== 'revisions' || v.revision > 1) &&
        (!filters.min || v.bytes >= Number(filters.min)) &&
        (!filters.max || v.bytes <= Number(filters.max)) &&
        accessed >= after &&
        accessed < (before?.getTime() ?? Infinity) &&
        accessed <= inactiveBefore
      )
    })
    .sort((a, b) => versionOrder(a, b, filters.sort))
}

const timestampPattern = /^(.*:\d{2})(?:[.,](\d+))?(Z|[+-]\d{2}:\d{2})$/i

function timestampParts(value: string) {
  const match = timestampPattern.exec(value)
  if (!match) return { whole: Date.parse(value), fraction: '' }
  return { whole: Date.parse(match[1] + match[3]), fraction: (match[2] ?? '').replace(/0+$/, '') }
}

function compareTransferTime(a: Transfer, b: Transfer) {
  const left = timestampParts(a.occurred_at)
  const right = timestampParts(b.occurred_at)
  if (left.whole !== right.whole) return left.whole - right.whole
  if (left.fraction === right.fraction) return 0
  return left.fraction < right.fraction ? -1 : 1
}

export function parseTransferAmount(value: string) {
  const error = 'Введите целую сумму от 1 до 9 007 199 254 740 991'
  if (!/^\d+$/.test(value)) throw new CatalogInputError(error)
  const amount = Number(value)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new CatalogInputError(error)
  return amount
}

export function transferRows(transfers: Transfer[], search: string, order: string) {
  const q = search.trim().toLocaleLowerCase('ru')
  return transfers
    .filter((t) =>
      [t.id, t.from, t.to, t.from_client, t.to_client, t.device, t.ip, t.currency].some((field) =>
        field.toLocaleLowerCase('ru').includes(q),
      ),
    )
    .sort((a, b) => {
      switch (order) {
        case 'largest':
          return b.amount_minor - a.amount_minor || a.currency.localeCompare(b.currency)
        case 'smallest':
          return a.amount_minor - b.amount_minor || a.currency.localeCompare(b.currency)
        case 'id':
          return a.id.localeCompare(b.id)
        case 'oldest':
          return compareTransferTime(a, b)
        default:
          return compareTransferTime(b, a)
      }
    })
}

export function transferMutation(
  version: string,
  transfer: string | null,
  dirty: boolean,
  confirmed: boolean,
) {
  if (dirty && !confirmed)
    throw new CatalogInputError('Подтвердите создание версии только из корректных строк')
  return (
    '/versions/' +
    encodeURIComponent(version) +
    '/transfers' +
    (transfer === null ? '' : '/' + encodeURIComponent(transfer)) +
    (dirty ? '?valid_only=true' : '')
  )
}
