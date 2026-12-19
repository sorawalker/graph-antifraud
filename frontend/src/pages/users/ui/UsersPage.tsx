import { useState } from 'react'
import { roles } from '@/entities/user'
import { changeRole, useListUsers, type Role, type User } from '@/shared/api'
import { Empty, Loading, Notice, notify } from '@/shared/ui'

export function UsersPage({ user, refreshUser }: { user: User; refreshUser: () => void }) {
  const { data, error, isPending, isFetching, refetch } = useListUsers()
  const [drafts, setDrafts] = useState<Partial<Record<string, Role>>>({})
  const [pending, setPending] = useState<string>()
  const [saveError, setSaveError] = useState<unknown>(null)

  async function save(account: User, role: Role) {
    setPending(account.id)
    setSaveError(null)
    try {
      await changeRole(account.id, { role })
      if (account.id === user.id) refreshUser()
      void refetch()
      notify('Роль пользователя обновлена')
    } catch (error) {
      setSaveError(error)
    } finally {
      setPending(undefined)
    }
  }

  const adminCount = data?.filter((account) => account.role === 'admin').length
  return (
    <div className="stack wrap-anywhere">
      <Notice error={error} retry={() => void refetch()} />
      <Notice error={saveError} />
      {isPending && <Loading />}
      {data?.length === 0 && <Empty title="Пользователей пока нет" />}
      {!!data?.length && (
        <section className="panel" aria-label="Учётные записи">
          <div className="pad">
            <h2>Учётные записи</h2>
            <p className="muted small section-description">
              Администратор управляет доступом, аналитик работает с данными, аудитор просматривает журнал
              действий.
            </p>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Логин</th>
                  <th scope="col">Текущая роль</th>
                  <th scope="col">Назначение роли</th>
                </tr>
              </thead>
              <tbody>
                {data.map((account) => {
                  const role = drafts[account.id] ?? account.role
                  const isLastAdmin = account.role === 'admin' && adminCount === 1
                  return (
                    <tr key={account.id}>
                      <th scope="row">
                        {account.login}{' '}
                        {account.id === user.id && <span className="muted small">Вы</span>}
                      </th>
                      <td>
                        <span className={`tag${account.role === 'admin' ? ' blue' : ''}`}>
                          {roles[account.role]}
                        </span>
                      </td>
                      <td>
                        {isLastAdmin ? (
                          <span className="muted small">Последний администратор</span>
                        ) : (
                          <div className="row">
                            <select
                              aria-label={`Новая роль для ${account.login}`}
                              value={role}
                              disabled={!!pending || isFetching}
                              onChange={(event) => {
                                const nextRole = event.currentTarget.value as Role
                                setDrafts((value) => ({ ...value, [account.id]: nextRole }))
                              }}
                            >
                              {Object.entries(roles).map(([id, label]) => (
                                <option key={id} value={id}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="compact"
                              disabled={!!pending || isFetching || account.role === role}
                              onClick={() => void save(account, role)}
                            >
                              {pending === account.id ? 'Сохраняем…' : 'Сохранить роль'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
