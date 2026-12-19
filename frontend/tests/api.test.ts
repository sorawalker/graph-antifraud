import { expect, it, vi } from 'vitest'
import { api, ApiError } from '../src/api'
import { amount, bytes, pct } from '../src/format'
it('sends JSON only for structured input and handles empty responses', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  await expect(api('/versions/1', 'DELETE', { confirm: true })).resolves.toBeUndefined()
  expect(fetch).toHaveBeenCalledWith(
    '/api/versions/1',
    expect.objectContaining({
      method: 'DELETE',
      body: '{"confirm":true}',
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  const form = new FormData()
  await api('/versions', 'POST', form)
  expect(fetch.mock.calls[1][1].body).toBe(form)
  expect(fetch.mock.calls[1][1].headers).toBeUndefined()
})
it('returns actionable errors for both API and reverse proxy failures', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'Версия в архиве' }, { status: 409 }))
      .mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 })),
  )
  await expect(api('/versions')).rejects.toMatchObject({ status: 409, message: 'Версия в архиве' })
  await expect(api('/versions')).rejects.toThrow(ApiError)
})
it('formats minor units exactly and uses decimal units for storage', () => {
  expect(amount(110, 'RUB')).toContain('1,10')
  expect(amount(90, 'JPY')).not.toContain(',')
  expect(amount(901, 'KWD')).toContain('0,901')
  expect(amount(Number.MAX_SAFE_INTEGER, 'RUB')).toContain(',91')
  expect(bytes(1e9)).toMatch(/1\sГБ/)
  expect(pct(0.31234)).toContain('31,23')
})

it('retains the fractional seconds used by the graph rules', async () => {
  const { operationTime } = await import('../src/format')
  expect(operationTime('2025-01-15T00:01:02.000000001Z')).toContain(':02.000000001')
  expect(operationTime('2025-01-15T00:01:02Z')).toMatch(/:02$/)
})
