export function Example() {
  return (
    <aside className="auth-example">
      <div className="example-top">Учебный пример сигнала</div>
      <svg
        className="example-graph"
        viewBox="0 0 620 485"
        role="img"
        aria-label="Со счёта А на Б поступает 15 000 рублей, с Б на В 14 500 рублей. На счёт А возвращается 14 200 рублей."
      >
        <defs>
          <marker
            id="arrow"
            markerWidth="7"
            markerHeight="7"
            refX="5"
            refY="3"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0 0L6 3 0 6Z" fill="#c1f7e9" />
          </marker>
        </defs>
        <g fill="none" stroke="#accaff" strokeWidth="1.15" opacity=".32">
          <path d="M-20 142 98 77 310 83 517 53 572 221 648 256M-30 365 138 343 82 223 97 77M-24 264 82 223 310 83 400 -14M131 532 138 343 243 459 482 347 617 442M310 83 572 221 482 347 621 325M0 441 138 343 282 257 482 347 517 53 658 107M282 257 310 83" />
        </g>
        {[
          [98, 77],
          [82, 223],
          [517, 53],
          [572, 221],
          [243, 459],
          [282, 257],
          [571, 413],
          [60, 386],
        ].map(([x, y]) => (
          <g key={x}>
            <circle cx={x} cy={y} r="4.5" fill="#aec9ff" />
          </g>
        ))}
        <g fill="none" stroke="#c1f7e9" strokeWidth="3" markerEnd="url(#arrow)">
          <path d="M344 101Q448 168 477 301" />
          <path d="M444 361Q314 409 178 357" />
          <path d="M143 303Q158 171 272 103" />
        </g>
        {(
          [
            [310, 83, 'А'],
            [482, 347, 'Б'],
            [138, 343, 'В'],
          ] as const
        ).map(([x, y, label]) => (
          <g key={label} transform={`translate(${x} ${y})`}>
            <circle r="43" stroke="#c7e4ff" fill="none" opacity=".6" />
            <circle r="34" fill={label === 'А' ? '#adf6dc' : 'white'} />
            <text textAnchor="middle" fill="#193696" fontSize="25" fontWeight="800" y="9">
              {label}
            </text>
          </g>
        ))}
        {(
          [
            [157, 184, '14 200 ₽'],
            [444, 179, '15 000 ₽'],
            [310, 389, '14 500 ₽'],
          ] as const
        ).map(([x, y, label]) => (
          <g transform={`translate(${x} ${y})`} key={label}>
            <rect x="-55" y="-19" width="110" height="38" rx="6" fill="#173ba6" stroke="#799aff" />
            <text textAnchor="middle" y="6" fill="white" fontSize="17" fontWeight="650">
              {label}
            </text>
          </g>
        ))}
      </svg>
      <div className="example-note">
        <h2>Циклический перевод</h2>
        <p>
          За 16 минут деньги прошли через два других счёта и вернулись отправителю. Аналитик проверяет
          причину возврата.
        </p>
      </div>
    </aside>
  )
}
