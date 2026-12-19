import { useCallback, useEffect, useState } from 'react'
import type { components } from './schema'

export type Schemas = components['schemas']
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export class ApiError extends Error {
  status: number
  constructor(status: number, text: string) {
    super(text)
    this.status = status
  }
}

export function message(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Нет связи с сервером. Проверьте подключение и повторите попытку.'
}

async function request(path: string, method: Method = 'GET', body?: unknown, signal?: AbortSignal) {
  const form = body instanceof FormData
  const timeout = AbortSignal.timeout(135000)
  const response = await fetch('/api' + path, {
    method,
    body: form ? body : JSON.stringify(body),
    headers: body !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) {
    if (response.status === 401 && path !== '/me' && path !== '/login')
      window.dispatchEvent(new Event('session-ended'))
    if (response.status === 403) window.dispatchEvent(new Event('refresh-user'))
    const error = await response.json().catch(() => null)
    throw new ApiError(
      response.status,
      typeof error?.error === 'string'
        ? error.error
        : response.status === 413
          ? 'Файл слишком большой. Ограничение для файла — 5 МБ.'
          : 'Сервис временно недоступен. Повторите попытку.',
    )
  }
  return response
}

export async function api<T>(
  path: string,
  method: Method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await request(path, method, body, signal)
  return response.status === 204 ? (undefined as T) : response.json()
}

export async function blob(path: string) {
  return (await request(path)).blob()
}

export async function download(path: string, filename: string) {
  const data = await blob(path)
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useData<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>()
  const [revision, update] = useState(0)
  const [pending, setPending] = useState(false)
  const reload = useCallback(() => update((n) => n + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    setPending(true)
    api<T>(path, 'GET', undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ path, error: message(error) })
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false)
      })
    return () => controller.abort()
  }, [path, revision])
  const active = result?.path === path ? result : undefined
  return {
    data: active?.data,
    loading: !!path && (!active || pending),
    error: active?.error || '',
    reload,
  }
}
