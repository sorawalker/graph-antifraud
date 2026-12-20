export class CatalogInputError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

export function field(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim()
}

export function parseTransferAmount(value: string) {
  const error = 'Введите целую сумму от 1 до 9 007 199 254 740 991'
  if (!/^\d+$/.test(value)) throw new CatalogInputError(error, 'amount_minor')
  const amount = Number(value)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new CatalogInputError(error, 'amount_minor')
  return amount
}

export function transferParams(dirty: boolean, confirmed: boolean) {
  if (dirty && !confirmed)
    throw new CatalogInputError('Подтвердите создание версии только из корректных строк')
  return dirty ? { valid_only: true } : undefined
}
