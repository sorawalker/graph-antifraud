import type { StylesheetJson } from 'cytoscape'

export function graphStyle(): StylesheetJson {
  const styles = getComputedStyle(document.documentElement)
  const token = (name: string) => styles.getPropertyValue('--' + name).trim()
  const font = (token('font') || styles.fontFamily).replaceAll("'", '"')
  const graphColors = {
    account: token('graph-account'),
    transfer: token('graph-transfer'),
    association: token('graph-association'),
    chosen: token('graph-chosen'),
  }
  return [
    {
      selector: 'node',
      style: {
        shape: 'round-rectangle',
        width: 108,
        height: 35,
        'background-color': token('surface'),
        'border-color': graphColors.account,
        'border-width': 1.4,
        label: 'data(label)',
        'font-family': font,
        'font-size': 13,
        'font-weight': 700,
        color: token('ink'),
        'text-valign': 'center',
        'text-halign': 'center',
        'text-max-width': '98px',
        'text-wrap': 'ellipsis',
      },
    },
    {
      selector: 'node.account.narrow',
      style: { width: 82, 'text-max-width': '74px', 'font-size': 12 },
    },
    {
      selector: 'node.artifact',
      style: {
        shape: 'cut-rectangle',
        width: 132,
        height: 38,
        'text-max-width': '120px',
        'background-color': token('brand-soft'),
        'border-color': graphColors.association,
        color: token('brand-hover'),
      },
    },
    {
      selector: 'node.artifact-ip',
      style: { shape: 'round-hexagon' },
    },
    {
      selector: 'edge.transfer',
      style: {
        'curve-style': 'bezier',
        'control-point-step-size': 42,
        'line-color': graphColors.transfer,
        'target-arrow-shape': 'triangle',
        'target-arrow-color': graphColors.transfer,
        'target-distance-from-node': 2,
        'arrow-scale': 1.12,
        width: 1.7,
        label: 'data(label)',
        'font-family': font,
        'font-size': 13,
        'font-weight': 700,
        color: token('ink'),
        'text-events': 'yes',
        'text-background-color': token('surface'),
        'text-background-opacity': 1,
        'text-background-shape': 'roundrectangle',
        'text-background-padding': '3px',
        'min-zoomed-font-size': 8,
      },
    },
    {
      selector: 'edge.transfer.narrow',
      style: { label: '', 'font-size': 12 },
    },
    {
      selector: 'edge.transfer.dense',
      style: { 'min-zoomed-font-size': 12 },
    },
    {
      selector: 'edge.association, edge.ip-recipient',
      style: {
        'curve-style': 'straight',
        'line-style': 'dashed',
        'line-color': graphColors.association,
        width: 1.7,
        events: 'no',
      },
    },
    {
      selector: 'edge.ip-recipient',
      style: { 'line-style': 'dotted', width: 2 },
    },
    {
      selector: 'edge.transfer.chosen',
      style: {
        width: 3.2,
        'line-color': graphColors.chosen,
        'target-arrow-color': graphColors.chosen,
        'text-background-color': token('brand-soft'),
        color: token('brand-hover'),
        'min-zoomed-font-size': 7,
        'z-index': 5,
        'z-index-compare': 'manual',
      },
    },
    {
      selector: 'node.chosen-end',
      style: {
        'background-color': token('brand-soft'),
        'border-color': graphColors.chosen,
        'border-width': 2,
      },
    },
    {
      selector: 'node.focused, edge.focused',
      style: { opacity: 0.18 },
    },
    {
      selector: 'node.focused.chosen-end, edge.focused.chosen',
      style: { opacity: 1 },
    },
    {
      selector: 'edge.transfer.narrow.focused.chosen',
      style: { label: 'data(label)' },
    },
  ]
}
