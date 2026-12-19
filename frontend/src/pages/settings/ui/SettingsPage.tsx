import { useGetSettings } from '@/shared/api'
import { Loading, Notice } from '@/shared/ui'
import { SettingsForm } from './SettingsForm'

export function SettingsPage({ editable }: { editable: boolean }) {
  const { data, error, isPending, isFetching, refetch } = useGetSettings()
  if (!data)
    return (
      <>
        {isPending && <Loading variant="form">Загружаем правила хранения…</Loading>}
        <Notice error={error} retry={() => void refetch()} />
      </>
    )
  return (
    <>
      <Notice error={error} retry={() => void refetch()} />
      <SettingsForm
        editable={editable}
        initial={data}
        refreshing={isFetching}
        refresh={() => void refetch()}
        key={JSON.stringify(data)}
      />
    </>
  )
}
