export function Example() {
  return (
    <aside className="auth-example" aria-labelledby="example-title">
      <div>
        <h2 id="example-title">Циклический перевод</h2>
        <p>Учебный пример сигнала</p>
      </div>
      <svg
        viewBox="0 0 380 260"
        role="img"
        aria-label="Со счёта А на Б поступает 15 000 рублей, с Б на В 14 500 рублей. На счёт А возвращается 14 200 рублей."
      >
        <defs>
          <marker id="arrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto">
            <path d="M0 0L6 3 0 6Z" fill="currentColor" />
          </marker>
        </defs>
        <g fill="none" stroke="currentColor" strokeWidth="2" markerEnd="url(#arrow)">
          <path d="M210 50 306 182" />
          <path d="M298 210H90" />
          <path d="M75 186 166 57" />
        </g>
        <g textAnchor="middle" fill="var(--nav-ink)" fontSize="16">
          <text x="311" y="106">
            15 000 ₽
          </text>
          <text x="190" y="240">
            14 500 ₽
          </text>
          <text x="70" y="106">
            14 200 ₽
          </text>
        </g>
        {(
          [
            [190, 33, 'А'],
            [326, 210, 'Б'],
            [54, 210, 'В'],
          ] as const
        ).map(([x, y, label]) => (
          <g key={label} transform={`translate(${x} ${y})`}>
            <circle
              r="26"
              fill={label === 'А' ? 'currentColor' : 'var(--nav-bg)'}
              stroke="currentColor"
              strokeWidth="2"
            />
            <text
              textAnchor="middle"
              fill={label === 'А' ? 'var(--nav-bg)' : 'currentColor'}
              fontSize="20"
              fontWeight="600"
              y="7"
            >
              {label}
            </text>
          </g>
        ))}
      </svg>
      <p>
        За 16 минут деньги прошли через два счёта и вернулись отправителю. Аналитик проверяет причину
        возврата.
      </p>
    </aside>
  )
}
