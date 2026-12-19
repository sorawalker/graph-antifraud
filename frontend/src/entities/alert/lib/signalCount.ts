import { num } from '@/shared/lib'

const plurals = new Intl.PluralRules('ru')
export function signalCount(n: number) {
  const form = plurals.select(n)
  return num(n) + ' ' + (form === 'one' ? 'сигнал' : form === 'few' ? 'сигнала' : 'сигналов')
}
