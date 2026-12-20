import { Select } from '@/shared/ui'
import cytoscape, { type Core } from 'cytoscape'
import { ArrowRight, Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Alert, Rule, Transfer } from '@/shared/api'
import { amount } from '@/shared/lib'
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

const fitGraph = (graph: Core) => {
  graph.fit(graph.elements(), 20)
  if (graph.zoom() > 1.15) {
    graph.zoom(1.15)
    graph.center()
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
  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<Core | null>(null)
  const selectRef = useRef(onSelect)
  const [zoom, setZoom] = useState(100)
  const data = useMemo(() => projectGraph(rule, transfers, sharedBy), [rule, transfers, sharedBy])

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
    graph.on('tap', 'edge.transfer', (event) => {
      selectRef.current(event.target.data('operationId'))
    })
    graph.on('zoom', () => setZoom(Math.round(graph.zoom() * 100)))

    let isNarrow: boolean | undefined
    const resize = () => {
      const narrow = container.clientWidth < 480
      graph.resize()
      if (narrow !== isNarrow) {
        isNarrow = narrow
        graph.elements().toggleClass('narrow', narrow)
        graph.layout({ name: 'preset', fit: false, positions: graphPositions(rule, data, narrow) }).run()
      }
      fitGraph(graph)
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
  }, [data, rule])

  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return

    const edge = graph.getElementById(transferId(selected))
    graph.batch(() => {
      graph.elements('.chosen, .chosen-end').removeClass('chosen chosen-end')
      edge.addClass('chosen').connectedNodes().addClass('chosen-end')
    })
    if (edge.empty()) return

    const bounds = edge.renderedBoundingBox()
    if (bounds.x2 <= 0 || bounds.x1 >= graph.width() || bounds.y2 <= 0 || bounds.y1 >= graph.height()) {
      graph.center(edge)
    }
  }, [data, selected])

  const selectedTransfer = transfers.find((transfer) => transfer.id === selected)

  return (
    <section className="panel evidence-graph" aria-labelledby={titleId}>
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
      </header>
      {transfers.length === 0 ? (
        <p className="evidence-graph__empty">Нет переводов для отображения.</p>
      ) : (
        <>
          <div
            className="evidence-graph__viewport"
            tabIndex={0}
            role="group"
            aria-label="Область графа"
            aria-describedby={helpId}
            onKeyDown={(event) => {
              const graph = graphRef.current
              if (!graph) return

              const step = 32
              switch (event.key) {
                case 'ArrowUp':
                  graph.panBy({ x: 0, y: step })
                  break
                case 'ArrowDown':
                  graph.panBy({ x: 0, y: -step })
                  break
                case 'ArrowLeft':
                  graph.panBy({ x: step, y: 0 })
                  break
                case 'ArrowRight':
                  graph.panBy({ x: -step, y: 0 })
                  break
                case '+':
                  changeZoom(graph, 1.25)
                  break
                case '-':
                  changeZoom(graph, 0.8)
                  break
                case 'Home':
                  fitGraph(graph)
                  break
                default:
                  return
              }
              event.preventDefault()
            }}
          >
            <div className="evidence-graph__canvas" ref={containerRef} aria-hidden="true" />
          </div>
          <div className="evidence-graph__meta">
            <ul className="evidence-graph__legend" aria-label="Условные обозначения">
              <li>
                <span
                  className="evidence-graph__account-key"
                  style={{ borderColor: 'var(--graph-account)' }}
                  aria-hidden="true"
                />
                Счёт
              </li>
              <li>
                <ArrowRight size={17} color="var(--graph-transfer)" aria-hidden="true" />
                Перевод
              </li>
              <li>
                <ArrowRight size={17} color="var(--graph-chosen)" strokeWidth={3} aria-hidden="true" />
                Выбранный перевод
              </li>
              {data.shared && (
                <li>
                  <span
                    className="evidence-graph__shared-key"
                    style={{ borderColor: 'var(--graph-association)' }}
                    aria-hidden="true"
                  />
                  {data.shared.kind === 'device' ? 'Общее устройство' : 'Общий IP-адрес'}
                </li>
              )}
              {data.shared?.kind === 'ip' && (
                <li>
                  <span
                    className="evidence-graph__shared-key evidence-graph__shared-key--recipient"
                    style={{ borderColor: 'var(--graph-association)' }}
                    aria-hidden="true"
                  />
                  Общий счёт получателя
                </li>
              )}
            </ul>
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
                onClick={() => graphRef.current && fitGraph(graphRef.current)}
              >
                <Maximize size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
          {data.shared && (
            <p className="evidence-graph__artifact">
              <span>{data.shared.kind === 'device' ? 'Устройство' : 'IP-адрес'}</span>
              <strong>{data.shared.value}</strong>
            </p>
          )}
          <div className="evidence-graph__operation">
            <label>
              <span>Перевод на графе</span>
              <Select
                value={selectedTransfer?.id ?? ''}
                onChange={(event) => onSelect(event.target.value)}
              >
                <option value="">Не выбран</option>
                {transfers.map((transfer) => (
                  <option value={transfer.id} key={transfer.id}>
                    {`${transfer.id} · ${transfer.from} → ${transfer.to} · ${amount(transfer.amount_minor, transfer.currency)}`}
                  </option>
                ))}
              </Select>
            </label>
            <p className="evidence-graph__help muted small" id={helpId}>
              Перевод можно выбрать в списке. В области графа используйте стрелки для перемещения,{' '}
              <kbd>+</kbd> и <kbd>-</kbd> для масштаба, <kbd>Home</kbd> для показа всего графа.
            </p>
          </div>
        </>
      )}
    </section>
  )
}
