import { statuses } from '@/entities/alert'
import { categories } from '@/entities/dataset'
import { roles } from '@/entities/user'
import type { AuditEvent, Category, Role } from '@/shared/api'
import { date, num } from '@/shared/lib'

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

function actionLabel(action: string) {
  return actions.get(action) ?? `Другое действие (${action})`
}

function auditDetail({ action, detail }: AuditEvent): string {
  if (action === 'role_change') {
    return detail.replace(/\b(admin|analyst|auditor)\b/g, (value) => roles[value as Role])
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
      (_, category: Category) => ` · ${categories[category]}`,
    )
  }
  if (action === 'settings.update') {
    const settings = /^\{\{(\d+) (\S+) (\S+)\} /.exec(detail)
    if (settings) {
      const [, days, price, energy] = settings
      const policies = Array.from(
        detail.matchAll(/\{(training|p2p|business) (\d+) (\d+)\}/g),
        ([, id, archive, keep]) =>
          `${categories[id as Category]} · архивация через ${num(Number(archive))} дн., хранение ${num(Number(keep))} дн.`,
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

export function searchAudit(data: AuditEvent[], query: string) {
  const terms = query.toLocaleLowerCase('ru').trim().split(/\s+/).filter(Boolean)
  return data
    .map((event) => ({
      ...event,
      label: actionLabel(event.action),
      description: auditDetail(event),
      time: date(event.created_at),
    }))
    .filter((event) => {
      const searchable = [
        event.label,
        event.action,
        event.user,
        event.description,
        event.time,
        event.detail,
      ]
        .join(' ')
        .toLocaleLowerCase('ru')
      return terms.every((term) => searchable.includes(term))
    })
}
