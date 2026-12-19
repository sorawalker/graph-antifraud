import type { StylesheetJson } from 'cytoscape'

export const graphColors = {
  account: '#637c9d',
  transfer: '#536f96',
  association: '#4e6fa5',
  chosen: '#1d51bb',
}

export const graphStyle: StylesheetJson = [
  {
    selector: 'node',
    style: {
      shape: 'round-rectangle',
      width: 108,
      height: 35,
      'background-color': '#ffffff',
      'border-color': graphColors.account,
      'border-width': 1.4,
      label: 'data(label)',
      'font-family': 'Manrope Variable, sans-serif',
      'font-size': 13,
      'font-weight': 700,
      color: '#243954',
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
      width: 132,
      height: 38,
      'text-max-width': '120px',
      'background-color': '#e9f1ff',
      'border-color': graphColors.association,
      color: '#234f9c',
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
      'font-family': 'Manrope Variable, sans-serif',
      'font-size': 13,
      'font-weight': 700,
      color: '#314a6a',
      'text-events': 'yes',
      'text-background-color': '#ffffff',
      'text-background-opacity': 1,
      'text-background-shape': 'roundrectangle',
      'text-background-padding': '3px',
      'min-zoomed-font-size': 8,
    },
  },
  {
    selector: 'edge.transfer.narrow',
    style: { 'font-size': 12, 'text-margin-y': -8 },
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
      'text-background-color': '#e6efff',
      color: '#103b92',
      'min-zoomed-font-size': 0,
      'z-index': 5,
      'z-index-compare': 'manual',
    },
  },
  {
    selector: 'node.chosen-end',
    style: {
      'border-color': graphColors.chosen,
      'border-width': 2,
    },
  },
]
