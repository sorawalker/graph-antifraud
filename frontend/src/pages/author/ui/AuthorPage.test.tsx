// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AuthorPage from './AuthorPage'

const author = {
  name: 'Фамилия Имя Отчество',
  group: 'Группа',
  university: 'Университет',
  experience: 'Опыт разработки',
  contact: 'https://example.org/profile',
  started: '2026-10-06',
  finished: '2026-12-20',
}
const { useGetAuthor } = vi.hoisted(() => ({ useGetAuthor: vi.fn() }))
vi.mock('@/shared/api', () => ({ useGetAuthor }))
afterEach(cleanup)

it('keeps the author, dates and experience together with the configured contact', () => {
  useGetAuthor.mockReturnValueOnce({ data: author })
  render(<AuthorPage />)
  expect(screen.getByText('ФИ').getAttribute('aria-hidden')).toBe('true')
  for (const value of [author.name, author.group, author.experience, author.university])
    expect(screen.getByText(value)).toBeTruthy()
  expect([...document.querySelectorAll('time')].map((e) => e.dateTime)).toEqual([
    author.started,
    author.finished,
  ])
  expect(screen.getByRole('link').getAttribute('href')).toBe(author.contact)
})

it('keeps a plain contact as text and distinguishes missing dates', () => {
  const contact = 'контакт в учебной группе'
  useGetAuthor.mockReturnValueOnce({ data: { ...author, contact, started: '', finished: '' } })
  render(<AuthorPage />)
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText(contact)).toBeTruthy()
  expect(screen.getAllByText('Не указано')).toHaveLength(2)
})
