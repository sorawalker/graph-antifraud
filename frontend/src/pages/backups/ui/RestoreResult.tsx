import { ShieldCheck } from 'lucide-react'
import type { RestoreReport } from '@/shared/api'
import { num } from '@/shared/lib'

const reportRows: Record<string, string> = {
  users: 'Пользователи',
  settings: 'Параметры оценки',
  policies: 'Правила хранения',
  series: 'Серии версий',
  versions: 'Версии наборов',
  runs: 'Запуски анализа',
  outbox: 'События для отправки',
  alerts: 'Сигналы',
  snapshots: 'Снимки показателей',
  audit: 'Записи журнала',
}

export function RestoreResult({ id, report }: { id: string; report: RestoreReport }) {
  return (
    <section className="panel pad stack" role="status">
      <div>
        <h2 className="row">
          <ShieldCheck size={19} aria-hidden="true" /> Восстановление проверено
        </h2>
        <p className="muted small section-description">
          Копия <span className="mono">{id}</span> восстановлена в изолированной среде.
        </p>
      </div>
      <dl className="backups-restore-metrics">
        {[
          ['Версии', report.versions],
          ['Переводы', report.transfers],
          ['Сигналы', report.alerts],
          ['Узлы графа', report.nodes],
          ['Связи графа', report.edges],
        ].map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{num(Number(count))}</dd>
          </div>
        ))}
      </dl>
      {!!Object.keys(report.rows).length && (
        <details>
          <summary>Записи по таблицам</summary>
          <dl className="backups-restore-metrics backups-restore-metrics--rows">
            {Object.entries(report.rows).map(([table, count]) => (
              <div key={table}>
                <dt>{reportRows[table] ?? table}</dt>
                <dd>{num(count)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  )
}
