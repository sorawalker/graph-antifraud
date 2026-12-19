import { useQueryClient } from '@tanstack/react-query'
import { getListVersionsQueryKey } from '@/shared/api'

export function useInvalidateVersions() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: getListVersionsQueryKey() })
  }
}
