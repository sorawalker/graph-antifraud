import { useQueryClient } from '@tanstack/react-query'
import { getGetVersionDataQueryKey, getListVersionsQueryKey, type Version } from '@/shared/api'

export function useInvalidateVersions() {
  const client = useQueryClient()
  return (deletedId?: string) => {
    if (deletedId) {
      client.removeQueries({ queryKey: getGetVersionDataQueryKey(deletedId), exact: true })
      client.setQueryData<Version[]>(getListVersionsQueryKey(), (versions) =>
        versions?.filter((version) => version.id !== deletedId),
      )
    }
    void client.invalidateQueries({ queryKey: getListVersionsQueryKey() })
  }
}
