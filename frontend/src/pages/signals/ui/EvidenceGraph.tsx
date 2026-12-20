import { Select } from '@/shared/ui'
import cytoscape, { type Core } from 'cytoscape'
import { ArrowRight, Expand, Focus, Maximize, Minimize2, Minus, Plus } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Alert, Rule, Transfer } from '@/shared/api'
import { amount, operationTime } from '@/shared/lib'
import { graphPositions, projectGraph, transferId } from '../model/graph'
import { graphStyle } from './graphStyle'
import './graph.css'

type Props = {
  rule: Rule
  sharedBy?: Alert['shared_by']
  transfers: Transfer[]
  selected: string
  onSelect: (id: string) => void
}

const focusedElements = '.focused.chosen, .focused.chosen-end'

const fitGraph = (graph: Core, elements = graph.elements(), maxZoom = 1.55) => {
  graph.fit(elements, 20)
  if (graph.zoom() > maxZoom) {
    graph.zoom(maxZoom)
    graph.center(elements)
  }
}

function changeZoom(graph: Core, factor: number) {
  graph.zoom({
    level: graph.zoom() * factor,
    renderedPosition: { x: graph.width() / 2, y: graph.height() / 2 },
  })
}

export default function EvidenceGraph({ rule, sharedBy, transfers, selected, onSelect }: Props) {
  const titleId = useId()
  const helpId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inlineRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<Core | null>(null)
  const selectRef = useRef(onSelect)
  const [zoom, setZoom] = useState(100)
  const [focused, setFocused] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [host] = useState(() => document.createElement('div'))
  const data = useMemo(() => projectGraph(rule, transfers, sharedBy), [rule, transfers, sharedBy])

  useLayoutEffect(() => {
    inlineRef.current?.append(host)
  }, [host])

  useEffect(() => {
    selectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const graph = cytoscape({
      container,
      elements: [...data.nodes, ...data.edges],
      style: graphStyle(),
      layout: { name: 'preset', fit: false },
      autounselectify: true,
      boxSelectionEnabled: false,
      minZoom: 0.06,
      maxZoom: 3,
    })
    graphRef.current = graph
    graph.elements().toggleClass('dense', transfers.length > 24)
    graph.on('tap', 'edge.transfer', (event) => {
      selectRef.current(event.target.data('operationId'))
    })
    graph.on('zoom', () => setZoom(Math.round(graph.zoom() * 100)))

    let isNarrow: boolean | undefined
    const resize = () => {
      const { clientWidth, clientHeight } = container
      if (!clientWidth || !clientHeight) return
      const narrow = clientWidth < 480
      graph.resize()
      if (narrow !== isNarrow) {
        isNarrow = narrow
        graph.elements().toggleClass('narrow', narrow)
        graph.layout({ name: 'preset', fit: false, positions: graphPositions(rule, data, narrow) }).run()
      }
      const focus = graph.elements(focusedElements)
      if (focus.empty()) fitGraph(graph)
      else fitGraph(graph, focus, 1.8)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    const palette = new MutationObserver(() => graph.style(graphStyle()))
    palette.observe(document.documentElement, { attributeFilter: ['data-theme'] })

    return () => {
      palette.disconnect()
      observer.disconnect()
      graphRef.current = null
      graph.destroy()
    }
  }, [data, rule, transfers.length])

  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return

    const edge = graph.getElementById(transferId(selected))
    graph.batch(() => {
      graph.elements('.chosen, .chosen-end').removeClass('chosen chosen-end')
      edge.addClass('chosen').connectedNodes().addClass('chosen-end')
      graph.elements().toggleClass('focused', focused && !edge.empty())
    })
    if (edge.empty()) return

    if (focused) {
      fitGraph(graph, graph.elements(focusedElements), 1.8)
      return
    }

    const bounds = edge.renderedBoundingBox()
    if (bounds.x2 <= 0 || bounds.x1 >= graph.width() || bounds.y2 <= 0 || bounds.y1 >= graph.height()) {
      graph.center(edge)
    }
  }, [data, focused, selected])

  const selectedTransfer = transfers.find((transfer) => transfer.id === selected)
  const options = useMemo(
    () =>
      transfers.map((transfer) => (
        <option value={transfer.id} key={transfer.id}>
          {`${transfer.id} · ${amount(transfer.amount_minor, transfer.currency)} · ${transfer.from} → ${transfer.to}`}
        </option>
      )),
    [transfers],
  )

  function showAll() {
    setFocused(false)
    if (graphRef.current) fitGraph(graphRef.current)
  }

  function handleGraphKey(event: KeyboardEvent<HTMLDivElement>) {
    const graph = graphRef.current
    if (!graph) return

    switch (event.key) {
      case 'ArrowUp':
        graph.panBy({ x: 0, y: 32 })
        break
      case 'ArrowDown':
        graph.panBy({ x: 0, y: -32 })
        break
      case 'ArrowLeft':
        graph.panBy({ x: 32, y: 0 })
        break
      case 'ArrowRight':
        graph.panBy({ x: -32, y: 0 })
        break
      case '+':
        changeZoom(graph, 1.25)
        break
      case '-':
        changeZoom(graph, 0.8)
        break
      case 'Home':
        showAll()
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <>
      <div ref={inlineRef} />
      <dialog
        ref={dialogRef}
        className="evidence-graph-modal"
        aria-labelledby={titleId}
        onClose={() => {
          inlineRef.current?.append(host)
          setExpanded(false)
          expandRef.current?.focus({ preventScroll: true })
        }}
      />
      {createPortal(
        <section className="evidence-graph" aria-labelledby={titleId}>
          <header className="evidence-graph__header">
            <h2 id={titleId}>Граф доказательств</h2>
            <p>
              <span>
                Счета <strong>{data.accounts.length}</strong>
              </span>
              <span>
                Переводы <strong>{transfers.length}</strong>
              </span>
            </p>
            {Boolean(transfers.length) && (
              <button
                ref={expandRef}
                className="compact evidence-graph__expand"
                type="button"
                onClick={() => {
                  const dialog = dialogRef.current
                  if (!dialog) return
                  if (dialog.open) {
                    dialog.close()
                  } else {
                    dialog.append(host)
                    dialog.showModal()
                    setExpanded(true)
                    expandRef.current?.focus({ preventScroll: true })
                  }
                }}
              >
                {expanded ? (
                  <Minimize2 size={16} aria-hidden="true" />
                ) : (
                  <Expand size={16} aria-hidden="true" />
                )}
                {expanded ? 'Свернуть граф' : 'Развернуть граф'}
              </button>
            )}
          </header>
          {transfers.length === 0 ? (
            <p className="evidence-graph__empty">Нет переводов для отображения.</p>
          ) : (
            <div className="evidence-graph__layout">
              <div className="evidence-graph__scene">
                <div className="evidence-graph__map">
                  <div className="evidence-graph__toolbar">
                    <button
                      type="button"
                      className="ghost compact"
                      aria-label="Фокус на переводе"
                      title="Выделить выбранный перевод и приблизить его"
                      aria-pressed={focused && Boolean(selectedTransfer)}
                      disabled={!selectedTransfer}
                      onClick={() => (focused ? showAll() : setFocused(true))}
                    >
                      <Focus size={16} aria-hidden="true" />
                      Фокус<span>на переводе</span>
                    </button>
                    <div className="evidence-graph__zoom" role="group" aria-label="Масштаб графа">
                      <button
                        type="button"
                        className="ghost icon-only"
                        aria-label="Уменьшить масштаб"
                        title="Уменьшить масштаб"
                        onClick={() => graphRef.current && changeZoom(graphRef.current, 0.8)}
                      >
                        <Minus size={16} aria-hidden="true" />
                      </button>
                      <span aria-label={`Масштаб ${zoom} процентов`}>{zoom}%</span>
                      <button
                        type="button"
                        className="ghost icon-only"
                        aria-label="Увеличить масштаб"
                        title="Увеличить масштаб"
                        onClick={() => graphRef.current && changeZoom(graphRef.current, 1.25)}
                      >
                        <Plus size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="ghost icon-only evidence-graph__fit"
                        aria-label="Вписать граф в область"
                        title="Вписать граф в область"
                        onClick={showAll}
                      >
                        <Maximize size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div
                    className="evidence-graph__viewport"
                    tabIndex={0}
                    role="group"
                    aria-label="Область графа"
                    aria-describedby={helpId}
                    onKeyDown={handleGraphKey}
                  >
                    <div className="evidence-graph__canvas" ref={containerRef} aria-hidden="true" />
                  </div>
                </div>
                <div className="evidence-graph__meta">
                  <ul className="evidence-graph__legend" aria-label="Условные обозначения">
                    <li>
                      <span className="evidence-graph__account-key" aria-hidden="true" />
                      Счёт
                    </li>
                    <li>
                      <ArrowRight
                        size={17}
                        className="evidence-graph__transfer-key"
                        aria-hidden="true"
                      />
                      Перевод
                    </li>
                    <li>
                      <ArrowRight
                        size={17}
                        className="evidence-graph__chosen-key"
                        strokeWidth={3}
                        aria-hidden="true"
                      />
                      Выбранный перевод
                    </li>
                    {data.shared && (
                      <li>
                        <span className="evidence-graph__shared-key" aria-hidden="true" />
                        {data.shared.kind === 'device' ? 'Общее устройство' : 'Общий IP-адрес'}
                      </li>
                    )}
                    {data.shared?.kind === 'ip' && (
                      <li>
                        <span
                          className="evidence-graph__shared-key evidence-graph__shared-key--recipient"
                          aria-hidden="true"
                        />
                        Общий счёт получателя
                      </li>
                    )}
                  </ul>
                </div>
                {data.shared && (
                  <p className="evidence-graph__artifact">
                    <span>{data.shared.kind === 'device' ? 'Устройство' : 'IP-адрес'}</span>
                    <strong>{data.shared.value}</strong>
                  </p>
                )}
                <details className="evidence-graph__help">
                  <summary>Управление с клавиатуры</summary>
                  <p id={helpId}>
                    Используйте стрелки для перемещения, <kbd>+</kbd> и <kbd>-</kbd> для масштаба,{' '}
                    <kbd>Home</kbd> для показа всего графа. Перевод можно выбрать в списке.
                  </p>
                </details>
              </div>
              <section className="evidence-graph__operation" aria-label="Сведения о переводе">
                <h3>Детали перевода</h3>
                <label>
                  <span>Перевод на графе</span>
                  <Select
                    value={selectedTransfer?.id ?? ''}
                    onChange={(event) => {
                      if (!event.target.value && focused) showAll()
                      onSelect(event.target.value)
                    }}
                  >
                    <option value="">Не выбран</option>
                    {options}
                  </Select>
                </label>
                {selectedTransfer ? (
                  <dl className="evidence-graph__details">
                    <div className="evidence-graph__amount">
                      <dt>Сумма перевода</dt>
                      <dd>{amount(selectedTransfer.amount_minor, selectedTransfer.currency)}</dd>
                    </div>
                    <div className="evidence-graph__time">
                      <dt>Время операции</dt>
                      <dd>{operationTime(selectedTransfer.occurred_at)}</dd>
                    </div>
                    <div className="evidence-graph__sender">
                      <dt>
                        Отправитель <ArrowRight size={16} aria-hidden="true" />
                      </dt>
                      <dd>
                        {selectedTransfer.from}
                        <small>{selectedTransfer.from_client}</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Получатель</dt>
                      <dd>
                        {selectedTransfer.to}
                        <small>{selectedTransfer.to_client}</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Устройство</dt>
                      <dd>{selectedTransfer.device || 'Не указано'}</dd>
                    </div>
                    <div>
                      <dt>IP-адрес</dt>
                      <dd>{selectedTransfer.ip || 'Не указан'}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="muted small">Выберите перевод на графе или в списке.</p>
                )}
              </section>
            </div>
          )}
        </section>,
        host,
      )}
    </>
  )
}
