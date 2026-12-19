import { it, expect } from 'vitest'
import { readRoute, menu } from '../src/navigation'
it('limits administration to authorized roles and allows deep links', () => {
  expect(readRoute('#/users', 'analyst').page).toBe('forbidden')
  expect(readRoute('#/users', 'admin').page).toBe('users')
  expect(readRoute('#/audit', 'auditor').page).toBe('audit')
  expect(readRoute('#/catalog/import', 'auditor').page).toBe('forbidden')
  expect(readRoute('#/runs/new', 'auditor').page).toBe('forbidden')
  expect(menu('auditor').map((item) => item.path)).not.toContain('backups')
  const route = readRoute('#/signals/ab?run=ef', 'admin')
  expect(route.page).toBe('signals')
  expect(route.id).toBe('ab')
  expect(route.query.get('run')).toBe('ef')
  expect(readRoute('#/x/../../', 'admin').page).toBe('missing')
  expect(readRoute('', 'analyst').page).toBe('overview')
})
