import { useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Role } from '@/entities/user'
import { Modal } from '@/shared/ui'
import { menu } from '../router/navigation'

export function SectionSearch({ role, onClose }: { role: Role; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const links = useRef<HTMLElement>(null)
  const term = query.trim().toLocaleLowerCase('ru')
  const results = menu(role).filter(({ name }) => name.toLocaleLowerCase('ru').includes(term))

  return (
    <Modal title="Быстрый переход" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!results.length) return
          location.hash = '/' + results[0].path
          onClose()
        }}
      >
        <label>
          Название раздела
          <input
            ref={input}
            type="search"
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && results.length) {
                event.preventDefault()
                links.current?.querySelector('a')?.focus()
              }
            }}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Например, сигналы"
            autoComplete="off"
          />
        </label>
      </form>
      <nav ref={links} className="section-results" aria-label="Найденные разделы">
        {results.map(({ name, path, icon: Icon }) => (
          <a
            href={'#/' + path}
            key={path}
            onClick={onClose}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
              event.preventDefault()
              const link = event.currentTarget
              const next =
                event.key === 'ArrowUp' ? link.previousElementSibling : link.nextElementSibling
              if (next instanceof HTMLElement) next.focus()
              else input.current?.focus()
            }}
          >
            <Icon size={17} aria-hidden="true" />
            {name}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        ))}
        {!results.length && <p role="status">Раздел не найден. Попробуйте другое название.</p>}
      </nav>
    </Modal>
  )
}
