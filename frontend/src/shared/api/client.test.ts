import { afterEach, expect, it, vi } from 'vitest'
import {
  deleteVersion,
  downloadSource,
  listVersions,
  importVersion,
  removeTransfer,
} from './generated/api'
import { ApiError } from './client'

afterEach(() => vi.unstubAllGlobals())

it('serializes the contract and handles an empty response', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  await expect(deleteVersion('1', { confirm: true })).resolves.toBeUndefined()
  expect(fetch).toHaveBeenCalledWith(
    '/api/versions/1',
    expect.objectContaining({
      method: 'DELETE',
      body: '{"confirm":true}',
      headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
    }),
  )
  await removeTransfer('1', 'A/B ?')
  expect(fetch.mock.calls[1][0]).toBe('/api/versions/1/transfers/A%2FB%20%3F')
})

it('preserves the uploaded filename and lets the browser choose the multipart boundary', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: '1' }))
  vi.stubGlobal('fetch', fetch)
  const file = new File(['a,b'], 'test.csv')
  await importVersion({ file, department: 'Кафедра' })
  const options = fetch.mock.calls[0][1]
  expect(options.body.get('file').name).toBe('test.csv')
  expect(options.body.get('department')).toBe('Кафедра')
  expect(new Headers(options.headers).has('Content-Type')).toBe(false)
})

it('preserves the exact source bytes when downloading a file', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('a,b\r\n', { headers: { 'content-type': 'application/octet-stream' } }),
      ),
  )
  const data: Blob = await downloadSource('1')
  expect(await data.text()).toBe('a,b\r\n')
})

it('returns actionable errors for both API and reverse proxy failures', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'Версия в архиве' }, { status: 409 }))
      .mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 })),
  )
  await expect(listVersions()).rejects.toMatchObject({ status: 409, message: 'Версия в архиве' })
  await expect(listVersions()).rejects.toThrow(ApiError)
})
it('saves the exported report verbatim without rounding large integer totals', async () => {
  const { exportDashboardFile } = await import('./report')
  const report = '{\n  "bytes": 9007199254740993\n}'
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(report, { headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fetch)
  expect(await (await exportDashboardFile()).text()).toBe(report)
  expect(fetch.mock.calls[0][0]).toBe('/api/dashboard/export')
})
