import { GraduationCap, ExternalLink } from 'lucide-react'
import { useGetAuthor } from '@/shared/api'
import { Loading, Notice } from '@/shared/ui'
import './author.css'

export default function AuthorPage() {
  const { data, error, refetch } = useGetAuthor()
  if (error) return <Notice error={error} retry={() => void refetch()} />
  if (!data) return <Loading />
  function day(iso: string) {
    return iso ? new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', { dateStyle: 'long' }) : '—'
  }
  const contact = data.contact || 'https://github.com/sorawalker'
  return (
    <article className="panel author stack">
      <div className="row">
        <span className="subject-icon">
          <GraduationCap size={28} />
        </span>
        <div>
          <h2>{data.name || 'sorawalker'}</h2>
          <p className="muted">{data.group || 'Учебный проект'}</p>
        </div>
      </div>
      <p>{data.university || 'Финансовый университет при Правительстве Российской Федерации'}</p>
      <section>
        <h3>Курсовая работа по дисциплине «Экология данных»</h3>
        <p>Система выявления мошеннических схем в банке средствами графовой СУБД</p>
      </section>
      <section>
        <h3>Опыт работы с технологиями</h3>
        <p>
          {data.experience ||
            'Разработка API на Go и Gin, работа с PostgreSQL, Neo4j и Kafka. Клиент на React и TypeScript.'}
        </p>
      </section>
      <div className="fields">
        <div>
          <p className="muted">Начало работы</p>
          <strong>{day(data.started)}</strong>
        </div>
        <div>
          <p className="muted">Завершение</p>
          <strong>{day(data.finished)}</strong>
        </div>
      </div>
      <div>
        <h3>Как связаться</h3>
        {/^https:\/\//.test(contact) ? (
          <a href={contact} target="_blank" rel="noopener noreferrer">
            {contact} <ExternalLink size={15} />
          </a>
        ) : (
          contact
        )}
      </div>
    </article>
  )
}
