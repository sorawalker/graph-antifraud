import { Play } from 'lucide-react'

export function StartAnalysisLink({ version }: { version?: string }) {
  const href = version === undefined ? '#/runs/new' : '#/runs/new?version=' + encodeURIComponent(version)
  return (
    <a className="button primary" href={href}>
      <Play size={16} />
      {version === undefined ? 'Новый анализ' : 'Запустить анализ'}
    </a>
  )
}
