export const categories = { training: 'Учебные', p2p: 'Переводы физлиц', business: 'Корпоративные' }
export const kinds = { original: 'Оригинал', backup: 'Резервная копия', derived: 'Производная' }
export const roles = { admin: 'Администратор', analyst: 'Аналитик', auditor: 'Аудитор' }
export const rules = { cycle: 'Цикл', transit: 'Транзит', shared: 'Общий признак' }
export const statuses = {
  new: 'Новый',
  review: 'На проверке',
  confirmed: 'Подтверждён',
  rejected: 'Отклонён',
}

const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
export function date(iso: string | null) {
  return iso ? dateTime.format(new Date(iso)) : '—'
}
export function num(n: number, digits = 2) {
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits })
}
export function pct(ratio: number) {
  return num(ratio * 100) + ' %'
}
export function bytes(value: number) {
  const units = ['Б', 'кБ', 'МБ', 'ГБ', 'ТБ', 'ПБ']
  let index = 0
  while (value >= 1000 && index < units.length - 1) {
    index++
    value /= 1000
  }
  return num(value) + ' ' + units[index]
}
export function amount(minor: number, currency: string) {
  const formatter = new Intl.NumberFormat('ru-RU', { style: 'currency', currency })
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2
  // Split before formatting to preserve cents near Number.MAX_SAFE_INTEGER.
  const scale = 10n ** BigInt(digits)
  const value = BigInt(minor)
  return formatter
    .formatToParts(value / scale)
    .map((part) =>
      part.type === 'fraction' ? (value % scale).toString().padStart(digits, '0') : part.value,
    )
    .join('')
}

const preciseTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium' })
export function operationTime(iso: string) {
  // Date carries milliseconds, but Cypher compares the entire RFC 3339 fraction.
  return preciseTime.format(new Date(iso)) + (iso.match(/\.\d+/)?.[0] ?? '')
}
