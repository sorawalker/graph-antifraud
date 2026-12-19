import { ExternalLink } from 'lucide-react'
import { useGetAuthor } from '@/shared/api'
import { Loading, Notice } from '@/shared/ui'
import './author.css'

function ProjectDate({ iso }: { iso: string }) {
  const day = new Date(iso + 'T00:00:00')
  if (!iso || Number.isNaN(day.getTime())) return <>Не указано</>
  return <time dateTime={iso}>{day.toLocaleDateString('ru-RU', { dateStyle: 'long' })}</time>
}

export default function AuthorPage() {
  const { data, error, refetch } = useGetAuthor()
  if (error) return <Notice error={error} retry={() => void refetch()} />
  if (!data) return <Loading variant="profile">Загружаем сведения об авторе…</Loading>

  const name = data.name.trim() || 'sorawalker'
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase()
  const contact = data.contact || 'https://github.com/sorawalker'
  return (
    <article className="author panel">
      <section className="author-profile">
        <span className="author-initials" aria-hidden="true">
          {initials}
        </span>
        <h2>{name}</h2>
        <p className="author-group">{data.group || 'Учебный проект'}</p>
        <p>{data.university || 'Финансовый университет при Правительстве Российской Федерации'}</p>
      </section>
      <div className="author-work">
        <section>
          <h2>Работа над «Звеном»</h2>
          <p>
            {data.experience ||
              'Разработал сервер на Go, настроил поиск схем в Neo4j и визуализацию переводов в React.'}
          </p>
          <dl className="author-dates">
            <div>
              <dt>Начало работы</dt>
              <dd>
                <ProjectDate iso={data.started} />
              </dd>
            </div>
            <div>
              <dt>Завершение</dt>
              <dd>
                <ProjectDate iso={data.finished} />
              </dd>
            </div>
          </dl>
        </section>
        <section>
          <h2>Как связаться</h2>
          {/^https:\/\//.test(contact) ? (
            <a href={contact} target="_blank" rel="noopener noreferrer">
              {contact.slice('https://'.length)} <ExternalLink size={16} aria-hidden="true" />
            </a>
          ) : (
            <p>{contact}</p>
          )}
        </section>
      </div>
    </article>
  )
}
