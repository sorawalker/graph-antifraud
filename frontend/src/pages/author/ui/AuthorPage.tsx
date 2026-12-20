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
      <header className="author-profile">
        <svg className="author-network" viewBox="0 0 300 200" fill="none" aria-hidden="true">
          <g stroke="currentColor" opacity=".26" strokeWidth="1.5">
            <path d="M8 16 79 65 139 -10 M79 65 36 142 122 174 163 112 245 161 310 136 M122 174 174 218 M245 161 272 213 M163 112 151 29 229 49 292 -8 M229 49 310 81 M245 161 297 109 229 49" />
            <path d="M36 142 8 209 M151 29 79 65 M163 112 36 142" strokeDasharray="4 5" />
          </g>
          <g fill="currentColor" opacity=".45">
            <circle cx="36" cy="142" r="4" />
            <circle cx="122" cy="174" r="5" />
            <circle cx="151" cy="29" r="5" />
            <circle cx="245" cy="161" r="5" />
          </g>
          <path d="M79 65 229 49 163 112Z" stroke="currentColor" strokeWidth="2.5" />
          <g stroke="currentColor" strokeWidth="3" fill="var(--surface)">
            <circle cx="79" cy="65" r="8" />
            <circle cx="163" cy="112" r="8" />
            <circle cx="229" cy="49" r="9" fill="var(--green)" stroke="var(--surface)" />
          </g>
        </svg>
        <span className="author-initials" aria-hidden="true">
          {initials}
        </span>
        <div>
          <h2>{name}</h2>
          <p className="author-group">{data.group || 'Учебный проект'}</p>
          <p>{data.university || 'Финансовый университет при Правительстве Российской Федерации'}</p>
        </div>
      </header>
      <section className="author-work">
        <p className="author-course">Курсовая работа по дисциплине «Экология данных»</p>
        <h2>Система выявления мошеннических схем в банке средствами графовой СУБД</h2>
        <p>
          {data.experience ||
            'Разработал сервер на Go, настроил поиск схем в Neo4j и визуализацию переводов в React.'}
        </p>
      </section>
      <dl className="author-details">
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
        <div>
          <dt>Как связаться</dt>
          <dd>
            {/^https:\/\//.test(contact) ? (
              <a href={contact} target="_blank" rel="noopener noreferrer">
                {contact.slice('https://'.length)} <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : (
              <p>{contact}</p>
            )}
          </dd>
        </div>
      </dl>
    </article>
  )
}
