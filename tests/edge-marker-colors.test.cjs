const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.parentNode = null;
    this.hidden = false;
    this.textContent = '';
    this.classList = {
      values: new Set(),
      add: value => this.classList.values.add(value),
      remove: value => this.classList.values.delete(value),
      toggle: (value, force) => {
        const shouldAdd = force === undefined ? !this.classList.values.has(value) : force;
        if (shouldAdd) this.classList.values.add(value);
        else this.classList.values.delete(value);
        return shouldAdd;
      },
      contains: value => this.classList.values.has(value),
    };
  }
  get firstChild() { return this.children[0] || null; }
  append(...items) { items.forEach(item => this.appendChild(item)); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, reference) {
    if (!reference) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = this.children.indexOf(reference);
    child.parentNode = this;
    this.children.splice(index < 0 ? this.children.length : index, 0, child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  contains(target) { return this === target || this.children.some(child => child.contains(target)); }
  closest() { return null; }
  querySelector(selector) {
    if (selector.startsWith('#')) {
      const [id, nestedSelector] = selector.slice(1).split(/\s+/, 2);
      const element = findById(this, id);
      return nestedSelector ? element?.querySelector(nestedSelector) || null : element;
    }
    return findFirst(this, selector);
  }
  querySelectorAll(selector) { return findAll(this, selector); }
}
function findById(root, id) {
  if (root.attributes.id === id) return root;
  for (const child of root.children) {
    const match = findById(child, id);
    if (match) return match;
  }
  return null;
}
function findFirst(root, tagName) {
  for (const child of root.children) {
    if (child.tagName === tagName) return child;
    const nested = findFirst(child, tagName);
    if (nested) return nested;
  }
  return null;
}
function findAll(root, tagName) {
  const matches = [];
  for (const child of root.children) {
    if (child.tagName === tagName) matches.push(child);
    matches.push(...findAll(child, tagName));
  }
  return matches;
}
function createDemoDom() {
  const ids = [
    'canvas', 'addNodeBtn', 'connectMode', 'clearBtn', 'resetInputsBtn',
    'nodeWidget', 'widgetNodeTitle', 'widgetNodeStatus', 'toggleInputFlagBtn',
    'toggleInputStateBtn', 'deleteNodeBtn', 'closeWidgetBtn', 'connectHint',
    'cancelConnectBtn', 'modeHint', 'nodeCount', 'canvasWrap',
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement(id === 'canvas' ? 'svg' : 'div')]));
  const ruleButtons = ['OR', 'AND'].map(value => {
    const button = new FakeElement('button');
    button.dataset.rule = value;
    return button;
  });
  const document = {
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) { return selector === '[data-rule]' ? ruleButtons : []; },
    addEventListener() {},
    createElementNS(_namespace, tagName) { return new FakeElement(tagName); },
  };
  return { svg: elements.get('canvas'), elements, ruleButtons, document, window: { addEventListener() {} } };
}
function edgeSnapshot(svg) {
  const edgeLayer = svg.children.find(element => element.tagName === 'g');
  assert.ok(edgeLayer, 'edge layer should exist');
  return edgeLayer.children.map(line => {
    const markerMatch = /^url\(#(.+)\)$/.exec(line.attributes['marker-end'] || '');
    assert.ok(markerMatch, 'each edge should reference an SVG marker');
    const markerPath = svg.querySelector('#' + markerMatch[1] + ' path');
    assert.ok(markerPath, 'each edge marker should contain a path');
    return { lineColor: line.attributes.stroke, markerId: markerMatch[1], markerColor: markerPath.attributes.fill };
  });
}
function boot() {
  const dom = createDemoDom();
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  vm.runInNewContext(source, { document: dom.document, window: dom.window });
  return dom;
}

test('each arrowhead keeps the color of its own source edge', () => {
  const { svg, elements } = boot();
  const nodeLayer = svg.children.find((element, index) => element.tagName === 'g' && index === 3);
  assert.ok(nodeLayer, 'node layer should exist');
  const [activeInput, inactiveInput] = nodeLayer.children;
  const initial = edgeSnapshot(svg);
  assert.equal(initial.length, 2);
  assert.notEqual(initial[0].markerId, initial[1].markerId);
  assert.deepEqual(initial.map(edge => edge.lineColor), ['#ffcf5a', '#52708f']);
  assert.deepEqual(initial.map(edge => edge.markerColor), ['#ffcf5a', '#52708f']);

  activeInput.listeners.click({ stopPropagation() {} });
  const bothInactive = edgeSnapshot(svg);
  assert.deepEqual(bothInactive.map(edge => edge.lineColor), ['#52708f', '#52708f']);
  assert.deepEqual(bothInactive.map(edge => edge.markerColor), ['#52708f', '#52708f']);

  inactiveInput.listeners.click({ stopPropagation() {} });
  const secondActive = edgeSnapshot(svg);
  assert.deepEqual(secondActive.map(edge => edge.lineColor), ['#52708f', '#ffcf5a']);
  assert.deepEqual(secondActive.map(edge => edge.markerColor), ['#52708f', '#ffcf5a']);
  assert.equal(elements.get('nodeWidget').hidden, false, 'clicking a node opens its action widget');
});

test('logic mode buttons expose OR and AND and update their pressed state', () => {
  const { ruleButtons } = boot();
  ruleButtons[1].listeners.click();
  assert.equal(ruleButtons[1].attributes['aria-pressed'], 'true');
  assert.equal(ruleButtons[0].attributes['aria-pressed'], 'false');
});

test('connect mode is a separate toggle and node selection starts a two-tap connection', () => {
  const { svg, elements } = boot();
  const connectButton = elements.get('connectMode');
  connectButton.listeners.click();
  assert.equal(connectButton.attributes['aria-pressed'], 'true');
  const nodeLayer = svg.children.find((element, index) => element.tagName === 'g' && index === 3);
  const [source, target] = nodeLayer.children;
  source.listeners.pointerdown({ stopPropagation() {}, button: 0, pointerId: 1 });
  assert.equal(elements.get('connectHint').hidden, false);
  target.listeners.pointerdown({ stopPropagation() {}, button: 0, pointerId: 2 });
  assert.equal(edgeSnapshot(svg).length, 3);
  assert.equal(elements.get('connectHint').hidden, true);
});

test('node widget can change input flags and delete a selected node', () => {
  const { svg, elements } = boot();
  const nodeLayer = svg.children.find((element, index) => element.tagName === 'g' && index === 3);
  const [_, __, output] = nodeLayer.children;
  output.listeners.click({ stopPropagation() {} });
  elements.get('toggleInputFlagBtn').listeners.click();
  assert.equal(elements.get('toggleInputStateBtn').hidden, false);
  elements.get('toggleInputStateBtn').listeners.click();
  assert.match(elements.get('widgetNodeStatus').textContent, /aktiv/i);
  elements.get('deleteNodeBtn').listeners.click();
  assert.equal(nodeLayer.children.length, 2);
  assert.equal(elements.get('nodeWidget').hidden, true);
});
