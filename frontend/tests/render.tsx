import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as renderView } from '@testing-library/react'
import type { ReactElement } from 'react'

export function render(view: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return renderView(view, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
}
