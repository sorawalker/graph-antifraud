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

type Options = RequestInit & { sessionCheck?: boolean }
export async function responseFor(path: string, { sessionCheck, ...options }: Options) {
  const timeout = AbortSignal.timeout(135000)
  const response = await fetch(path, {
    ...options,
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  })
  if (!response.ok) {
    if (response.status === 401 && !sessionCheck) window.dispatchEvent(new Event('session-ended'))
    if (response.status === 403 && !sessionCheck) window.dispatchEvent(new Event('refresh-user'))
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

export async function request<T>(path: string, options: Options): Promise<T> {
  const response = await responseFor(path, options)
  if (response.status === 204) return undefined as T
  if (response.headers.get('content-type')?.startsWith('application/octet-stream'))
    return response.blob() as Promise<T>
  return response.json()
}

export function download(data: Blob, filename: string) {
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
