// Touch-first SVG node editor with two-tap connections and contextual node actions.
(() => {
  const svg = document.getElementById('canvas');
  const addNodeBtn = document.getElementById('addNodeBtn');
  const connectModeBtn = document.getElementById('connectMode');
  const clearBtn = document.getElementById('clearBtn');
  const resetInputsBtn = document.getElementById('resetInputsBtn');
  const ruleButtons = [...document.querySelectorAll('[data-rule]')];
  const nodeWidget = document.getElementById('nodeWidget');
  const widgetNodeTitle = document.getElementById('widgetNodeTitle');
  const widgetNodeStatus = document.getElementById('widgetNodeStatus');
  const toggleInputFlagBtn = document.getElementById('toggleInputFlagBtn');
  const toggleInputStateBtn = document.getElementById('toggleInputStateBtn');
  const deleteNodeBtn = document.getElementById('deleteNodeBtn');
  const closeWidgetBtn = document.getElementById('closeWidgetBtn');
  const connectHint = document.getElementById('connectHint');
  const cancelConnectBtn = document.getElementById('cancelConnectBtn');
  const modeHint = document.getElementById('modeHint');
  const nodeCount = document.getElementById('nodeCount');

  let nodes = [];
  let edges = [];
  let nextNodeId = 1;
  let nextEdgeId = 1;
  let selectedNodeId = null;
  let connectFromId = null;
  let activePointer = null;
  let currentRule = 'OR';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const edgeLayer = document.createElementNS(SVG_NS, 'g');
  const tempLayer = document.createElementNS(SVG_NS, 'g');
  const nodeLayer = document.createElementNS(SVG_NS, 'g');
  svg.append(edgeLayer, tempLayer, nodeLayer);
  let tempLine = null;

  function getNode(id) { return nodes.find(node => node.id === id) || null; }
  function isConnectMode() { return connectModeBtn.getAttribute('aria-pressed') === 'true'; }
  function svgPoint(event) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    return matrix ? point.matrixTransform(matrix.inverse()) : { x: event.clientX, y: event.clientY };
  }
  function getNodeElement(id) { return [...nodeLayer.children].find(el => Number(el.dataset.id) === id); }

  function createNode(x, y, options = {}) {
    const id = nextNodeId++;
    const data = { id, x, y, isInput: !!options.isInput, inputOn: !!options.inputOn, active: false, partial: false };
    nodes.push(data);
    const group = document.createElementNS(SVG_NS, 'g');
    group.classList.add('node');
    group.dataset.id = id;
    group.setAttribute('tabindex', '0');
    group.setAttribute('role', 'button');
    group.setAttribute('aria-label', 'Knoten ' + id);
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('r', '17');
    const indicator = document.createElementNS(SVG_NS, 'circle');
    indicator.setAttribute('r', '5');
    indicator.classList.add('input-indicator');
    const label = document.createElementNS(SVG_NS, 'text');
    label.classList.add('node-label');
    label.setAttribute('text-anchor', 'middle');
    label.textContent = '#' + id;
    group.append(circle, indicator, label);
    nodeLayer.appendChild(group);

    group.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (event.button !== undefined && event.button !== 0) return;
      if (isConnectMode()) {
        chooseConnectionSource(data.id);
        return;
      }
      const startPoint = svgPoint(event);\n      activePointer = { pointerId: event.pointerId, nodeId: id, startX: event.clientX, startY: event.clientY, moved: false, offsetX: startPoint.x - data.x, offsetY: startPoint.y - data.y };
      group.classList.add('dragging');
      if (group.setPointerCapture && event.pointerId !== undefined) group.setPointerCapture(event.pointerId);
    });
    group.addEventListener('pointermove', event => {
      if (!activePointer || activePointer.pointerId !== event.pointerId || activePointer.nodeId !== id) return;
      const point = svgPoint(event);
      if (Math.hypot(event.clientX - activePointer.startX, event.clientY - activePointer.startY) > 4) activePointer.moved = true;
      if (!activePointer.moved) return;
      data.x = point.x;
      data.y = point.y;
      updateNodeElement(data, group);
      drawEdges();
    });
    group.addEventListener('pointerup', event => {
      if (!activePointer || activePointer.pointerId !== event.pointerId || activePointer.nodeId !== id) return;
      const moved = activePointer.moved;
      activePointer = null;
      group.classList.remove('dragging');
      if (!moved) selectNode(id);
    });
    group.addEventListener('pointercancel', () => {
      activePointer = null;
      group.classList.remove('dragging');
    });
    group.addEventListener('click', event => {
      event.stopPropagation();
      selectNode(id);
      // Preserve the quick input toggle while exposing the full node action widget.
      if (data.isInput) {
        data.inputOn = !data.inputOn;
        propagate();
      }
    });
    group.addEventListener('dblclick', event => {
      event.stopPropagation();
      data.isInput = !data.isInput;
      if (!data.isInput) data.inputOn = false;
      propagate();
      selectNode(id);
    });
    group.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectNode(id); }
    });
    updateNodeElement(data, group);
    updateCounts();
    return data;
  }

  function updateNodeElement(data, element) {
    const circle = element.children[0];
    const indicator = element.children[1];
    const label = element.children[2];
    circle.setAttribute('cx', data.x);
    circle.setAttribute('cy', data.y);
    circle.setAttribute('fill', data.active ? '#28d7a1' : data.partial ? '#398eff' : '#ff5b73');
    label.setAttribute('x', data.x);
    label.setAttribute('y', data.y + 34);
    indicator.setAttribute('cx', data.x + 11);
    indicator.setAttribute('cy', data.y - 11);
    indicator.setAttribute('fill', data.inputOn ? '#ffcf5a' : '#0a2947');
    indicator.style.display = data.isInput ? 'block' : 'none';
  }

  function createEdge(fromId, toId) {
    if (fromId === toId || edges.some(edge => edge.fromId === fromId && edge.toId === toId)) return false;
    if (!getNode(fromId) || !getNode(toId)) return false;
    edges.push({ id: nextEdgeId++, fromId, toId });
    drawEdges();
    updateCounts();
    return true;
  }
  function drawEdges() {
    while (edgeLayer.firstChild) edgeLayer.removeChild(edgeLayer.firstChild);
    for (const edge of edges) {
      const from = getNode(edge.fromId);
      const to = getNode(edge.toId);
      if (!from || !to) continue;
      const line = document.createElementNS(SVG_NS, 'line');
      line.classList.add('edge');
      line.dataset.id = edge.id;
      line.setAttribute('x1', from.x);
      line.setAttribute('y1', from.y);
      line.setAttribute('x2', to.x);
      line.setAttribute('y2', to.y);
      const markerId = 'arrow-' + edge.id;
      ensureMarker(markerId);
      line.setAttribute('marker-end', 'url(#' + markerId + ')');
      edgeLayer.appendChild(line);
    }
    refreshEdgeColors();
  }
  function ensureMarker(id) {
    if (svg.querySelector('#' + id)) return;
    let defs = svg.querySelector('defs');
    if (!defs) { defs = document.createElementNS(SVG_NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.setAttribute('id', id);
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '3.5');
    marker.setAttribute('orient', 'auto');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M0,0 L0,7 L8,3.5 z');
    marker.appendChild(path);
    defs.appendChild(marker);
  }
  function refreshEdgeColors() {
    for (const line of edgeLayer.children) {
      const edge = edges.find(item => item.id === Number(line.dataset.id));
      const source = edge && getNode(edge.fromId);
      const color = source && source.active ? '#ffcf5a' : '#52708f';
      line.setAttribute('stroke', color);
      const marker = svg.querySelector('#arrow-' + edge.id + ' path');
      if (marker) marker.setAttribute('fill', color);
    }
  }

  function propagate() {
    for (const node of nodes) { node.active = false; node.partial = false; }
    const incoming = new Map(nodes.map(node => [node.id, []]));
    for (const edge of edges) if (incoming.has(edge.toId)) incoming.get(edge.toId).push(edge.fromId);
    let changed = true;
    let iterations = 0;
    while (changed && iterations++ < Math.max(20, nodes.length * 2)) {
      changed = false;
      for (const node of nodes) {
        const previousActive = node.active;
        const previousPartial = node.partial;
        const sources = incoming.get(node.id) || [];
        if (node.isInput) {
          node.active = !!node.inputOn;
          node.partial = false;
        } else if (sources.length) {
          const states = sources.map(id => !!(getNode(id) && getNode(id).active));
          const anyOn = states.some(Boolean);
          const allOn = states.every(Boolean);
          node.active = currentRule === 'OR' ? anyOn : allOn;
          node.partial = currentRule === 'AND' && anyOn && !allOn;
        }
        if (node.active !== previousActive || node.partial !== previousPartial) changed = true;
      }
    }
    for (const node of nodes) {
      const element = getNodeElement(node.id);
      if (element) updateNodeElement(node, element);
    }
    refreshEdgeColors();
    updateWidget();
  }

  function selectNode(id) {
    selectedNodeId = id;
    const element = getNodeElement(id);
    if (element) {
      const bounds = element.getBoundingClientRect();
      const wrap = document.getElementById('canvasWrap').getBoundingClientRect();
      const widget = nodeWidget;
      widget.style.left = '';
      widget.style.right = '';
      widget.style.top = '';
      widget.hidden = false;
      // Keep the widget in view on small screens; dock to upper-right for predictable touch access.
      if (bounds.left - wrap.left > wrap.width * 0.58) {
        widget.style.left = '14px';
        widget.style.right = 'auto';
      }
    }
    updateWidget();
  }
  function updateWidget() {
    const node = getNode(selectedNodeId);
    if (!node) { nodeWidget.hidden = true; return; }
    widgetNodeTitle.textContent = 'Knoten #' + node.id;
    widgetNodeStatus.textContent = node.isInput ? (node.inputOn ? 'Input · aktiv' : 'Input · inaktiv') : node.active ? 'Aktiv · Signal weitergegeben' : node.partial ? 'Teilweise aktiv · AND' : 'Inaktiv';
    toggleInputFlagBtn.textContent = node.isInput ? 'Input-Flag entfernen' : 'Als Input markieren';
    toggleInputStateBtn.hidden = !node.isInput;
    toggleInputStateBtn.textContent = node.inputOn ? 'Input deaktivieren' : 'Input aktivieren';
  }
  function closeWidget() { selectedNodeId = null; nodeWidget.hidden = true; }
  function deleteSelectedNode() {
    if (selectedNodeId === null) return;
    const id = selectedNodeId;
    nodes = nodes.filter(node => node.id !== id);
    edges = edges.filter(edge => edge.fromId !== id && edge.toId !== id);
    const element = getNodeElement(id);
    if (element) nodeLayer.removeChild(element);
    closeWidget();
    drawEdges();
    propagate();
    updateCounts();
  }

  function chooseConnectionSource(id) {
    if (connectFromId === null) {
      connectFromId = id;
      const node = getNode(id);
      if (node) {
        tempLine = document.createElementNS(SVG_NS, 'line');
        tempLine.classList.add('temp-line');
        tempLine.setAttribute('x1', node.x);
        tempLine.setAttribute('y1', node.y);
        tempLine.setAttribute('x2', node.x);
        tempLine.setAttribute('y2', node.y);
        tempLayer.appendChild(tempLine);
      }
      connectHint.hidden = false;
      modeHint.textContent = 'Jetzt den Zielknoten antippen';
      return;
    }
    if (connectFromId === id) { cancelConnection(); return; }
    createEdge(connectFromId, id);
    cancelConnection();
    propagate();
  }
  function cancelConnection() {
    connectFromId = null;
    if (tempLine && tempLine.parentNode) tempLine.parentNode.removeChild(tempLine);
    tempLine = null;
    connectHint.hidden = true;
    modeHint.textContent = isConnectMode() ? 'Quelle und Ziel nacheinander antippen' : 'Knoten antippen und ziehen zum Verschieben';
  }
  function updateCounts() {
    nodeCount.textContent = nodes.length + ' KNOTEN · ' + edges.length + ' VERBINDUNGEN';
  }

  addNodeBtn.addEventListener('click', () => {
    const rect = svg.getBoundingClientRect();
    const node = createNode(rect.width / 2, rect.height / 2);
    propagate();
    selectNode(node.id);
  });
  connectModeBtn.addEventListener('click', () => {
    const enabled = !isConnectMode();
    connectModeBtn.setAttribute('aria-pressed', String(enabled));
    connectModeBtn.textContent = enabled ? '✓ Verbinden aktiv' : '↗ Verbinden';
    if (!enabled) cancelConnection();
    modeHint.textContent = enabled ? 'Quelle und Ziel nacheinander antippen' : 'Knoten antippen und ziehen zum Verschieben';
  });
  for (const button of ruleButtons) {
    button.addEventListener('click', () => {
      currentRule = button.dataset.rule;
      for (const item of ruleButtons) {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      }
      propagate();
    });
  }
  clearBtn.addEventListener('click', () => {
    nodes = [];
    edges = [];
    nextNodeId = 1;
    nextEdgeId = 1;
    closeWidget();
    cancelConnection();
    while (nodeLayer.firstChild) nodeLayer.removeChild(nodeLayer.firstChild);
    drawEdges();
    propagate();
    updateCounts();
  });
  resetInputsBtn.addEventListener('click', () => {
    for (const node of nodes) { node.isInput = false; node.inputOn = false; }
    propagate();
  });
  toggleInputFlagBtn.addEventListener('click', () => {
    const node = getNode(selectedNodeId);
    if (!node) return;
    node.isInput = !node.isInput;
    if (!node.isInput) node.inputOn = false;
    propagate();
  });
  toggleInputStateBtn.addEventListener('click', () => {
    const node = getNode(selectedNodeId);
    if (!node || !node.isInput) return;
    node.inputOn = !node.inputOn;
    propagate();
  });
  deleteNodeBtn.addEventListener('click', deleteSelectedNode);
  closeWidgetBtn.addEventListener('click', closeWidget);
  cancelConnectBtn.addEventListener('click', cancelConnection);
  document.addEventListener('pointerdown', event => {
    if (!nodeWidget.hidden && !nodeWidget.contains(event.target) && !event.target.closest('.node')) closeWidget();
  });
  svg.addEventListener('pointermove', event => {
    if (!tempLine || connectFromId === null) return;
    const point = svgPoint(event);
    tempLine.setAttribute('x2', point.x);
    tempLine.setAttribute('y2', point.y);
  });
  svg.addEventListener('dblclick', event => {
    if (event.target !== svg) return;
    const point = svgPoint(event);
    const node = createNode(point.x, point.y);
    propagate();
    selectNode(node.id);
  });
  svg.addEventListener('pointerdown', event => {
    if (event.target === svg && connectFromId !== null) cancelConnection();
  });

  // Initial sample graph.
  const first = createNode(120, 120, { isInput: true, inputOn: true });
  const second = createNode(320, 120, { isInput: true, inputOn: false });
  const third = createNode(220, 260);
  createEdge(first.id, third.id);
  createEdge(second.id, third.id);
  propagate();
})();
