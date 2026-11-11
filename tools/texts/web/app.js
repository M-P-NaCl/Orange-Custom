/** 文本词条表的界面逻辑：现扫结果 + 本机批注，一张可筛可批注的表。 */
const $ = id => document.getElementById(id);
const els = {
  summary: $('summary'), search: $('search'), group: $('group'), file: $('file'), flagFilter: $('flagFilter'),
  refresh: $('refresh'), toggleImport: $('toggleImport'), importPanel: $('importPanel'), importText: $('importText'),
  importFile: $('importFile'), replaceMode: $('replaceMode'), doImport: $('doImport'), importState: $('importState'),
  head: $('head'), body: $('body'), empty: $('empty'),
  detail: $('detail'), detailKey: $('detailKey'), detailBody: $('detailBody'), closeDetail: $('closeDetail'),
};

let meta = null;
let rows = [];
let current = null;
const MAX_RENDER = 700;

async function json(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function flagLabels(row) {
  return `${row.allHard}；${row.allSoft}`.split('；').map(text => text.trim()).filter(Boolean);
}

function renderHead() {
  els.head.innerHTML = meta.columns.map(column => `<th style="width:${column.width}px">${column.label}</th>`).join('');
}

function fillSelects(table) {
  const files = [...new Set(table.rows.map(row => row.file))].sort();
  const build = (select, values) => {
    const keep = select.value;
    select.length = 1;
    for (const value of values) select.append(new Option(value, value));
    select.value = values.includes(keep) ? keep : '';
  };
  build(els.group, meta.groups);
  build(els.file, files);
}

function matches(row) {
  const needle = els.search.value.trim().toLowerCase();
  if (needle && !row.key.toLowerCase().includes(needle) && !row.value.toLowerCase().includes(needle)) return false;
  if (els.group.value && row.group !== els.group.value) return false;
  if (els.file.value && row.file !== els.file.value) return false;
  const mode = els.flagFilter.value;
  if (mode === 'hard' && !row.hard) return false;
  if (mode === 'soft' && !row.soft) return false;
  if (mode === 'any' && !row.flags) return false;
  if (mode === 'noted' && !row.note) return false;
  return true;
}

const escapeText = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function renderBody(table) {
  const picked = table.rows.filter(matches);
  const cells = row => [
    `<td class="mono">${escapeText(row.key)}</td>`,
    `<td>${escapeText(row.group)}</td>`,
    `<td class="mono subtle">${escapeText(row.file)}</td>`,
    `<td class="mono subtle">${escapeText(row.prefix)}</td>`,
    `<td class="value">${escapeText(row.value)}</td>`,
    `<td class="mono">${escapeText(row.placeholders)}</td>`,
    `<td class="num">${escapeText(row.refs)}</td>`,
    `<td class="locs">${escapeText(row.locations).replace(/\n/g, '<br>')}</td>`,
    `<td class="flags">${row.hard ? `<span class="hard">${escapeText(row.hard)}</span>` : ''}${row.soft ? `<span class="soft">${escapeText(row.soft)}</span>` : ''}${row.ignored.length ? `<span class="ignored">已忽略 ${row.ignored.length} 项</span>` : ''}</td>`,
    `<td class="note">${escapeText(row.note)}</td>`,
  ].join('');
  els.body.innerHTML = picked.slice(0, MAX_RENDER).map(row =>
    `<tr data-key="${escapeText(row.key)}" class="${row.hard ? 'is-hard' : row.soft ? 'is-soft' : ''}">${cells(row)}</tr>`).join('');
  els.empty.classList.toggle('hidden', picked.length > 0);
  const hiddenCount = Math.max(0, picked.length - MAX_RENDER);
  els.summary.textContent = `字典 ${table.rows.length} 条 · 筛出 ${picked.length} 条${hiddenCount ? `（只显示前 ${MAX_RENDER} 条，缩窄一下筛选）` : ''}`
    + ` · 硬伤 ${table.hardCount} 条 · 提醒 ${table.softCount} 条 · 扫描于 ${table.scannedAt}`
    + (table.problems.length ? ` · ⚠ 结构问题 ${table.problems.length} 条：${table.problems.slice(0, 3).join('；')}` : ' · 结构没问题（没有重复 key、缺 key）');
}

async function load({ refresh = false } = {}) {
  els.refresh.disabled = true;
  try {
    if (!meta) {
      meta = await json('api/meta');
      renderHead();
    }
    const table = await json(refresh ? 'api/rows?refresh=1' : 'api/rows');
    rows = table.rows;
    fillSelects(table);
    renderBody(table);
    if (current) openDetail(current.key, table.rows.find(row => row.key === current.key) ?? current);
  } catch (error) {
    els.summary.textContent = `载入失败：${error.message}`;
  } finally {
    els.refresh.disabled = false;
  }
}

function openDetail(key, row) {
  current = row;
  els.detailKey.textContent = key;
  const labels = flagLabels(row);
  els.detailBody.innerHTML = `
    <dl>
      <dt>当前中文</dt><dd class="value big">${escapeText(row.value)}</dd>
      <dt>所在</dt><dd class="mono">${escapeText(row.source)}</dd>
      <dt>分组 / 前缀</dt><dd>${escapeText(row.group)} · ${escapeText(row.prefix)}</dd>
      <dt>占位符</dt><dd class="mono">${escapeText(row.placeholders || '（无）')}</dd>
      <dt>调用点传的参数</dt><dd class="mono">${escapeText(row.called || '（没取到，可能是跨行写的调用）')}</dd>
      <dt>引用（只读）</dt><dd class="mono">${escapeText(row.refs)} 处，其中界面 / 服务端 ${escapeText(row.outsideRefs)} 处<br>${escapeText(row.locations).replace(/\n/g, '<br>')}</dd>
      <dt>标记</dt><dd>${row.allHard ? `<span class="hard">${escapeText(row.allHard)}</span>` : ''}${row.allSoft ? `<span class="soft">${escapeText(row.allSoft)}</span>` : ''}${!labels.length ? '（无）' : ''}</dd>
    </dl>
    ${labels.length ? `<div class="ignore"><p class="subtle">这条标记是故意的话，勾上就不再出现在「标记」列（只影响本机）：</p>
      ${labels.map(label => `<label><input type="checkbox" data-flag="${escapeText(label)}" ${row.ignored.includes(label) ? 'checked' : ''} /> ${escapeText(label)}</label>`).join('')}</div>` : ''}
    <div class="noteEdit">
      <label for="noteText">备注</label>
      <textarea id="noteText" rows="4" placeholder="为什么这样写、谁要求的、要不要改">${escapeText(row.note)}</textarea>
      <div class="row">
        <input id="noteBy" placeholder="署名（默认 agent）" value="agent" />
        <button id="saveNote" type="button">存备注</button>
        <button id="forgetNote" type="button" class="ghost">删掉本机批注</button>
        <span id="noteState" class="subtle"></span>
      </div>
    </div>`;
  els.detail.classList.remove('hidden');

  $('saveNote').onclick = async () => {
    try {
      await json('api/note', { method: 'POST', body: JSON.stringify({ key, note: $('noteText').value, by: $('noteBy').value || 'agent' }) });
      $('noteState').textContent = '已存';
      await load();
    } catch (error) { $('noteState').textContent = `失败：${error.message}`; }
  };
  $('forgetNote').onclick = async () => {
    await json(`api/note?key=${encodeURIComponent(key)}&by=${encodeURIComponent($('noteBy').value || 'agent')}`, { method: 'DELETE' });
    await load();
  };
  for (const box of els.detailBody.querySelectorAll('input[data-flag]')) {
    box.onchange = async () => {
      const ignored = [...els.detailBody.querySelectorAll('input[data-flag]:checked')].map(input => input.dataset.flag);
      await json('api/ignore', { method: 'POST', body: JSON.stringify({ key, ignored, by: $('noteBy').value || 'agent' }) });
      await load();
    };
  }
}

for (const id of ['search', 'group', 'file', 'flagFilter']) {
  els[id].addEventListener('input', () => renderBody({ rows, problems: [], hardCount: rows.filter(row => row.hard).length, softCount: rows.filter(row => row.soft).length, scannedAt: els.summary.textContent.match(/扫描于\s*(.+?)\s*·|$/)?.[1] ?? '' }));
}
els.search.addEventListener('keydown', event => { if (event.key === 'Enter') load(); });
els.refresh.onclick = () => load({ refresh: true });
els.closeDetail.onclick = () => { els.detail.classList.add('hidden'); current = null; };
els.toggleImport.onclick = () => els.importPanel.classList.toggle('hidden');
els.importFile.onchange = async () => {
  const file = els.importFile.files?.[0];
  if (file) els.importText.value = await file.text();
};
els.doImport.onclick = async () => {
  els.importState.textContent = '导入中…';
  try {
    const result = await json('api/import', {
      method: 'POST',
      body: JSON.stringify({ payload: els.importText.value, mode: els.replaceMode.checked ? 'replace' : 'merge', by: 'agent' }),
    });
    els.importState.textContent = `合并了 ${result.changed} 条批注`;
    await load({ refresh: true });
  } catch (error) { els.importState.textContent = `失败：${error.message}`; }
};
document.addEventListener('keydown', event => { if (event.key === 'Escape') { els.detail.classList.add('hidden'); current = null; } });
els.body.addEventListener('click', event => {
  const row = event.target.closest('tr[data-key]');
  if (!row) return;
  openDetail(row.dataset.key, rows.find(item => item.key === row.dataset.key));
});

load();
