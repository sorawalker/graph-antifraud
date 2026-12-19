import type { User, Role } from '@/shared/api'

export type { User, Role }

export const roles = {
  admin: 'Администратор',
  analyst: 'Аналитик',
  auditor: 'Аудитор',
} satisfies Record<Role, string>
