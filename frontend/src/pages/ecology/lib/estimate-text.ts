export function estimateText(n: number) {
  return n.toLocaleString('ru-RU', { maximumSignificantDigits: 5 })
}
