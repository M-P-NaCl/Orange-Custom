/* 反馈表界面逻辑：列定义与下拉取值由 /api/meta 下发，改动即时写回 feedback.json。 */
(function () {
  'use strict';

  var SEVERITY_ORDER = ['阻断', '严重', '一般', '轻微'];
  var state = {
    meta: null,
    columns: [],
    items: [],
    rev: 0,
    updatedAt: '',
    warnings: [],
    sort: { key: 'updatedAt', dir: 'desc' },
    filter: { status: '', kind: '', severity: '', area: '', reporter: '', search: '', openOnly: true },
    pending: 0,
    drawerId: '',
    offline: false,
    serverBehind: false,
  };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    head: $('sheet-head'), body: $('sheet-body'), chips: $('status-chips'), counts: $('counts'),
    saveState: $('save-state'), offline: $('offline'), notice: $('notice'), toast: $('toast'),
    drawer: $('drawer'), drawerTitle: $('drawer-title'), drawerBody: $('drawer-body'),
    dataPath: $('data-path'), sign: $('f-sign'), search: $('f-search'), openOnly: $('f-open'),
    kind: $('f-kind'), severity: $('f-severity'), area: $('f-area'), reporter: $('f-reporter'),
  };

  function sign() {
    var value = (els.sign.value || '').trim();
    if (!value) value = (localStorage.getItem('feedback-sign') || '').trim();
    return value || 'dev';
  }

  function persistSign() {
    var value = (els.sign.value || '').trim();
    if (value) localStorage.setItem('feedback-sign', value);
  }

  function api(path, options) {
    return fetch(path, options).then(function (response) {
      return response.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (error) { throw new Error('服务返回了无法解析的内容'); }
        if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status);
        return data;
      });
    });
  }

  var toastTimer = null;
  function toast(message, bad) {
    els.toast.textContent = message;
    els.toast.className = 'toast' + (bad ? ' bad' : '');
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, bad ? 5200 : 2600);
  }

  function setSaveState(kind, text) {
    els.saveState.className = 'state ' + kind;
    els.saveState.textContent = text;
  }

  function clock() {
    var now = new Date();
    return ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
  }

  /** 列的下拉候选：定义里的取值 + 数据里出现过的自定义值（CSV 导入的自定义内容不会丢）。 */
  function optionsOf(column) {
    var base = (column.options || []).slice();
    var seen = new Set(base);
    for (var index = 0; index < state.items.length; index += 1) {
      var value = state.items[index][column.key];
      if (value && !seen.has(value)) { seen.add(value); base.push(value); }
    }
    return base;
  }

  function warningsFor(id) {
    return state.warnings.filter(function (warning) { return warning.id === id; });
  }

  function isOpen(item) {
    var open = state.meta.enums.openStatuses;
    return open.indexOf(item.status) >= 0;
  }

  function visibleItems() {
    var filter = state.filter;
    var needle = filter.search.trim().toLowerCase();
    var items = state.items.filter(function (item) {
      if (filter.openOnly && !isOpen(item)) return false;
      if (filter.status && item.status !== filter.status) return false;
      if (filter.kind && item.kind !== filter.kind) return false;
      if (filter.severity && item.severity !== filter.severity) return false;
      if (filter.area && item.area !== filter.area) return false;
      if (filter.reporter && item.reporter !== filter.reporter) return false;
      if (!needle) return true;
      var haystack = [item.id, item.title, item.detail, item.repro, item.verify, item.reporter, item.confirmedBy, item.area, item.devTask, item.fixRef, item.env, item.source]
        .concat((item.log || []).map(function (entry) { return entry.by + ' ' + entry.text; }))
        .join('\n').toLowerCase();
      return haystack.indexOf(needle) >= 0;
    });
    var key = state.sort.key, dir = state.sort.dir === 'asc' ? 1 : -1;
    items.sort(function (a, b) {
      var left = a, right = b;
      if (key === 'severity') {
        var difference = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
        if (difference) return difference * (dir === 1 ? -1 : 1);
        return String(b.updatedAt).localeCompare(String(a.updatedAt));
      }
      if (key === 'status') {
        var statusOrder = state.meta.enums.statuses;
        var gap = statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status);
        if (gap) return gap * dir;
        return String(a.id).localeCompare(String(b.id), 'en');
      }
      if (key === 'id') return String(a.id).localeCompare(String(b.id), 'en') * dir;
      return String(a[key] || '').localeCompare(String(b[key] || '')) * dir;
    });
    return items;
  }

  function renderHead() {
    var row = document.createElement('tr');
    var gutter = document.createElement('th');
    gutter.textContent = '#';
    gutter.style.width = '62px';
    row.appendChild(gutter);
    state.columns.forEach(function (column) {
      var th = document.createElement('th');
      th.textContent = column.label;
      th.style.width = column.width + 'px';
      th.style.minWidth = column.width + 'px';
      th.dataset.key = column.key;
      if (column.key === state.sort.key) {
        th.classList.add('sorted');
        th.dataset.arrow = state.sort.dir === 'asc' ? '▲' : '▼';
      }
      if (column.type !== 'log') {
        th.addEventListener('click', function () {
          if (state.sort.key === column.key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
          else state.sort = { key: column.key, dir: column.type === 'multiline' ? 'asc' : 'desc' };
          render();
        });
      }
      row.appendChild(th);
    });
    els.head.replaceChildren(row);
  }

  function cellControl(item, column, td) {
    var value = item[column.key] || '';
    if (column.type === 'id') {
      var id = document.createElement('div');
      id.className = 'static id';
      id.textContent = item.id;
      td.appendChild(id);
      return;
    }
    if (column.type === 'stamp') {
      var stampCell = document.createElement('div');
      stampCell.className = 'static';
      stampCell.textContent = value || item.updatedAt;
      td.appendChild(stampCell);
      return;
    }
    if (column.type === 'log') {
      td.classList.add('cell-log');
      var link = document.createElement('button');
      link.type = 'button';
      var latest = (item.log || []).slice(-1)[0];
      var count = document.createElement('span');
      count.className = 'count';
      count.textContent = String((item.log || []).length);
      link.appendChild(count);
      link.appendChild(document.createTextNode(latest ? latest.at.slice(5) + ' ' + latest.text : '追加处理记录'));
      link.title = (item.log || []).map(function (entry) { return entry.at + '　' + entry.by + '：' + entry.text; }).join('\n') || '还没有处理记录';
      link.addEventListener('click', function () { openDrawer(item.id); });
      td.appendChild(link);
      return;
    }
    var control;
    if (column.type === 'enum') {
      control = document.createElement('select');
      optionsOf(column).forEach(function (option) {
        var element = document.createElement('option');
        element.value = option;
        element.textContent = option;
        control.appendChild(element);
      });
      if (value && control.options.length === 0) {
        var extra = document.createElement('option');
        extra.value = value;
        extra.textContent = value;
        control.appendChild(extra);
      }
      control.value = value;
      if (column.key === 'status') control.dataset.status = value;
      if (column.key === 'severity') control.dataset.severity = value;
      if (column.key === 'kind') control.dataset.kind = value;
      if (column.key === 'status') {
        control.addEventListener('change', function () {
          control.dataset.status = control.value;
          commit(item.id, { status: control.value });
        });
      } else if (column.key === 'severity') {
        control.addEventListener('change', function () {
          control.dataset.severity = control.value;
          commit(item.id, { severity: control.value });
        });
      } else {
        control.addEventListener('change', function () { commit(item.id, makeField(column.key, control.value)); });
      }
      return td.appendChild(control);
    }
    if (column.type === 'multiline') {
      control = document.createElement('textarea');
      control.rows = 1;
      control.value = value;
      control.spellcheck = false;
      control.addEventListener('input', function () { grow(control); });
      control.addEventListener('change', function () { commit(item.id, makeField(column.key, control.value)); });
      control.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') { control.value = value; grow(control); control.blur(); }
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) control.blur();
      });
      td.appendChild(control);
      grow(control);
      return;
    }
    control = document.createElement('input');
    control.type = column.type === 'date' ? 'date' : 'text';
    control.value = value;
    control.spellcheck = false;
    if (column.type === 'enumfree') {
      control.setAttribute('list', 'dl-' + column.key);
      fillDatalist('dl-' + column.key, optionsOf(column));
    }
    control.addEventListener('change', function () { commit(item.id, makeField(column.key, control.value)); });
    control.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { control.value = value; control.blur(); }
      if (event.key === 'Enter') control.blur();
    });
    td.appendChild(control);
  }

  function makeField(key, value) {
    var field = {};
    field[key] = value;
    return field;
  }

  function fillDatalist(id, options) {
    var list = document.getElementById(id);
    if (!list) return;
    var wanted = options.map(function (option) { return String(option); });
    var current = Array.prototype.map.call(list.options, function (entry) { return entry.value; });
    if (wanted.join('|') === current.join('|')) return;
    list.replaceChildren();
    options.forEach(function (option) {
      var element = document.createElement('option');
      element.value = option;
      list.appendChild(element);
    });
  }

  function grow(control) {
    control.style.height = 'auto';
    control.style.height = Math.min(132, control.scrollHeight) + 'px';
  }

  function rowElement(item) {
    var tr = document.createElement('tr');
    tr.dataset.id = item.id;
    tr.dataset.severity = item.severity || '';
    if (item.status === '已完成' || item.status === '已发布' || item.status === '暂不处理' || item.status === '重复') tr.classList.add('muted');
    var gutter = document.createElement('td');
    gutter.className = 'gutter';
    var detail = document.createElement('button');
    detail.type = 'button';
    detail.textContent = '详';
    detail.title = '查看完整说明与处理记录';
    detail.addEventListener('click', function () { openDrawer(item.id); });
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '✕';
    remove.title = '删除这条记录';
    remove.addEventListener('click', function () {
      if (!window.confirm('删除 ' + item.id + '（' + item.title + '）？处理记录一并删除。')) return;
      removeItem(item.id);
    });
    gutter.appendChild(detail);
    gutter.appendChild(remove);
    var warnings = warningsFor(item.id);
    if (warnings.length) {
      var mark = document.createElement('span');
      mark.className = 'warn';
      mark.textContent = '⚠';
      mark.title = warnings.map(function (warning) { return warning.message; }).join('\n');
      gutter.appendChild(mark);
    }
    tr.appendChild(gutter);
    state.columns.forEach(function (column) {
      var td = document.createElement('td');
      td.className = 'cell';
      td.style.width = column.width + 'px';
      td.style.minWidth = Math.round(column.width * 0.6) + 'px';
      cellControl(item, column, td);
      tr.appendChild(td);
    });
    return tr;
  }

  function render() {
    renderHead();
    var items = visibleItems();
    var fragment = document.createDocumentFragment();
    items.forEach(function (item) { fragment.appendChild(rowElement(item)); });
    els.body.replaceChildren(fragment);
    if (els.body.children.length === 0) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = state.columns.length + 1;
      td.style.padding = '16px';
      td.style.color = '#64748b';
      td.textContent = state.items.length ? '当前筛选没有匹配的记录。' : '还没有记录。点右上角「＋ 新增记录」写下第一条反馈，或用 cli.mjs add。';
      tr.appendChild(td);
      els.body.appendChild(tr);
    }
    renderChips();
    renderFilters();
    if (state.drawerId) renderDrawer();
  }

  function renderChips() {
    var summary = summarize();
    var chips = [{ label: '全部', value: '', count: summary.total }];
    state.meta.enums.statuses.forEach(function (status) { chips.push({ label: status, value: status, count: summary.status[status] || 0 }); });
    els.chips.replaceChildren();
    chips.forEach(function (chip) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip' + (state.filter.status === chip.value ? ' active' : '');
      button.textContent = chip.label + ' ';
      var count = document.createElement('b');
      count.textContent = String(chip.count);
      button.appendChild(count);
      button.addEventListener('click', function () { state.filter.status = chip.value; render(); });
      els.chips.appendChild(button);
    });
    els.counts.textContent = '未处理 ' + summary.open + ' 条 · 共 ' + summary.total + ' 条 · 数据更新 ' + (state.updatedAt || '—');
  }

  function summarize() {
    var status = {}, kind = {};
    var openList = state.meta.enums.openStatuses;
    var open = 0;
    state.items.forEach(function (item) {
      status[item.status] = (status[item.status] || 0) + 1;
      kind[item.kind] = (kind[item.kind] || 0) + 1;
      if (openList.indexOf(item.status) >= 0) open += 1;
    });
    return { total: state.items.length, open: open, status: status, kind: kind };
  }

  function renderFilters() {
    fillSelect(els.kind, state.meta.enums.kinds, state.filter.kind, '全部类别');
    fillSelect(els.severity, state.meta.enums.severities, state.filter.severity, '全部严重度');
    fillSelect(els.area, distinct('area').concat(state.meta.enums.areas), state.filter.area, '全部模块');
    fillSelect(els.reporter, distinct('reporter'), state.filter.reporter, '全部报告人');
    els.openOnly.checked = state.filter.openOnly;
    if (document.activeElement !== els.search) els.search.value = state.filter.search;
  }

  function distinct(key) {
    var values = [];
    state.items.forEach(function (item) {
      var value = item[key];
      if (value && values.indexOf(value) < 0) values.push(value);
    });
    return values.sort();
  }

  function fillSelect(select, options, selected, placeholder) {
    var unique = [];
    options.forEach(function (option) { if (option && unique.indexOf(option) < 0) unique.push(option); });
    var signature = unique.join('|') + '#' + selected;
    if (select.dataset.signature === signature) return;
    select.dataset.signature = signature;
    select.replaceChildren();
    var empty = document.createElement('option');
    empty.value = '';
    empty.textContent = placeholder;
    select.appendChild(empty);
    unique.forEach(function (option) {
      var element = document.createElement('option');
      element.value = option;
      element.textContent = option;
      select.appendChild(element);
    });
    select.value = selected || '';
  }

  /** 提交单元格改动：立即 PATCH，成功后就地更新该条，不重绘整表（避免丢焦点）。 */
  function commit(id, fields, note) {
    state.pending += 1;
    setSaveState('saving', '正在保存…');
    var before = findItem(id);
    api('/api/items/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fields: fields, note: note, by: sign() }),
    }).then(function (data) {
      adopt(data);
      var item = findItem(id);
      if (item && before && item.status !== before.status) {
        toast(id + ' 状态已记为「' + item.status + '」');
      }
      setSaveState('saved', '已保存 ' + clock());
      softRender();
    }).catch(function (error) {
      setSaveState('error', '保存失败');
      toast('保存失败：' + error.message, true);
      loadRows();
    }).finally(function () {
      state.pending -= 1;
    });
  }

  function removeItem(id) {
    api('/api/items/' + encodeURIComponent(id) + '?by=' + encodeURIComponent(sign()), { method: 'DELETE' }).then(function (data) {
      adopt(data);
      if (state.drawerId === id) closeDrawer();
      toast('已删除 ' + id);
      render();
    }).catch(function (error) { toast('删除失败：' + error.message, true); });
  }

  function addRow() {
    var reporter = (localStorage.getItem('feedback-reporter') || '').trim();
    api('/api/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ by: sign(), fields: { kind: 'Bug', severity: '一般', status: '待确认', reporter: reporter, title: '' } }),
    }).then(function (data) {
      adopt(data);
      var item = data.item;
      if (item && item.reporter) localStorage.setItem('feedback-reporter', item.reporter);
      state.filter.status = '';
      state.filter.openOnly = true;
      state.sort = { key: 'id', dir: 'desc' };
      render();
      focusTitle(item.id);
      toast('已新建 ' + item.id + '，填写标题后用 Tab 继续填其他列');
    }).catch(function (error) { toast('新建失败：' + error.message, true); });
  }

  function findItem(id) {
    for (var index = 0; index < state.items.length; index += 1) if (state.items[index].id === id) return state.items[index];
    return null;
  }

  function focusTitle(id) {
    var row = els.body.querySelector('tr[data-id="' + id + '"]');
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    var input = row.querySelector('input[type="text"]');
    if (input) input.focus();
  }

  /** 服务端返回的最新数据只吸收进来，不整表重绘。 */
  function adopt(data) {
    if (!data) return;
    if (Array.isArray(data.items)) state.items = data.items;
    if (typeof data.rev === 'number') state.rev = data.rev;
    if (data.updatedAt) state.updatedAt = data.updatedAt;
    if (Array.isArray(data.warnings)) state.warnings = data.warnings;
    if (data.item) {
      var existing = findItem(data.item.id);
      if (existing) Object.assign(existing, data.item);
      else state.items.unshift(data.item);
    }
    if (data.removed) state.items = state.items.filter(function (item) { return item.id !== data.removed.id; });
  }

  /** 只在没有编辑焦点时轻量重绘（改完一格后刷新时间与提示）。 */
  function softRender() {
    if (isEditing()) return;
    render();
  }

  function isEditing() {
    var active = document.activeElement;
    if (!active) return false;
    if (state.drawerId && els.drawer.contains(active)) return false;
    return els.body.contains(active);
  }

  function loadMeta() {
    return api('/api/meta').then(function (meta) {
      state.meta = meta;
      state.columns = meta.columns;
      els.dataPath.textContent = meta.json;
      setOffline(false);
    });
  }

  function loadRows(showNotice) {
    return api('/api/rows').then(function (data) {
      adopt(data);
      render();
      setSaveState('saved', '已同步 ' + clock());
      if (showNotice) toast('已载入最新记录（' + clock() + '）');
      setOffline(false);
    }).catch(function (error) {
      setOffline(true);
      setSaveState('error', '读不到服务');
      if (showNotice) toast('刷新失败：' + error.message, true);
    });
  }

  function setOffline(offline) {
    state.offline = offline;
    els.offline.hidden = !offline;
  }

  /** 命令行或 agent 改了文件时自动带入最新数据；正在编辑时先提示。 */
  function poll() {
    if (state.pending) return;
    api('/api/rows').then(function (data) {
      if (data.rev === state.rev) return;
      if (isEditing() || state.drawerId) {
        setSaveState('dirty', '磁盘上有更新的版本，编辑结束后点刷新');
        state.serverBehind = true;
        return;
      }
      adopt(data);
      render();
      setSaveState('saved', '已同步 ' + clock());
      state.serverBehind = false;
    }).catch(function () { setOffline(true); });
  }

  var QUICK_STATUSES = ['已确认', '处理中', '待验证', '已完成', '已发布', '暂不处理', '重复'];

  function openDrawer(id) {
    state.drawerId = id;
    els.drawer.hidden = false;
    renderDrawer();
  }

  function closeDrawer() {
    state.drawerId = '';
    els.drawer.hidden = true;
  }

  function renderDrawer() {
    var item = findItem(state.drawerId);
    if (!item) { closeDrawer(); return; }
    els.drawerTitle.textContent = item.id + '　' + (item.title || '（无标题）');
    var body = document.createElement('div');

    var quick = document.createElement('div');
    quick.className = 'quick';
    QUICK_STATUSES.forEach(function (status) {
      if (status === item.status) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = '→ ' + status;
      button.addEventListener('click', function () {
        var note = window.prompt('状态改为「' + status + '」的说明（可留空）') || '';
        commit(item.id, { status: status }, note);
      });
      quick.appendChild(button);
    });
    body.appendChild(quick);

    var warnings = warningsFor(item.id);
    if (warnings.length) {
      var tip = document.createElement('div');
      tip.className = 'banner';
      tip.textContent = '待补信息：' + warnings.map(function (warning) { return warning.message; }).join('；');
      body.appendChild(tip);
    }

    state.columns.forEach(function (column) {
      if (column.type === 'log' || column.type === 'id') return;
      var field = document.createElement('div');
      field.className = 'field';
      var label = document.createElement('span');
      label.textContent = column.label;
      var text = document.createElement('p');
      text.textContent = (column.type === 'stamp' ? item.updatedAt : item[column.key]) || '（空）';
      field.appendChild(label);
      field.appendChild(text);
      body.appendChild(field);
    });

    var log = document.createElement('div');
    log.className = 'log';
    var logTitle = document.createElement('span');
    logTitle.textContent = '处理记录（' + (item.log || []).length + ' 条）';
    log.appendChild(logTitle);
    (item.log || []).slice().reverse().forEach(function (entry) {
      var line = document.createElement('div');
      line.className = 'log-item';
      var time = document.createElement('time');
      time.textContent = entry.at;
      var who = document.createElement('span');
      who.className = 'who';
      who.textContent = entry.by;
      var act = document.createElement('span');
      act.className = 'act';
      act.textContent = '[' + (entry.action || '说明') + ']';
      var text2 = document.createElement('p');
      text2.textContent = entry.text;
      line.appendChild(time);
      line.appendChild(document.createTextNode(' '));
      line.appendChild(who);
      line.appendChild(document.createTextNode(' '));
      line.appendChild(act);
      line.appendChild(text2);
      log.appendChild(line);
    });
    body.appendChild(log);

    var form = document.createElement('div');
    form.className = 'note-form';
    var area = document.createElement('textarea');
    area.placeholder = '追加一条处理记录，例如「已在本地复现，等待真人联机验证」';
    var row = document.createElement('div');
    row.className = 'row';
    var send = document.createElement('button');
    send.type = 'button';
    send.className = 'primary';
    send.textContent = '追加记录';
    var name = document.createElement('input');
    name.type = 'text';
    name.placeholder = '署名';
    name.value = els.sign.value || localStorage.getItem('feedback-sign') || 'dev';
    row.appendChild(send);
    row.appendChild(name);
    form.appendChild(area);
    form.appendChild(row);
    body.appendChild(form);

    send.addEventListener('click', function () {
      var text = area.value.trim();
      if (!text) { toast('先写一句处理记录'); return; }
      els.sign.value = name.value.trim();
      persistSign();
      api('/api/items/' + encodeURIComponent(item.id) + '/note', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: text, by: sign() }),
      }).then(function (data) {
        adopt(data);
        area.value = '';
        toast('已追加处理记录');
        render();
      }).catch(function (error) { toast('追加失败：' + error.message, true); });
    });

    els.drawerBody.replaceChildren(body);
  }

  function bindControls() {
    $('btn-add').addEventListener('click', addRow);
    $('btn-refresh').addEventListener('click', function () { loadRows(true); });
    $('btn-import').addEventListener('click', function () { $('file-import').click(); });
    $('file-import').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        fetch('/api/import?mode=merge&by=' + encodeURIComponent(sign()), { method: 'POST', headers: { 'content-type': 'text/plain' }, body: String(reader.result) })
          .then(function (response) { return response.text().then(function (text) { var data = {}; try { data = JSON.parse(text); } catch (error) { /* 保留原文 */ } if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status); return data; }); })
          .then(function (data) { adopt(data); render(); toast('导入完成：新增 ' + data.added + ' 条，更新 ' + data.updated + ' 条'); })
          .catch(function (error) { toast('导入失败：' + error.message, true); })
          .finally(function () { event.target.value = ''; });
      };
      reader.readAsText(file);
    });
    els.sign.addEventListener('change', persistSign);
    els.search.addEventListener('input', function () { state.filter.search = els.search.value; debounceRender(); });
    els.openOnly.addEventListener('change', function () { state.filter.openOnly = els.openOnly.checked; render(); });
    els.kind.addEventListener('change', function () { state.filter.kind = els.kind.value; render(); });
    els.severity.addEventListener('change', function () { state.filter.severity = els.severity.value; render(); });
    els.area.addEventListener('change', function () { state.filter.area = els.area.value; render(); });
    els.reporter.addEventListener('change', function () { state.filter.reporter = els.reporter.value; render(); });
    $('drawer-close').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeDrawer();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !state.drawerId) { event.preventDefault(); addRow(); }
    });
    setInterval(poll, 5000);
  }

  var renderTimer = null;
  function debounceRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 180);
  }

  bindControls();
  setSaveState('saved', '正在读取…');
  loadMeta().then(function () {
    els.sign.value = localStorage.getItem('feedback-sign') || '';
    return loadRows(false);
  }).catch(function (error) {
    setOffline(true);
    els.dataPath.textContent = '读不到服务';
    els.toast.hidden = false;
    els.toast.textContent = '初始化失败：' + error.message;
  });
})();
