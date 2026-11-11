/** 文本词条表的界面逻辑：现扫结果 + 本机批注，一张可筛可批注的表。 */
const $ = id => document.getElementById(id);
const els = {
  summary: $('summary'), search: $('search'), group: $('group'), file: $('file'), flagFilter: $('flagFilter'),
  refresh: $('refresh'), toggleImport: $('toggleImport'), importPanel: $('importPanel'), importText: $('importText'),
  importFile: $('importFile'), replaceMode: $('replaceMode'), doImport: $('doImport'), importState: $('importState'),
  head: $('head'), body: $('body'), empty: $('empty'),
  applyBtn: $('applyBtn'), applyBadge: $('applyBadge'), applyNote: $('applyNote'),
  detail: $('detail'), detailKey: $('detailKey'), detailBody: $('detailBody'), closeDetail: $('closeDetail'),
};

let meta = null;
let rows = [];
let current = null;
const MAX_RENDER = 700;

async function json(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.reason || `HTTP ${response.status}`);
  return data;
}

/** 写入类接口：409（预览之后文件变过 / 核对没过回滚）也要把 reason 与 stale 读出来给人看，不能只报 HTTP 409。 */
async function postJson(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok && data.ok !== false, data, status: response.status };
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
  if (mode === 'related' && !row.related.length) return false;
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
    `<td class="locs subtle">${escapeText(row.relatedText).replace(/\n/g, '<br>')}</td>`,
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
  const valueOf = target => rows.find(item => item.key === target)?.value ?? '';
  const sameGroupKeys = row.related.filter(item => item.source === '同句').map(item => item.key);
  els.detailBody.innerHTML = `
    <dl>
      <dt>所在</dt><dd class="mono">${escapeText(row.source)}</dd>
      <dt>分组 / 前缀</dt><dd>${escapeText(row.group)} · ${escapeText(row.prefix)}</dd>
      <dt>占位符</dt><dd class="mono">${escapeText(row.placeholders || '（无）')}</dd>
      <dt>调用点传的参数</dt><dd class="mono">${escapeText(row.called || '（没取到，可能是跨行写的调用）')}</dd>
      <dt>引用（只读）</dt><dd class="mono">${escapeText(row.refs)} 处，其中界面 / 服务端 ${escapeText(row.outsideRefs)} 处<br>${escapeText(row.locations).replace(/\n/g, '<br>')}</dd>
      <dt>标记</dt><dd>${row.allHard ? `<span class="hard">${escapeText(row.allHard)}</span>` : ''}${row.allSoft ? `<span class="soft">${escapeText(row.allSoft)}</span>` : ''}${!labels.length ? '（无）' : ''}</dd>
    </dl>
    <div class="editBlock">
      <label for="valueText">当前中文（改这里。写字典要两步：先预览、再确认）</label>
      <textarea id="valueText" rows="3">${escapeText(row.value)}</textarea>
      ${row.related.length ? `<div class="sync"><span class="subtle">同步修改——勾选的词条一并改成上面这句（整句覆盖）：</span>
        ${row.related.map(item => `<label><input type="checkbox" data-sync="${escapeText(item.key)}" /> <span class="mono">${escapeText(item.key)}</span> <span class="subtle">[${item.source}] ${escapeText(String(valueOf(item.key)).slice(0, 46))}</span></label>`).join('')}</div>`
        : '<p class="subtle">这条目前没有相关词条。同句的会现算自动列出来；字面不同但意思相关的可以用下面的「手工关联」。</p>'}
      <div class="row">
        <button id="previewEdit" type="button">预览改动</button>
        <label class="keep"><input id="allowRisk" type="checkbox" /> 我知道占位符增减的后果（照旧写入）</label>
        <button id="applyEdit" type="button" class="hidden">确认写入字典</button>
        ${sameGroupKeys.length ? '<button id="keepApart" type="button" class="ghost">这组本来就该各留一条</button>' : ''}
        <span id="editState" class="subtle"></span>
      </div>
      <pre id="previewBox" class="preview hidden"></pre>
    </div>
    <div class="linkBlock">
      <label for="linkKeys">手工关联（把意思相关的别的 key 记成一组，值不同也算；存在本机 links.json，改了文案不会散）</label>
      <div class="row">
        <input id="linkKeys" placeholder="别的 key，空格或逗号分开，例如 common.stat.atk engine.label.atk" />
        <button id="doLink" type="button">加关联</button>
        <button id="doUnlink" type="button" class="ghost">把输入的 key 从手工组里摘掉</button>
      </div>
    </div>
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
  // ---- FB-048：改值要走「预览 → 确认」两步，确认才写字典
  let pendingPlan = null;
  const editState = () => $('editState');
  const parseKeys = text => String(text).split(/[\s,，、;；]+/).map(token => token.trim()).filter(token => token.includes('.'));
  const previewLine = item => [
    `${item.key}  ${item.file}:${item.line}${item.changed ? '' : '（这句没变）'}`,
    `  改前  ${String(item.oldValue).replace(/\n/g, '\\n')}`,
    `  改后  ${String(item.newValue).replace(/\n/g, '\\n')}`,
    `  源码  ${item.oldLine.trim()}`,
    `     →  ${item.newLine.trim()}`,
    ...item.warn.map(warn => `  提醒  ${warn}`),
    ...item.hard.map(hard => `  注意  ${hard}`),
    '',
  ].join('\n');

  $('previewEdit').onclick = async () => {
    const syncKeys = [...els.detailBody.querySelectorAll('input[data-sync]:checked')].map(input => input.dataset.sync);
    const allowRisk = $('allowRisk').checked ? [key, ...syncKeys] : [];
    pendingPlan = null;
    $('applyEdit').classList.add('hidden');
    editState().textContent = '预览中…';
    try {
      const { plan } = await json('api/preview', { method: 'POST', body: JSON.stringify({ key, value: $('valueText').value, syncKeys, allowRisk }) });
      pendingPlan = plan;
      const text = [...plan.items.map(previewLine), ...plan.blockers.map(blocker => `拦下  ${blocker}`)].join('\n');
      $('previewBox').textContent = text || '没有要写的改动。';
      $('previewBox').classList.remove('hidden');
      const toWrite = plan.items.filter(item => item.changed).length;
      if (toWrite) { $('applyEdit').classList.remove('hidden'); editState().textContent = `预览好了：要写 ${toWrite} 条（确认才写）`; }
      else editState().textContent = plan.blockers.length ? '被拦下，没东西可写（勾上「知道后果」再预览一次）' : '内容没变化';
    } catch (error) { editState().textContent = `预览失败：${error.message}`; }
  };

  $('applyEdit').onclick = async () => {
    if (!pendingPlan) { editState().textContent = '先点「预览改动」'; return; }
    $('applyEdit').disabled = true;
    try {
      const { ok, data } = await postJson('api/apply', { plan: pendingPlan, token: pendingPlan.token });
      if (!ok) {
        editState().textContent = `没写进去：${data.reason || '未知原因'}`;
        $('previewBox').textContent = (data.stale ?? []).join('\n') || '再预览一次看看现在的内容';
        $('previewBox').classList.remove('hidden');
        return;
      }
      editState().textContent = `已写入 ${data.written.length} 条，改前的文件备份在 ${String(data.backup).split(/[\\/]+/).pop()}`;
      // 写进字典 ≠ 界面上已经生效：界面读的是 dist 产物，要点顶部「应用文本」重新构建
      els.applyNote.dataset.pinned = '1';
      els.applyNote.textContent = `${data.written.length} 条已写进字典。界面上要看到，点顶部「应用文本（重新构建）」；`
        + '其中引擎与日志类的文案还要重启本机游戏服务进程才换，旧房间里已经打出来的那句不会回溯。';
      $('previewBox').classList.add('hidden');
      $('applyEdit').classList.add('hidden');
      pendingPlan = null;
      await load({ refresh: true });
    } finally { $('applyEdit').disabled = false; }
  };

  $('keepApart')?.addEventListener('click', async () => {
    const keys = [key, ...sameGroupKeys];
    await json('api/exclude', { method: 'POST', body: JSON.stringify({ keys, note: $('noteText')?.value ?? '', by: 'agent' }) });
    await load({ refresh: true });
  });

  $('doLink').onclick = async () => {
    const keys = [key, ...parseKeys($('linkKeys').value)];
    if (keys.length < 2) { editState().textContent = '关联要至少两条 key'; return; }
    const { ok, data } = await postJson('api/link', { keys, by: 'agent' });
    if (!ok) { editState().textContent = `关联没存：${data.error || '未知原因'}`; return; }
    $('linkKeys').value = '';
    await load({ refresh: true });
  };
  $('doUnlink').onclick = async () => {
    const keys = parseKeys($('linkKeys').value);
    if (!keys.length) { editState().textContent = '输入要摘掉的 key'; return; }
    await json('api/unlink', { method: 'POST', body: JSON.stringify({ keys, by: 'agent' }) });
    $('linkKeys').value = '';
    await load({ refresh: true });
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

// ---- FB-049：正式应用文本 = 跑一次 npm run build（不动游戏进程、不碰 git）
async function loadApplyStatus() {
  try {
    const { state, summary } = await json('api/apply-status');
    els.applyBadge.textContent = state.pendingCount ? `待应用 ${state.pendingCount} 条` : '';
    els.applyBadge.classList.toggle('hidden', !state.pendingCount);
    els.applyBtn.classList.toggle('needs', state.pendingCount > 0);
    if (!els.applyNote.dataset.pinned) els.applyNote.textContent = summary;
    return state;
  } catch { return null; }
}

els.applyBtn.onclick = async () => {
  const label = els.applyBtn.childNodes[0];
  const original = label.textContent;
  els.applyBtn.disabled = true;
  label.textContent = '构建中…（约 15 秒）';
  els.applyNote.dataset.pinned = '1';
  els.applyNote.textContent = '正在跑 npm run build（tsc --noEmit + vite build + scripts/build-server.mjs）…';
  try {
    const { ok, data } = await postJson('api/apply-build', {});
    els.applyNote.textContent = ok
      ? `构建通过（${data.seconds} 秒）：build-id ${data.buildIdBefore} → ${data.buildId}${data.changed ? '' : '（标识没变，说明源码与上次构建一致）'}。${data.notes[2]}`
      : `构建没过：${data.reason}；字典没有回滚，你的改动还在源码里。\n${(data.logTail ?? []).join('\n')}`;
    await load({ refresh: true });
  } finally {
    label.textContent = original;
    els.applyBtn.disabled = false;
    await loadApplyStatus();
    els.applyNote.dataset.pinned = '1';
  }
};

loadApplyStatus();
load();
