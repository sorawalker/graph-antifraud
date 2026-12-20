// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { User, Version, VersionData } from '@/shared/api'
import { render } from './render'
import Catalog from '@/pages/catalog'

const id = '325a3587-e799-4daf-a692-5145cdd77f44'
const timestamp = '2026-10-25T10:00:00Z'
const quality = { total: 2, valid: 1, missing: 1, invalid: 0, conflict: 0, duplicates: 0 }
const version: Version = {
  id,
  series: id,
  revision: 1,
  format: 'csv',
  name: 'Проверка',
  category: 'training',
  department: 'Аналитика',
  kind: 'original',
  owner: 'owner',
  created_at: timestamp,
  modified_at: timestamp,
  accessed_at: timestamp,
  archived_at: null,
  bytes: 100,
  compressed_bytes: 90,
  sha256: 'hash',
  quality,
  import_us: 0,
  archive_days: 30,
  delete_days: 60,
}
const contents: VersionData = {
  quality,
  transfers: [
    {
      id: 'transfer-1',
      from: 'from-account',
      to: 'to-account',
      from_client: 'from-person',
      to_client: 'to-person',
      amount_minor: 11500,
      currency: 'RUB',
      occurred_at: '2026-10-25T10:00:08.123456789Z',
      device: '',
      ip: '',
    },
  ],
  issues: [{ row: 3, reason: 'Пропуск' }],
}
const user: User = { id: 'user', login: 'owner', role: 'analyst' }

function server(selected = version) {
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/versions' && init?.method === 'GET') return Response.json([selected])
    if (path === '/api/versions/' + id && init?.method === 'GET') return Response.json(contents)
    if (path === '/api/sample?format=csv&dirty=true')
      return Object.assign(
        new Response(null, { headers: { 'Content-Type': 'application/octet-stream' } }),
        { blob: async () => new Blob(['данные']) },
      )
    if (init?.method === 'POST' || init?.method === 'PUT' || init?.method === 'DELETE')
      return Response.json({ ...selected, id: 'new-version' })
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', request)
  return request
}

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
})
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  location.hash = ''
})

describe('каталог', () => {
  it('показывает сбой загрузки с повтором вместо пустой инвентаризации', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Ошибка каталога' }, { status: 500 })),
    )
    render(<Catalog user={user} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Ошибка каталога')
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy()
    expect(screen.queryByText('В каталоге пока нет наборов')).toBeNull()
  })

  it('сохраняет поиск по хешу при закрытых идентификаторах', async () => {
    server()
    render(<Catalog user={user} />)
    await screen.findByRole('link', { name: version.name })
    const trigger = screen.getByRole('button', { name: /Сведения о версии Проверка/ })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: version.sha256 } })
    expect(screen.getByRole('link', { name: version.name })).toBeTruthy()
    fireEvent.click(trigger)
    const preview = screen.getByRole('dialog', { name: 'Сведения о версии' })
    expect(preview.textContent).toContain(version.sha256)
    fireEvent.click(within(preview).getByRole('button', { name: 'Закрыть' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('оставляет аудитору просмотр карточки и переводов', async () => {
    const request = server()
    render(<Catalog id={id} user={{ ...user, role: 'auditor' }} />)
    expect(await screen.findByText('transfer-1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Добавить перевод' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Скачать исходник' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Запустить анализ' })).toBeNull()
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/versions/' + id, '/api/versions'])
  })

  it('показывает секунды и наносекунды перевода в таблице', async () => {
    server()
    render(<Catalog id={id} user={user} />)
    const table = await screen.findByLabelText('Таблица переводов')
    expect(within(table).getByText(/:08[.,]123456789/)).toBeTruthy()
  })

  it('при правке отклоняет дробь и отправляет точное целое после исправления', async () => {
    const request = server()
    render(<Catalog id={id} user={user} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Изменить перевод transfer-1' }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(
      dialog.getByRole('checkbox', { name: 'Создать версию только из строк, прошедших проверку' }),
    )
    const amountInput = dialog.getByLabelText('Сумма в минимальных единицах')
    const submit = dialog.getByRole('button', { name: 'Сохранить новую версию' })
    fireEvent.change(amountInput, { target: { value: '9007199254740991.1' } })
    fireEvent.click(submit)
    expect((await dialog.findByRole('alert')).textContent).toContain('Введите целую сумму')
    expect(document.activeElement).toBe(amountInput)
    expect(amountInput.getAttribute('aria-invalid')).toBe('true')
    expect(
      document.getElementById(amountInput.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toContain('Введите целую сумму')
    expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)

    fireEvent.change(amountInput, { target: { value: '9007199254740991' } })
    fireEvent.click(submit)
    await waitFor(() => {
      const sent = request.mock.calls.find(([, init]) => init?.method === 'PUT')
      expect(sent?.[1]?.body).toContain('"amount_minor":9007199254740991')
    })
  })

  it('при изменении грязной версии отправляет valid_only только после отметки', async () => {
    const request = server()
    render(<Catalog id={id} user={user} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить перевод transfer-1' }))
    const dialog = within(screen.getByRole('dialog'))
    const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Удалить в новой версии' })
    expect(submit.disabled).toBe(true)
    fireEvent.click(
      dialog.getByRole('checkbox', { name: 'Создать версию только из строк, прошедших проверку' }),
    )
    fireEvent.click(submit)
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/api/versions/' + id + '/transfers/transfer-1?valid_only=true',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    )
    await waitFor(() => expect(location.hash).toBe('#/catalog/new-version'))
  })

  it('отправляет удаление архивной версии администратором с подтверждением', async () => {
    const request = server({ ...version, archived_at: timestamp })
    render(<Catalog id={id} user={{ ...user, role: 'admin' }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить' }))
    const dialog = within(screen.getByRole('dialog'))
    const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Удалить версию' })
    expect(submit.disabled).toBe(true)
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(submit)
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/api/versions/' + id,
        expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ confirm: true }) }),
      ),
    )
  })

  it('передаёт демоданные CSV с ошибками через обычный импорт', async () => {
    const request = server()
    render(<Catalog id="import" user={user} />)
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Источник'), { target: { value: 'dirty' } })
    fireEvent.change(dialog.getByLabelText('Формат демоданных'), { target: { value: 'csv' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Импортировать' }))
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/api/versions',
        expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
      ),
    )
    const submitted = request.mock.calls.find(
      ([path, init]) => path === '/api/versions' && init?.method === 'POST',
    )
    expect((submitted?.[1]?.body as FormData).get('file')).toHaveProperty(
      'name',
      'Учебные переводы с ошибками.csv',
    )
  })

  it('показывает ошибку валидации метаданных в открытой форме', async () => {
    server()
    render(<Catalog id="import" user={user} />)
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Источник'), { target: { value: 'clean' } })
    fireEvent.change(dialog.getByLabelText('Подразделение'), { target: { value: '   ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Импортировать' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('Укажите подразделение')
  })
})
