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

test('Системная тема и выбор пользователя сохраняются при входе и перезагрузке', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'dark', { timeout: 2000 })
  await button(page, 'Светлая тема').click()
  await login(page)
  await expect(root).toHaveAttribute('data-theme', 'light')
  await link(page, 'Об авторе').click()
  await expect(page.locator('.author')).toBeVisible()
  await button(page, 'Тёмная тема').click()
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.author')).toBeVisible()
})

test('Повторный вход в раздел сохраняет данные до завершения фонового запроса', async ({ page }) => {
  const author = { name: 'Первый Автор', group: 'ИД', university: 'Вуз', contact: 'https://example.org' }
  await page.route('**/api/me', (route) =>
    route.fulfill({ json: { id: 'one', role: 'analyst', login: 'test' } }),
  )
  await page.route('**/api/versions', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/author', (route) => route.fulfill({ json: author }))
  await page.goto('/#/author')
  const heading = page.getByRole('heading', { name: author.name })
  await expect(heading).toBeVisible()
  await link(page, 'Наборы данных').click()
  await expect(page.getByLabel('Поиск', { exact: true })).toBeVisible()

  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/author', async (route) => {
    await pending
    await route.fulfill({ json: { ...author, name: 'Обновлённый Автор' } })
  })
  const request = page.waitForRequest('**/api/author')
  await link(page, 'Об авторе').click()
  await request
  try {
    expect(await heading.isVisible()).toBe(true)
    await expect(page.locator('.skeleton')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByRole('heading', { name: 'Обновлённый Автор' })).toBeVisible()
})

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
  const transferSelect = page.locator('.evidence-graph select')
  const selectedId = await evidence.nth(1).innerText()
  const expand = button(page, 'Развернуть граф')
  await expand.click()
  await expect(dialog(page).getByRole('button', { name: 'Свернуть граф' })).toBeVisible()
  await expect(transferSelect).toHaveValue(selectedId)
  await page.keyboard.press('Escape')
  await expect(expand).toBeFocused()
  await expect(transferSelect).toHaveValue(selectedId)
  if (
    await page.evaluate(() => matchMedia('(not (pointer: coarse)) and (forced-colors: none)').matches)
  ) {
    const picker = page.locator(':is(.evidence-graph select:open, .select-menu:popover-open)')
    await transferSelect.click()
    await expect(picker).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect(transferSelect).toHaveValue(selectedId)
  }
  await button(page, 'Увеличить масштаб').click()
  const zoom = page.locator('.evidence-graph__zoom span')
  const scale = await zoom.innerText()
  const theme = await page.locator('html').getAttribute('data-theme')
  await page.locator('.theme-toggle').click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme!)
  await expect(zoom).toHaveText(scale)
  await expect(evidence.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 375, height: 812 })
  const focus = button(page, 'Фокус на переводе')
  await focus.click()
  await expect(focus).toHaveAttribute('aria-pressed', 'true')
  await transferSelect.selectOption({ index: 1 })
  await expect(evidence.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(focus).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: 'Область графа' }).press('Home')
  await expect(focus).toHaveAttribute('aria-pressed', 'false')
  await transferSelect.selectOption(selectedId)
  await page.setViewportSize({ width: 1366, height: 850 })
  await expect(evidence.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await transferSelect.selectOption('')
  await expect(page.locator('.signal-evidence [aria-pressed=true]')).toHaveCount(0)
  await expect(transferSelect).toHaveValue('')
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
  await page.setViewportSize({ width: 375, height: 540 })
  const amountInput = form.getByLabel('Сумма в минимальных единицах')
  await amountInput.fill('0')
  await form.getByRole('button', { name: 'Сохранить новую версию' }).click()
  await expect(amountInput).toBeFocused()
  await expect(amountInput).toBeInViewport({ ratio: 1 })
  await expect(amountInput).toHaveAttribute('aria-invalid', 'true')
  await page.setViewportSize({ width: 1366, height: 850 })
  await amountInput.fill('170030')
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
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page)
  await expect(page.locator('.inventory-meta')).toBeVisible()
  await expect(page.locator('.inventory-meta')).not.toContainText('PostgreSQL')
  await button(page, 'Открыть меню').press('Enter')
  await expect(link(page, 'Обзор')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Открыть меню')).toBeFocused()
  await button(page, 'Открыть меню').click()
  await link(page, 'Об авторе').click()
  await expect(page.getByText('Как связаться')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Опыт/ })).toHaveCount(0)
  await expect(page.getByText('Начало работы')).toBeVisible()
  await expect(page.getByText('Завершение')).toBeVisible()
  await expect(page.locator('main')).toBeFocused()
  await page.goto('/#/catalog/import')
  const form = dialog(page)
  await form
    .locator('input[type=file]')
    .setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await form.getByRole('button', { name: 'Импортировать' }).click()
  await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(form.getByRole('button', { name: 'Импортировать' })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await page.goto('/#/settings')
  const retention = page.locator('[name=business-delete]')
  await retention.fill('2')
  await retention.press('Enter')
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await retention.press('Enter')
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await page.goto('/#/not-a-route')
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

test('Таблицы доступны целиком на телефоне, планшете и рабочей станции', async ({ page }) => {
  await login(page)
  for (const route of ['catalog', 'runs', 'signals', 'ecology', 'users', 'backups', 'audit']) {
    const previous = await page.title()
    await page.goto('/#/' + route)
    await expect(page).not.toHaveTitle(previous)
    const table = page.getByRole('table').first()
    if (route === 'users') await expect(table).toBeVisible()
    else await expect(page.locator('table:visible, .empty:visible').first()).toBeVisible()
    const hasRows = await page.locator('table:visible').count()
    for (const width of [375, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 850 })
      if (hasRows) {
        await expect(table.getByRole('columnheader').first()).toBeAttached()
        await expect(table.getByRole('row').nth(1).getByRole('cell').first()).toBeVisible()
      }
      if (route === 'audit' && hasRows) {
        const dateFits = await table
          .locator('tbody td')
          .first()
          .evaluate((cell) => {
            const text = cell.firstChild
            if (!(text instanceof Text) || text.length < 10) return false
            const range = document.createRange()
            range.setStart(text, 0)
            range.setEnd(text, 10)
            return range.getClientRects().length === 1
          })
        expect(dateFits, 'Календарная дата ' + width).toBe(true)
      }
      const overflow = await page
        .locator('html, .table-scroll')
        .evaluateAll((els) =>
          els
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.tagName + '.' + el.className),
        )
      expect(overflow, route + ' ' + width).toEqual([])
    }
  }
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
  await expect(dialog(page).getByLabel('Источник')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(link(page, 'Импортировать')).toBeFocused()
  await expect(search).toHaveValue('Фильтр после отмены')
  await link(page, 'Об авторе').click()
  await expect(page.getByText('Как связаться')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Открыть меню').click()
  await link(page, 'Обзор').click()
  await expect(page.getByRole('heading', { name: 'Обзор', exact: true })).toBeVisible()
  await expect(button(page, 'Открыть меню')).toBeVisible()
})

test('Скрытое меню, быстрый переход и независимое мобильное меню', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await login(page)
  const navigation = page.getByRole('navigation', { name: 'Разделы' })
  await navigation.getByText('Расследования', { exact: true }).click()
  await expect(link(page, 'Сигналы')).toBeHidden()
  await button(page, 'Скрыть меню').click()
  await page.reload()
  await expect(button(page, 'Показать меню')).toBeVisible()
  await expect(navigation).toBeHidden()
  await page.keyboard.press('Control+k')
  const search = dialog(page).getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('сигн')
  await search.press('Enter')
  await expect(page.getByRole('heading', { name: 'Сигналы', exact: true })).toBeVisible()
  await expect(navigation).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Открыть меню').click()
  await expect(link(page, 'Сигналы')).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 768 })
  await button(page, 'Показать меню').click()
  await expect(navigation).toBeVisible()
})
