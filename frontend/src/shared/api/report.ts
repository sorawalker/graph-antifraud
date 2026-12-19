import { getExportDashboardUrl } from './generated/api'
import { responseFor } from './client'

// Keep the attachment byte-for-byte, including int64 values outside JS safe integer range.
export async function exportDashboardFile() {
  return (await responseFor(getExportDashboardUrl(), { method: 'GET' })).blob()
}
