import { useState } from 'react'
import { statuses } from '@/entities/alert'
import { decideAlert, type AlertDecision } from '@/shared/api'
import { notify } from '@/shared/ui'

export function useAlertReview(id: string, onReviewed: () => void) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<unknown>()
  async function decide(status: AlertDecision['status']) {
    setBusy(true)
    setProblem(undefined)
    try {
      await decideAlert(id, { status })
      notify('Статус изменён · ' + statuses[status])
      onReviewed()
    } catch (e) {
      setProblem(e)
    } finally {
      setBusy(false)
    }
  }
  return { decide, busy, problem, clearProblem: () => setProblem(undefined) }
}
