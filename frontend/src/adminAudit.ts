import type { Schemas } from './api'
import { categories, num, roles, statuses } from './format'

const actions = new Map([
  ['bootstrap', 'Создание первого администратора'],
  ['register', 'Регистрация пользователя'],
  ['login', 'Вход в систему'],
  ['logout', 'Выход из системы'],
  ['role_change', 'Смена роли'],
  ['version.import', 'Импорт набора'],
  ['version.read', 'Просмотр версии'],
  ['version.edit', 'Изменение карточки версии'],
  ['version.archive', 'Архивация версии'],
  ['version.unarchive', 'Возврат версии из архива'],
  ['version.auto_archive', 'Автоматическая архивация'],
  ['version.delete', 'Удаление версии'],
  ['transfer.add', 'Добавление перевода'],
  ['transfer.edit', 'Изменение перевода'],
  ['transfer.remove', 'Удаление перевода'],
  ['analysis.request', 'Запуск анализа'],
  ['alert.read', 'Просмотр сигнала'],
  ['alert.decision', 'Решение по сигналу'],
  ['settings.update', 'Обновление правил хранения'],
  ['backup.full', 'Создание полной копии'],
  ['backup.incremental', 'Создание инкрементальной копии'],
  ['backup.verify', 'Контрольное восстановление'],
])

export function actionLabel(action: string) {
  return actions.get(action) ?? 'Другое действие'
}

export function auditDetail({ action, detail }: Schemas['AuditEvent']): string {
  if (action === 'role_change') {
    return detail.replace(/\b(admin|analyst|auditor)\b/g, (value) => roles[value as Schemas['Role']])
  }
  if (action === 'alert.decision') {
    return detail.replace(
      /\b(new|review|confirmed|rejected)\b/g,
      (value) => statuses[value as keyof typeof statuses],
    )
  }
  if (action === 'version.edit') {
    return detail.replace(
      / · (training|p2p|business)$/,
      (_, category: Schemas['Category']) => ` · ${categories[category]}`,
    )
  }
  if (action === 'settings.update') {
    const settings = /^\{\{(\d+) (\S+) (\S+)\} /.exec(detail)
    if (settings) {
      const [, days, price, energy] = settings
      const policies = Array.from(
        detail.matchAll(/\{(training|p2p|business) (\d+) (\d+)\}/g),
        ([, id, archive, keep]) =>
          `${categories[id as Schemas['Category']]} · архивация через ${num(Number(archive))} дн., хранение ${num(Number(keep))} дн.`,
      )
      return [
        `Порог неактивности ${num(Number(days))} дн.`,
        `${num(Number(price), 9)} ₽/ГБ в месяц`,
        `${num(Number(energy), 9)} кВт·ч/ГБ в месяц`,
        ...policies,
      ].join('\n')
    }
  }
  return detail
}
