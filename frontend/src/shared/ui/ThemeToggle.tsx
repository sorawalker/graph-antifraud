import { Moon, Sun } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const label = dark ? 'Светлая тема' : 'Тёмная тема'
  const Icon = dark ? Sun : Moon

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    root.style.colorScheme = root.dataset.theme
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (bar) bar.content = getComputedStyle(root).getPropertyValue('--bg').trim()
  }, [dark])

  function toggle() {
    setDark(!dark)
    try {
      localStorage.setItem('zveno.theme', dark ? 'light' : 'dark')
    } catch {
      // The current tab can still change its palette without persistent storage.
    }
  }

  return (
    <button
      type="button"
      className={compact ? 'ghost icon-only' : 'ghost theme-toggle'}
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={19} />
      {!compact && label}
    </button>
  )
}
