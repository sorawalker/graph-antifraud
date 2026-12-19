import { defineConfig } from 'orval'

export default defineConfig({
  antifraud: {
    input: '../contracts/openapi.yaml',
    output: {
      target: 'src/shared/api/generated/api.ts',
      client: 'react-query',
      httpClient: 'fetch',
      urlEncodeParameters: true,
      override: {
        mutator: { path: './src/shared/api/client.ts', name: 'request' },
        fetch: { includeHttpResponseReturnType: false },
        query: { useMutation: false },
      },
    },
  },
})
