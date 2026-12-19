import { CircleCheck, CircleX, Clock3, LoaderCircle } from 'lucide-react'
import type { Run } from '@/shared/api'
import { runStatusLabels } from '../model/status'

const styles = { queued: 'warn', running: 'blue', done: 'good', failed: 'bad' }
const icons = { queued: Clock3, running: LoaderCircle, done: CircleCheck, failed: CircleX }

export function RunStatus({ status }: { status: Run['status'] }) {
  const Icon = icons[status]
  return (
    <span className={'tag ' + styles[status]}>
      <Icon size={14} className={status === 'running' ? 'spin' : ''} aria-hidden="true" />
      {runStatusLabels[status]}
    </span>
  )
}
