import { CheckCircle2 } from 'lucide-react'
import { useEffect, useState } from 'react'

export function notify(text: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: text }))
}

export function Toast() {
  const [text, setText] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      setText((e as CustomEvent<string>).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => setText(''), 4300)
    }
    window.addEventListener('toast', show)
    return () => {
      window.removeEventListener('toast', show)
      clearTimeout(timer)
    }
  }, [])
  return (
    <div aria-live="polite">
      {text && (
        <div className="toast">
          <CheckCircle2 size={20} />
          {text}
        </div>
      )}
    </div>
  )
}
