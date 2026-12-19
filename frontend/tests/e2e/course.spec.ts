import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const adminPassword = readFileSync('../dev/local/admin.env', 'utf8').trim().split('=')[1]
const password = randomUUID()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')

async function login(page: Page, login = 'admin', register = false) {
  await page.goto('/#/overview')
  if (register) await button(page, 'Зарегистрироваться').click()
  await page.getByLabel('Логин').fill(login)
  await page.getByLabel('Пароль', { exact: true }).fill(login === 'admin' ? adminPassword : password)
  await button(page, register ? 'Создать аккаунт' : 'Войти').click()
  await expect(page.getByRole('heading', { name: 'Обзор', exact: true })).toBeVisible()
}

test('Анализ, решения, полный и инкрементальный снимки, контроль восстановления', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy')) errors.push(m.text())
  })
  await login(page)
  await link(page, 'Наборы данных').click()
  await link(page, 'Импортировать').click()
  const form = dialog(page)
  await form
    .locator('input[type=file]')
    .setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await form.getByRole('button', { name: 'Импортировать' }).click()
  await expect(form.getByRole('alert')).toBeVisible()
  await form.getByLabel('Источник').selectOption('clean')
  const name = 'Переводы <i>проверка</i>'
  await form.getByLabel('Название').fill(name)
  await form.getByRole('button', { name: 'Импортировать' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.locator('h2 i')).toHaveCount(0)
  const sourceURL = page.url()
  await link(page, 'Запустить анализ').click()
  await form.getByRole('button', { name: 'Запустить анализ' }).click()
  await page
    .getByRole('link', { name: /\d+ сигнал/ })
    .first()
    .click({ timeout: 75000 })
  await page.getByRole('link', { name: 'Открыть', exact: true }).first().click()
  await expect(page.locator('.evidence-graph canvas').first()).toBeVisible()
  const evidence = page.locator('.signal-evidence tbody button')
  await evidence.nth(1).click()
  await expect(evidence.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.evidence-graph select')).toHaveValue(await evidence.nth(1).innerText())
  await page.locator('.evidence-graph select').selectOption('')
  await expect(page.locator('.signal-evidence [aria-pressed=true]')).toHaveCount(0)
  await expect(page.locator('.evidence-graph select')).toHaveValue('')
  await button(page, 'Взять на проверку').click()
  await button(page, 'Подтвердить').click()
  await expect(page.getByText('Подтверждён', { exact: true })).toBeVisible()
  await link(page, 'Резервные копии').click()
  await button(page, 'Создать копию').click()
  await expect(page.getByRole('button', { name: /Проверить копию/ })).toHaveCount(1)
  await page.goto(sourceURL)
  await page
    .getByRole('button', { name: /Изменить перевод/ })
    .first()
    .click()
  await form.getByLabel('Сумма в минимальных единицах').fill('170030')
  await form.getByRole('button', { name: 'Сохранить новую версию' }).click()
  await expect(page.getByText('Версия 2', { exact: true }).first()).toBeVisible()
  expect(page.url()).not.toBe(sourceURL)
  const editedURL = page.url()
  await link(page, 'Резервные копии').click()
  await page.getByLabel('Тип резервной копии').selectOption('incremental')
  await button(page, 'Создать копию').click()
  const checks = page.getByRole('button', { name: /Проверить копию/ })
  await expect(checks).toHaveCount(2)
  await checks.first().click()
  await expect(page.getByText('Восстановление проверено')).toBeVisible({ timeout: 60000 })
  await link(page, 'Экология данных').click()
  const downloading = page.waitForEvent('download')
  await button(page, 'Скачать отчёт').click()
  const report = JSON.parse(readFileSync(await (await downloading).path(), 'utf8'))
  expect(report.confirmed).toBe(1)
  expect(report.report.objects).toBe(2)
  await page.goto(editedURL)
  for (const [trigger, submit] of [
    ['Архивировать', 'Архивировать версию'],
    ['Удалить', 'Удалить версию'],
  ]) {
    await button(page, trigger).click()
    const send = form.getByRole('button', { name: submit })
    await expect(send).toBeDisabled()
    await form.getByRole('checkbox').check()
    await send.click()
    await expect(form).not.toBeVisible()
  }
  await expect(page.getByRole('heading', { name: 'Инвентаризация' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Регистрация, смена роли и ограничения аудитора', async ({ page, browser }) => {
  const loginName = 'viewer-' + randomUUID().slice(0, 8)
  await login(page, loginName, true)
  const admin = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    await login(admin)
    await link(admin, 'Пользователи').click()
    await admin.getByLabel('Новая роль для ' + loginName).selectOption('auditor')
    const row = admin.getByRole('row').filter({ hasText: loginName })
    const changed = admin.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/api/users/'),
    )
    await row.getByRole('button', { name: 'Сохранить роль' }).click()
    expect((await changed).ok()).toBeTruthy()
    expect((await page.request.post('/api/backups', { data: { kind: 'full' } })).status()).toBe(403)
    await page.reload()
    await link(page, 'Журнал действий').click()
    await expect(page.getByRole('region', { name: 'События журнала' })).toBeVisible()
    await link(page, 'Наборы данных').click()
    await expect(page.getByRole('heading', { name: 'Инвентаризация' })).toBeVisible()
    await expect(link(page, 'Импортировать')).toHaveCount(0)
    await page.goto('/#/users')
    await expect(page.getByRole('heading', { name: 'Нет доступа' })).toBeVisible()
    await button(page, 'Выйти').click()
    await expect(page.getByLabel('Логин')).toBeVisible()
    expect((await page.request.get('/api/dashboard')).status()).toBe(401)
  } finally {
    await admin.close()
  }
})

test('Навигация на узком экране и неизвестный адрес', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  await button(page, 'Открыть меню').click()
  await link(page, 'Об авторе').click()
  await expect(page.getByText('Как связаться')).toBeVisible()
  await page.goto('/#/not-a-route')
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('Отмена импорта сохраняет фильтры, меню соответствует ширине окна', async ({ page }) => {
  await login(page)
  await expect(page.locator('button.mobile').first()).toBeHidden()
  await expect(page.locator('button.mobile').last()).toBeHidden()
  await link(page, 'Наборы данных').click()
  const search = page.getByPlaceholder('Название, владелец, SHA-256')
  await search.fill('Фильтр после отмены')
  await link(page, 'Импортировать').click()
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(search).toHaveValue('Фильтр после отмены')
  await link(page, 'Об авторе').click()
  await expect(page.getByText('Как связаться')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Открыть меню').click()
  await link(page, 'Обзор').click()
  await expect(page.getByRole('heading', { name: 'Обзор', exact: true })).toBeVisible()
  await expect(button(page, 'Открыть меню')).toBeVisible()
})
