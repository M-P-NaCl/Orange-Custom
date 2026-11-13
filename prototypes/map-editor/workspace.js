'use strict';

const types = {
  neutral: ['空白', '·', '#f5f0e4'],
  bonus: ['奖励', '✦', '#f4dc98'],
  draw: ['抽牌', '▤', '#d3e5c9'],
  encounter: ['遭遇', '⚔', '#efcec4'],
  drop: ['损失', '−', '#cbdde9'],
  heal: ['恢复', '♥', '#eed5dd'],
};
const $ = selector => document.querySelector(selector);
const board = $('#board');
const details = $('#details');
const svgNamespace = 'http://www.w3.org/2000/svg';
const activeSeats = () => map.spawns[profile];
const tile = id => map.tiles.find(item => item.id === id);
const allTools = [...document.querySelectorAll('[data-mode]')];
const dragTools = [...document.querySelectorAll('[data-drag]')];
const routeStyles = [...document.querySelectorAll('[data-route-style]')];
const undo = [];
const redo = [];
let map = starter(8);
let selection = new Set();
let mode = 'select';
let blankDrag = 'pan';
let routeStyle = 'fixed';
let brush = 'neutral';
let source = '';
let selectedEdge;
let profile = 4;
let seat = 0;
let camera = { x: 0, y: 0, scale: 1 };
let gesture;
let hover;
let space = false;
let message = '';
let firstFit = true;

function starter(count) {
  const ids = Array.from({ length: count }, (_, index) => 't' + (index + 1));
  const radius = count > 8 ? 600 : 175;
  const tiles = ids.map((id, index) => {
    const angle = index / count * Math.PI * 2 - Math.PI / 2;
    return { id, x: Math.round(Math.cos(angle) * radius * 1.22), y: Math.round(Math.sin(angle) * radius), type: Object.keys(types)[index % 6], exits: [ids[(index + 1) % count]] };
  });
  return { tiles, nextId: count + 1, spawns: Object.fromEntries([4, 5, 6, 7, 8].map(size => [
    size, Array.from({ length: size }, (_, index) => count >= size ? ids[Math.floor(index * count / size)] : ''),
  ])) };
}

function snapshot() {
  return { map, selection: [...selection] };
}

function commit(edit, nextSelection = selection) {
  const next = structuredClone(map);
  edit(next);
  undo.push(snapshot());
  if (undo.length > 100) undo.shift();
  redo.length = 0;
  map = next;
  selection = new Set(nextSelection);
  render();
}

function history(from, to) {
  if (gesture || !from.length) return;
  to.push(snapshot());
  const previous = from.pop();
  map = previous.map;
  selection = new Set(previous.selection);
  source = '';
  selectedEdge = undefined;
  render();
}

function svg(name, attributes, content) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function displayPosition(item) {
  const delta = gesture?.kind === 'move' && selection.has(item.id) ? gesture.delta : undefined;
  return delta ? { x: item.x + delta.x, y: item.y + delta.y } : item;
}

function arrowPath(from, to, both) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return '';
  const x = dx / distance;
  const y = dy / distance;
  const inset = Math.min(25, distance * 0.39);
  const offset = both ? 8 : 0;
  return `M ${from.x + x * inset - y * offset} ${from.y + y * inset + x * offset} L ${to.x - x * inset - y * offset} ${to.y - y * inset + x * offset}`;
}

function draw() {
  const { width, height } = board.getBoundingClientRect();
  if (!width || !height) return;
  board.setAttribute('viewBox', `${camera.x} ${camera.y} ${width / camera.scale} ${height / camera.scale}`);
  const positions = new Map(map.tiles.map(item => [item.id, displayPosition(item)]));
  const tilesById = new Map(map.tiles.map(item => [item.id, item]));
  const edges = map.tiles.flatMap(item => item.exits.flatMap(to => {
    const target = tilesById.get(to);
    if (!target) return [];
    const path = arrowPath(positions.get(item.id), positions.get(to), target.exits.includes(item.id));
    const active = selectedEdge?.from === item.id && selectedEdge.to === to;
    const group = svg('g', { class: active ? 'edge active' : 'edge', 'data-from': item.id, 'data-to': to });
    group.append(svg('path', { class: 'edge-visible', d: path }), svg('path', { class: 'edge-hit', d: path }));
    return [group];
  }));
  $('#edges').replaceChildren(...edges);
  $('#tiles').replaceChildren(...map.tiles.map(item => {
    const { x, y } = positions.get(item.id);
    const [label, symbol, color] = types[item.type];
    const group = svg('g', {
      'data-tile': item.id, class: selection.has(item.id) || source === item.id ? 'tile selected' : 'tile',
      transform: `translate(${x} ${y})`, 'aria-label': item.id + ' · ' + label,
    });
    group.append(svg('title', {}, item.id + ' · ' + label));
    group.append(svg('rect', { x: -22, y: -21, width: 44, height: 42, rx: 9, fill: color }));
    group.append(svg('text', { y: 2, 'font-size': 20 }, symbol), svg('text', { y: 15, 'font-size': 10 }, item.id));
    const assigned = activeSeats().indexOf(item.id);
    if (assigned >= 0 && mode === 'spawn') {
      group.append(svg('circle', { cx: 20, cy: -20, r: 10, fill: '#28583e' }), svg('text', { x: 20, y: -16, class: 'seat-number' }, assigned + 1));
    }
    return group;
  }));
  drawOverlay();
  $('#scale').textContent = Math.round(camera.scale * 100) + '%';
}

function drawOverlay() {
  const overlay = $('#overlay');
  overlay.replaceChildren();
  if (gesture?.kind === 'box' && gesture.moved) {
    const box = bounds(gesture.start, gesture.current);
    overlay.append(svg('rect', { class: 'box', x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }));
  }
  if (!hover || gesture || space) return;
  if (mode === 'place') {
    const point = snap(hover);
    if (occupied(point)) return;
    overlay.append(svg('rect', { x: point.x - 22, y: point.y - 21, width: 44, height: 42, rx: 9, fill: types[brush][2], stroke: '#28724e', 'stroke-dasharray': '5 4' }));
  }
  if (mode === 'route' && source) {
    overlay.append(svg('path', { class: 'guide', d: arrowPath(tile(source), hover, false) }));
  }
}

function button(label, action, options = {}) {
  const control = document.createElement('button');
  control.textContent = label;
  if (options.pressed !== undefined) control.setAttribute('aria-pressed', options.pressed);
  if (options.className) control.className = options.className;
  control.disabled = options.disabled ?? false;
  control.addEventListener('click', action);
  return control;
}

function copy(text, tag = 'p', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function stack(controls) {
  const container = document.createElement('div');
  container.className = 'stack';
  container.append(...controls);
  return container;
}

function dropdown(label, entries, value, change) {
  const wrapper = copy(label, 'label');
  const input = document.createElement('select');
  for (const [key, name] of entries) input.add(new Option(name, key));
  input.value = value;
  input.addEventListener('change', () => change(input.value));
  wrapper.append(input);
  return wrapper;
}

function renderSelection() {
  const chosen = [...selection].map(tile).filter(Boolean);
  details.append(copy(chosen.length === 1 ? '格子 ' + chosen[0].id : '格子', 'h2'));
  details.append(dropdown('定位格子', [['', '选择格子'], ...map.tiles.map(item => [item.id, item.id + ' · ' + types[item.type][0]])],
    chosen.length === 1 ? chosen[0].id : '', id => { if (id) locate(id); }));
  if (!chosen.length) {
    details.append(copy('点格子选择，Shift 加选。框选后拖动任一已选格，可移动整组。', 'p', 'muted'));
    return;
  }
  details.append(copy('已选 ' + chosen.length + ' 格', 'p', 'muted'));
  const same = chosen.every(item => item.type === chosen[0].type);
  const entries = Object.entries(types).map(([key, [label]]) => [key, label]);
  details.append(dropdown('格子类型', same ? entries : [['', '混合类型'], ...entries], same ? chosen[0].type : '', type => {
    if (type) commit(next => next.tiles.forEach(item => { if (selection.has(item.id)) item.type = type; }));
  }));
  if (chosen.length === 1) {
    const item = chosen[0];
    details.append(copy('位置 ' + item.x + ', ' + item.y, 'p', 'muted'), copy('出口', 'h3'));
    details.append(item.exits.length ? stack(item.exits.map(to => button(item.id + ' → ' + to, () => selectRoute(item.id, to)))) : copy('没有出口', 'p', 'issue'));
  }
  const actions = [button('删除所选 ' + chosen.length + ' 格…', previewDelete, { className: 'danger' })];
  if (chosen.length > 1) {
    const total = touchingRoutes(selection).length;
    actions.unshift(button('清除所有连接线（' + total + '）', () => {
      message = '已清除 ' + total + ' 条连接线。';
      commit(next => removeTouchingRoutes(next, selection));
    }, { disabled: total === 0 }));
  }
  details.append(stack(actions));
}

function renderRoutes() {
  details.append(copy('有向路线', 'h2'));
  if (selectedEdge) {
    const { from, to } = selectedEdge;
    details.append(copy(from + ' → ' + to, 'p'));
    details.append(stack([
      button('删除这条路线', () => {
        selectedEdge = undefined;
        commit(next => { const item = next.tiles.find(entry => entry.id === from); item.exits = item.exits.filter(id => id !== to); });
      }, { className: 'danger' }),
      button('补反向路线', () => addRoute(to, from), { disabled: tile(to).exits.includes(from) || tile(to).exits.length >= 8 }),
    ]));
    return;
  }
  const instruction = routeStyle === 'chain' ? '目标格会成为下一条线的起点。' : '后续路线都从当前起点出发。';
  details.append(copy(source ? '起点 ' + source + '。' + instruction : '点击起点格，或选择画布上的箭头。' + instruction, 'p', 'muted'));
  if (!source) return;
  const exits = tile(source).exits;
  details.append(copy('出口 ' + exits.length + ' / 8', 'h3'));
  details.append(stack(exits.map(to => button(source + ' → ' + to, () => selectRoute(source, to)))));
  details.append(button('更换起点', () => { source = ''; render(); }));
}

function renderSpawns() {
  details.append(copy('出生点', 'h2'));
  details.append(dropdown('人数档', [4, 5, 6, 7, 8].map(size => [size, size + ' 人']), profile, value => {
    profile = Number(value);
    seat = 0;
    render();
  }));
  details.append(stack(activeSeats().map((id, index) => button('第 ' + (index + 1) + ' 席 · ' + (id || '待分配'), () => {
    seat = index;
    render();
  }, { pressed: index === seat }))));
  details.append(copy('为第 ' + (seat + 1) + ' 席选格。', 'p', 'muted'));
  details.append(dropdown('分配格子', [['', '未分配'], ...map.tiles.map(item => [item.id, item.id + ' · ' + types[item.type][0]])], activeSeats()[seat], setSeat));
}

function issues() {
  const result = [];
  const graph = new Map(map.tiles.map(item => [item.id, item.exits]));
  if (map.tiles.length < 4) result.push({ label: '至少需要 4 格', action: () => setMode('place') });
  for (const item of map.tiles) {
    if (!item.exits.length) result.push({ label: item.id + ' 没有出口', action: () => { setMode('route', false); source = item.id; center(item); render(); } });
  }
  const seats = activeSeats();
  seats.forEach((id, index) => {
    if (!id) result.push({ label: '第 ' + (index + 1) + ' 席缺出生点', action: () => { seat = index; setMode('spawn'); } });
  });
  for (const start of seats.filter(Boolean)) {
    const reached = new Set([start]);
    const queue = [start];
    for (const id of queue) {
      for (const target of graph.get(id) ?? []) if (!reached.has(target)) { reached.add(target); queue.push(target); }
    }
    const missing = seats.filter(id => id && !reached.has(id));
    if (missing.length) result.push({ label: start + ' 无法到达 ' + missing.join('、'), action: () => locate(start) });
  }
  return result;
}

function render() {
  $('#delete-preview').hidden = true;
  for (const control of allTools) control.setAttribute('aria-pressed', control.dataset.mode === mode);
  for (const control of dragTools) control.setAttribute('aria-pressed', control.dataset.drag === blankDrag);
  $('#route-style').hidden = mode !== 'route';
  for (const control of routeStyles) control.setAttribute('aria-pressed', control.dataset.routeStyle === routeStyle);
  board.dataset.mode = mode;
  $('#undo').disabled = !undo.length;
  $('#redo').disabled = !redo.length;
  $('#counts').textContent = map.tiles.length + ' 格 · ' + map.tiles.reduce((sum, item) => sum + item.exits.length, 0) + ' 条路线 · ' + profile + ' 人档 ' + activeSeats().filter(Boolean).length + '/' + profile;
  const hints = { select: 'Shift 加选 · 空格临时平移 · 滚轮缩放', place: '点击空白处连续铺格 · Esc 返回选择', route: source ? '从 ' + source + ' 连向目标格 · Esc 取消起点' : '点击起点格，或点击已有箭头', spawn: '选择席位后点格子', issues: '点击问题定位' };
  $('#hint').textContent = message || hints[mode];
  message = '';
  details.replaceChildren();
  if (mode === 'select') renderSelection();
  if (mode === 'place') {
    details.append(copy('铺格', 'h2'), stack(Object.entries(types).map(([key, [label, symbol]]) => button(symbol + '  ' + label, () => { brush = key; render(); }, { pressed: key === brush }))));
    details.append(copy('落格后可切换到「路线」，把它接入棋盘。', 'p', 'muted'));
  }
  if (mode === 'route') renderRoutes();
  if (mode === 'spawn') renderSpawns();
  if (mode === 'issues') {
    const problems = issues();
    details.append(copy(profile + ' 人档检查', 'h2'));
    details.append(problems.length ? stack(problems.map(problem => button(problem.label, problem.action))) : copy('当前检查通过。'));
  }
  draw();
}

function setMode(next, repaint = true) {
  if (gesture) return;
  mode = next;
  source = '';
  selectedEdge = undefined;
  if (repaint) render();
}

function locate(id) {
  setMode('select', false);
  selection = new Set([id]);
  center(tile(id));
  render();
}

function selectRoute(from, to) {
  setMode('route', false);
  selectedEdge = { from, to };
  render();
}

function addRoute(from, to, advanceSource = false) {
  const exits = tile(from).exits;
  if (exits.includes(to)) {
    if (advanceSource) source = to;
    message = advanceSource ? '路线已存在。起点移至 ' + to + '。' : '路线已存在。';
    render();
    return;
  }
  if (from === to || exits.length >= 8) {
    message = from === to ? '请选择不同的目标格。' : '一个格子最多 8 条出口。';
    render();
    return;
  }
  if (advanceSource) source = to;
  commit(next => next.tiles.find(item => item.id === from).exits.push(to));
}

function setSeat(id) {
  const list = activeSeats();
  const existing = id ? list.indexOf(id) : -1;
  if (list[seat] === id) return;
  if (existing >= 0 && !window.confirm('格子 ' + id + ' 已属于第 ' + (existing + 1) + ' 席。交换席位？')) { render(); return; }
  commit(next => {
    if (existing >= 0) next.spawns[profile][existing] = list[seat];
    next.spawns[profile][seat] = id;
  });
}

function touchingRoutes(ids) {
  return map.tiles.flatMap(item => item.exits
    .filter(to => ids.has(item.id) || ids.has(to))
    .map(to => item.id + ' → ' + to));
}

function removeTouchingRoutes(next, ids) {
  for (const item of next.tiles) {
    item.exits = ids.has(item.id) ? [] : item.exits.filter(to => !ids.has(to));
  }
}

function previewDelete() {
  if (!selection.size || gesture) return;
  const doomed = new Set(selection);
  const routes = touchingRoutes(doomed);
  const seats = Object.entries(map.spawns).flatMap(([size, list]) => list.flatMap((id, index) => doomed.has(id) ? [size + ' 人第 ' + (index + 1) + ' 席'] : []));
  const preview = $('#delete-preview');
  preview.hidden = false;
  preview.replaceChildren(copy('删除 ' + doomed.size + ' 格？', 'h2'),
    copy('移除 ' + routes.length + ' 条路线' + (routes.length ? ' · ' + routes.join('、') : '')),
    copy('空出 ' + seats.length + ' 个席位' + (seats.length ? ' · ' + seats.join('、') : '')),
    stack([button('确认删除', () => {
      source = '';
      selectedEdge = undefined;
      commit(next => {
        next.tiles = next.tiles.filter(item => !doomed.has(item.id));
        removeTouchingRoutes(next, doomed);
        for (const size of Object.keys(next.spawns)) next.spawns[size] = next.spawns[size].map(id => doomed.has(id) ? '' : id);
      }, []);
    }, { className: 'danger' }), button('取消', () => { preview.hidden = true; })]));
  preview.querySelector('button').focus();
}

function snap(point) {
  const step = $('#snap').checked ? 24 : 1;
  return { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
}

function occupied(point) {
  return map.tiles.some(item => Math.abs(point.x - item.x) < 42 && Math.abs(point.y - item.y) < 40);
}

function world(event) {
  const rect = board.getBoundingClientRect();
  return { x: camera.x + (event.clientX - rect.left) / camera.scale, y: camera.y + (event.clientY - rect.top) / camera.scale };
}

function bounds(start, end) {
  return { left: Math.min(start.x, end.x), right: Math.max(start.x, end.x), top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y) };
}

function center(point) {
  const rect = board.getBoundingClientRect();
  camera.x = point.x - rect.width / camera.scale / 2;
  camera.y = point.y - rect.height / camera.scale / 2;
}

function fit() {
  const rect = board.getBoundingClientRect();
  const xs = map.tiles.map(item => item.x);
  const ys = map.tiles.map(item => item.y);
  const left = xs.length ? Math.min(...xs) : -100;
  const right = xs.length ? Math.max(...xs) : 100;
  const top = ys.length ? Math.min(...ys) : -100;
  const bottom = ys.length ? Math.max(...ys) : 100;
  camera.scale = Math.min(1.4, rect.width / (right - left + 144), rect.height / (bottom - top + 144));
  center({ x: (left + right) / 2, y: (top + bottom) / 2 });
  draw();
}

function zoom(factor, event) {
  if (gesture) return;
  const rect = board.getBoundingClientRect();
  const x = event ? event.clientX - rect.left : rect.width / 2;
  const y = event ? event.clientY - rect.top : rect.height / 2;
  const scale = Math.min(3, Math.max(0.08, camera.scale * factor));
  camera.x += x / camera.scale - x / scale;
  camera.y += y / camera.scale - y / scale;
  camera.scale = scale;
  if (event) hover = world(event);
  draw();
}

function clickCanvas(point, id, edge, additive) {
  if (mode === 'place' && !id) {
    const position = snap(point);
    if (map.tiles.length >= 256 || occupied(position)) {
      message = map.tiles.length >= 256 ? '已达到 256 格。' : '位置与已有格子重叠。';
      render();
      return;
    }
    commit(next => next.tiles.push({ id: 't' + next.nextId++, ...position, type: brush, exits: [] }));
    return;
  }
  if (mode === 'route') {
    if (edge) selectRoute(edge.from, edge.to);
    else if (id && source && id !== source) addRoute(source, id, routeStyle === 'chain');
    else { source = id || ''; selectedEdge = undefined; render(); }
    return;
  }
  if (mode === 'spawn') { if (id) setSeat(id); return; }
  if (mode !== 'select') return;
  if (!additive) selection = new Set(id ? [id] : []);
  else if (id && selection.has(id)) selection.delete(id);
  else if (id) selection.add(id);
  render();
}

board.addEventListener('pointerdown', event => {
  if (gesture || (event.button !== 0 && event.button !== 1)) return;
  const id = event.target.closest('[data-tile]')?.dataset.tile;
  const edge = event.target.closest('[data-from]')?.dataset;
  const temporary = space || event.button === 1;
  const kind = temporary ? 'pan' : id && mode === 'select' && !event.shiftKey ? 'move'
    : id || (edge && mode === 'route') || mode === 'place' ? 'click' : blankDrag;
  const start = world(event);
  gesture = { kind, id, edge, start, current: start, clientX: event.clientX, clientY: event.clientY, camera: { ...camera }, selection: new Set(selection), additive: event.shiftKey, pointer: event.pointerId, temporary };
  board.focus({ preventScroll: true });
  board.setPointerCapture(event.pointerId);
  event.preventDefault();
});

board.addEventListener('pointermove', event => {
  if (!gesture) {
    hover = world(event);
    drawOverlay();
    return;
  }
  if (gesture.pointer !== event.pointerId) return;
  const dx = event.clientX - gesture.clientX;
  const dy = event.clientY - gesture.clientY;
  if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
  if (!gesture.moved && gesture.kind === 'move' && !selection.has(gesture.id)) selection = new Set([gesture.id]);
  gesture.moved = true;
  gesture.current = world(event);
  if (gesture.kind === 'pan') {
    camera.x = gesture.camera.x - dx / camera.scale;
    camera.y = gesture.camera.y - dy / camera.scale;
    board.classList.add('grabbing');
  }
  if (gesture.kind === 'move') gesture.delta = snap({ x: dx / camera.scale, y: dy / camera.scale });
  draw();
});

function finish(event, cancelled = false) {
  if (!gesture || gesture.pointer !== event.pointerId) return;
  const current = gesture;
  gesture = undefined;
  hover = undefined;
  board.classList.remove('grabbing');
  if (board.hasPointerCapture(event.pointerId)) board.releasePointerCapture(event.pointerId);
  if (cancelled) {
    camera = current.camera;
    selection = current.selection;
    render();
    return;
  }
  if (!current.moved && !current.temporary) { clickCanvas(current.start, current.id, current.edge, current.additive); draw(); return; }
  const delta = current.delta;
  if (delta && (delta.x || delta.y)) {
    commit(next => next.tiles.forEach(item => { if (selection.has(item.id)) { item.x += delta.x; item.y += delta.y; } }));
    return;
  }
  if (current.kind === 'box' && current.moved && mode === 'select') {
    const area = bounds(current.start, current.current);
    if (!current.additive) selection.clear();
    for (const item of map.tiles) {
      if (item.x >= area.left && item.x <= area.right && item.y >= area.top && item.y <= area.bottom) selection.add(item.id);
    }
  }
  render();
}

board.addEventListener('pointerup', event => finish(event));
board.addEventListener('pointercancel', event => finish(event, true));
board.addEventListener('lostpointercapture', event => finish(event, true));
board.addEventListener('pointerleave', () => { hover = undefined; drawOverlay(); });
board.addEventListener('wheel', event => {
  event.preventDefault();
  zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, event);
}, { passive: false });

for (const control of allTools) control.addEventListener('click', () => setMode(control.dataset.mode));
for (const control of dragTools) control.addEventListener('click', () => { blankDrag = control.dataset.drag; render(); });
for (const control of routeStyles) control.addEventListener('click', () => {
  if (gesture) return;
  routeStyle = control.dataset.routeStyle;
  render();
});
$('#fit').addEventListener('click', fit);
$('#zoom-in').addEventListener('click', () => zoom(1.25));
$('#zoom-out').addEventListener('click', () => zoom(0.8));
$('#undo').addEventListener('click', () => history(undo, redo));
$('#redo').addEventListener('click', () => history(redo, undo));
$('#check').addEventListener('click', () => setMode('issues'));
$('#new-map').addEventListener('click', () => {
  if (undo.length && !window.confirm('重新开始会清除本次编辑，继续？')) return;
  map = starter(Number($('#template').value));
  selection.clear();
  undo.length = 0;
  redo.length = 0;
  profile = 4;
  seat = 0;
  setMode('select');
  fit();
});

window.addEventListener('keydown', event => {
  if (event.target.closest?.('input, select, textarea, [contenteditable]')) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && !event.target.closest?.('button')) { event.preventDefault(); space = true; drawOverlay(); }
  if (key === 'escape') {
    if (gesture) finish({ pointerId: gesture.pointer }, true);
    else if (!$('#delete-preview').hidden) $('#delete-preview').hidden = true;
    else if (source || selectedEdge) { source = ''; selectedEdge = undefined; render(); }
    else if (mode !== 'select') setMode('select');
    else { selection.clear(); render(); }
  }
  if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
    event.preventDefault();
    if (event.shiftKey || key === 'y') history(redo, undo);
    else history(undo, redo);
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || gesture) return;
  if (key === 'delete' && mode === 'select') previewDelete();
  const shortcuts = { v: 'select', p: 'place', l: 'route', s: 'spawn' };
  if (shortcuts[key]) setMode(shortcuts[key]);
});
window.addEventListener('keyup', event => { if (event.key === ' ') { space = false; drawOverlay(); } });
window.addEventListener('blur', () => { space = false; });
new ResizeObserver(() => {
  if (firstFit) { firstFit = false; fit(); }
  else draw();
}).observe(board);
render();
