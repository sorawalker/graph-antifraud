import { Component, type ReactNode } from 'react'

export class PageBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section role="alert" className="panel pad stack">
        <h2>Не удалось открыть раздел</h2>
        <p>Проверьте соединение и обновите страницу. Из меню можно перейти в другой раздел.</p>
        <div>
          <button onClick={() => location.reload()}>Обновить страницу</button>
        </div>
      </section>
    )
  }
}
