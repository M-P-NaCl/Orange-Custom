const $ = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kib = bytes => `${(bytes / 1024).toFixed(1)} KiB`;
const backupKey = 'orange-custom-sfx-picker-backup-v1';
let catalog, state, assets, currentId, saving = false, dirty = false, saveTimer, playToken = 0, activeAsset, comparison = false;
const audio = new Audio();
audio.preload = 'none';

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw Error(body.error ?? `请求失败：${response.status}`);
  return body;
}
function error(message) { $('error').textContent = message; $('error').hidden = !message; }
function current() { return catalog.events.find(e => e.id === currentId); }
function selected(id) { return state.selections[id]; }
function completed(id) { return ['selected', 'skip'].includes(selected(id)?.decision); }
function totals() {
  const chosen = Object.values(state.selections).filter(s => s.decision === 'selected');
  const ids = [...new Set(chosen.map(s => s.assetId))];
  return { count: catalog.events.filter(e => completed(e.id)).length, selected: chosen.length, silent: Object.values(state.selections).filter(s => s.decision === 'skip').length, unique: ids.length, bytes: ids.reduce((n, id) => n + assets.get(id).bytes, 0), ids };
}
function backup() {
  try { localStorage.setItem(backupKey, JSON.stringify({ ...state, dirty })); } catch { /* The server remains the primary save location. */ }
}
function scheduleSave() {
  dirty = true;
  backup();
  $('save-status').textContent = '正在保存…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 300);
}
async function flushSave() {
  if (saving || !dirty) return;
  saving = true;
  try {
    while (dirty) {
      dirty = false;
      const snapshot = structuredClone(state);
      let saved;
      try {
        saved = await request('/api/selection', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot) });
      } catch (cause) { dirty = true; throw cause; }
      state.revision = saved.revision;
      state.updatedAt = saved.updatedAt;
      backup();
    }
    $('save-status').textContent = '已保存到本机';
    error('');
  } catch (cause) {
    $('save-status').textContent = '尚未保存，请导出备份';
    backup();
    error(`${cause.message} 当前决定仍保留在本页，可先“导出决定”。`);
  } finally { saving = false; }
}
function filteredEvents() {
  const query = $('search').value.trim().toLowerCase();
  return catalog.events.filter(e => (!query || `${e.id} ${e.title} ${e.group}`.toLowerCase().includes(query)) && (!$('pending-only').checked || !completed(e.id)));
}
function renderSidebar() {
  const list = filteredEvents();
  $('event-count').textContent = `${catalog.events.length} 个细项`;
  let group;
  $('events').innerHTML = list.map(e => {
    const heading = e.group !== group ? `<div class="event-group">${escape(e.group)}</div>` : '';
    group = e.group;
    const choice = selected(e.id);
    const mark = choice?.decision === 'selected' ? '✓' : choice?.decision === 'skip' ? '—' : choice?.decision === 'replace' ? '待换' : '';
    return `${heading}<button class="event-item ${e.id === currentId ? 'current' : ''}" data-event="${escape(e.id)}" ${e.id === currentId ? 'aria-current="true"' : ''}><span class="event-code">${escape(e.id)}</span><span class="event-name">${escape(e.title)}</span><span class="mark ${choice?.decision === 'replace' ? 'wait' : ''}">${mark}</span></button>`;
  }).join('') || '<p class="empty">没有符合条件的操作。</p>';
  $('events').querySelectorAll('[data-event]').forEach(button => button.onclick = () => navigate(button.dataset.event));
}
function renderSummary() {
  const t = totals();
  $('progress').textContent = `${t.count} / ${catalog.events.length}`;
  $('progress-detail').textContent = `采用 ${t.selected} 项 · 静音 ${t.silent} 项 · 待决定 ${catalog.events.length - t.count} 项`;
  $('size').textContent = kib(t.bytes);
  $('budget-fill').style.width = `${Math.min(100, t.bytes / 524288 * 100)}%`;
  $('budget-detail').textContent = `${t.unique} 个独立文件 · ${t.bytes > 524288 ? '超出' : '预算'} 512 KiB${t.bytes > 524288 ? '，请调整选择' : ''}`;
  document.querySelector('.budget').classList.toggle('over', t.bytes > 524288);
}
function visibleCandidates() {
  return current().candidates.map((id, index) => ({ asset: assets.get(id), index })).filter(({ asset }) => !$('provider').value || asset.provider === $('provider').value);
}
function renderCandidates() {
  const event = current(), choice = selected(event.id), shown = visibleCandidates();
  $('empty').hidden = shown.length > 0;
  $('candidates').innerHTML = shown.map(({ asset: a, index }) => {
    const isSelected = choice?.decision === 'selected' && choice.assetId === a.id;
    const provider = catalog.providers.find(p => p.id === a.provider);
    const letter = String.fromCharCode(65 + index);
    return `<article class="candidate ${isSelected ? 'selected' : ''}" data-asset="${escape(a.id)}"><div class="candidate-top"><span class="candidate-letter"><span class="letter">${letter}</span>${escape(provider.name)}</span>${isSelected ? '<span class="selected-tag">已采用</span>' : ''}</div><h3>${escape(a.name)}</h3><p class="description">${escape(a.description)}</p><div class="candidate-bottom"><button class="play ${activeAsset === a.id ? 'playing' : ''}" data-play="${escape(a.id)}" aria-label="${activeAsset === a.id ? '停止' : '试听'}备选 ${letter}">${activeAsset === a.id ? '■ 停止' : '▶ 试听'}</button><span class="timing">${a.duration.toFixed(2)} 秒 · ${kib(a.bytes)}</span><button class="choose ${isSelected ? 'primary' : 'quiet'}" data-choose="${escape(a.id)}" aria-label="采用备选 ${letter}" aria-pressed="${isSelected}">${isSelected ? '已采用' : '采用此音效'}</button></div><div class="meta"><span class="file-name">${escape(a.sourceFile)}</span><a href="${escape(a.sourcePage)}" target="_blank" rel="noopener noreferrer">作者页面</a></div></article>`;
  }).join('');
  $('candidates').querySelectorAll('[data-play]').forEach(button => button.onclick = () => activeAsset === button.dataset.play ? stop() : audition(button.dataset.play));
  $('candidates').querySelectorAll('[data-choose]').forEach(button => button.onclick = () => choose(button.dataset.choose));
}
function renderDecision() {
  const choice = selected(currentId);
  $('decision-description').textContent = choice?.decision === 'selected' ? `已采用：${assets.get(choice.assetId).name}` : choice?.decision === 'skip' ? '本项不播放音效' : choice?.decision === 'replace' ? '已记录：需要更多备选，请在备注中描述方向' : '尚未决定';
  $('skip').setAttribute('aria-pressed', String(choice?.decision === 'skip'));
  $('replace').setAttribute('aria-pressed', String(choice?.decision === 'replace'));
  $('note').value = choice?.note ?? '';
}
function renderEvent() {
  const event = current();
  $('group').textContent = `${event.group} · ${event.id}`;
  $('event-title').textContent = event.title;
  $('event-hint').textContent = event.hint;
  const index = catalog.events.indexOf(event);
  $('previous').disabled = index === 0;
  $('next').disabled = index === catalog.events.length - 1;
  renderCandidates(); renderDecision();
}
function render() { renderSidebar(); renderSummary(); renderEvent(); }
function navigate(id) {
  if (!catalog.events.some(e => e.id === id)) return;
  stop(); currentId = id; location.hash = encodeURIComponent(id); render();
}
function choose(id) {
  if (!current().candidates.includes(id)) return;
  state.selections[currentId] = { decision: 'selected', assetId: id, note: selected(currentId)?.note ?? '' };
  render(); scheduleSave();
}
function decide(decision) {
  state.selections[currentId] = { decision, assetId: null, note: selected(currentId)?.note ?? '' };
  render(); scheduleSave();
}
function stop() {
  playToken++;
  comparison = false;
  activeAsset = null;
  audio.pause(); audio.currentTime = 0;
  $('compare').textContent = '连续比较本项备选';
  $('playing-status').textContent = '点“试听”比较声音，再决定采用哪一个。';
  if (catalog) renderCandidates();
}
async function playOne(id, token) {
  const a = assets.get(id);
  activeAsset = id;
  audio.src = `/${a.file}`;
  audio.volume = state.volume;
  renderCandidates();
  $('playing-status').textContent = `${comparison ? '连续比较 · ' : '正在试听 · '}${a.name}`;
  return new Promise(async (resolve, reject) => {
    const ended = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(Error(`无法播放 ${a.sourceFile}，请检查本机素材是否已准备。`)); };
    const paused = () => { if (token !== playToken) { cleanup(); resolve(); } };
    const cleanup = () => { audio.removeEventListener('ended', ended); audio.removeEventListener('error', failed); audio.removeEventListener('pause', paused); };
    audio.addEventListener('ended', ended); audio.addEventListener('error', failed); audio.addEventListener('pause', paused);
    try { await audio.play(); } catch (cause) { cleanup(); reject(cause); }
  });
}
async function audition(id) {
  stop(); const token = playToken;
  try { await playOne(id, token); if (token === playToken) stop(); } catch (cause) { if (token === playToken) { stop(); error(cause.message); } }
}
async function compare() {
  if (comparison) return stop();
  stop(); const token = playToken;
  comparison = true; $('compare').textContent = '结束连续比较';
  try {
    for (const { asset } of visibleCandidates()) {
      if (token !== playToken) return;
      await playOne(asset.id, token);
      if (token !== playToken) return;
      activeAsset = null; renderCandidates();
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    if (token === playToken) stop();
  } catch (cause) { if (token === playToken) { stop(); error(cause.message); } }
}
function downloadDecision() {
  const t = totals();
  const data = { schemaVersion: 1, tool: 'orange-custom-sfx-picker', exportedAt: new Date().toISOString(), selection: structuredClone(state), totals: { decided: t.count, selected: t.selected, silent: t.silent, uniqueFiles: t.unique, bytes: t.bytes, budgetBytes: 524288 }, selectedAssets: t.ids.map(id => assets.get(id)), providers: catalog.providers };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `OrangeCustom-音效决定-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function validateImport(input) {
  const data = input.selection ?? input;
  if (data.schemaVersion !== 1 || data.catalogId !== catalog.catalogId || typeof data.volume !== 'number' || !Number.isFinite(data.volume) || data.volume < 0 || data.volume > 1 || !data.selections || Array.isArray(data.selections) || typeof data.selections !== 'object') throw Error('选择文件格式或候选清单版本不匹配');
  const selections = {};
  for (const [id, value] of Object.entries(data.selections)) {
    const e = catalog.events.find(e => e.id === id);
    if (!e || !value || !['pending', 'selected', 'skip', 'replace'].includes(value.decision) || typeof value.note !== 'string' || value.note.length > 4000 || (value.decision === 'selected' && !e.candidates.includes(value.assetId))) throw Error(`无法识别操作 ${id} 的选择`);
    selections[id] = { decision: value.decision, assetId: value.decision === 'selected' ? value.assetId : null, note: value.note };
  }
  return { selections, volume: data.volume };
}
function updateVolume() { audio.volume = state.volume; $('volume').value = String(Math.round(state.volume * 100)); $('volume-value').textContent = `${Math.round(state.volume * 100)}%`; }

async function initialize() {
  [catalog, state] = await Promise.all([request('/api/catalog'), request('/api/selection')]);
  assets = new Map(catalog.assets.map(a => [a.id, a]));
  currentId = decodeURIComponent(location.hash.slice(1));
  if (!catalog.events.some(e => e.id === currentId)) currentId = catalog.events[0].id;
  try {
    const cached = JSON.parse(localStorage.getItem(backupKey));
    if (cached?.dirty && cached.revision === state.revision) { Object.assign(state, validateImport(cached)); dirty = true; }
  } catch { /* Invalid browser backups never replace the server's saved document. */ }
  $('provider').innerHTML += catalog.providers.map(p => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('');
  $('licenses').innerHTML = catalog.providers.map(p => `<div class="license"><strong>${escape(p.name)}</strong><p>${escape(p.condition)}</p><a href="${escape(p.terms)}" target="_blank" rel="noopener noreferrer">作者使用条款</a></div>`).join('');
  updateVolume(); render();
  $('save-status').textContent = '已读取本机决定';
  $('search').oninput = renderSidebar;
  $('pending-only').onchange = renderSidebar;
  $('provider').onchange = () => { stop(); renderCandidates(); };
  $('previous').onclick = () => navigate(catalog.events[catalog.events.indexOf(current()) - 1]?.id);
  $('next').onclick = () => navigate(catalog.events[catalog.events.indexOf(current()) + 1]?.id);
  $('compare').onclick = compare; $('stop').onclick = stop;
  $('skip').onclick = () => decide('skip'); $('replace').onclick = () => decide('replace');
  $('clear-event').onclick = () => {
    const note = selected(currentId)?.note ?? '';
    if (note) state.selections[currentId] = { decision: 'pending', assetId: null, note };
    else delete state.selections[currentId];
    render(); scheduleSave();
  };
  $('note').oninput = () => {
    state.selections[currentId] = { decision: 'pending', assetId: null, ...selected(currentId), note: $('note').value };
    scheduleSave();
  };
  $('volume').oninput = () => { state.volume = Number($('volume').value) / 100; updateVolume(); scheduleSave(); };
  $('export').onclick = downloadDecision;
  $('import').onclick = () => $('import-file').click();
  $('import-file').onchange = async () => {
    const file = $('import-file').files[0];
    if (!file) return;
    try {
      if (file.size > 200_000) throw Error('选择文件过大');
      const next = validateImport(JSON.parse(await file.text()));
      if (Object.keys(state.selections).length && !confirm('导入会替换当前选择和备注。建议先导出备份，是否继续？')) return;
      stop(); Object.assign(state, next); updateVolume(); render(); error(''); scheduleSave();
    } catch (cause) { error(`未导入：${cause.message}`); }
    finally { $('import-file').value = ''; }
  };
  $('reset').onclick = () => {
    if (!confirm('清空所有选择和备注？此操作会保存到本机，请先导出需要保留的决定。')) return;
    state.selections = {}; render(); scheduleSave();
  };
  document.onkeydown = event => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') { stop(); return; }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); navigate(catalog.events[catalog.events.indexOf(current()) + (event.key === 'ArrowLeft' ? -1 : 1)]?.id); return;
    }
    const index = Number(event.code.replace('Digit', '')) - 1;
    if (/^Digit[1-4]$/.test(event.code)) { event.preventDefault(); const id = current().candidates[index]; if (event.shiftKey) choose(id); else audition(id); }
  };
  window.addEventListener('beforeunload', event => { if (dirty || saving) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (id !== currentId) navigate(id); });
  if (dirty) flushSave();
}
initialize().catch(cause => { error(`无法打开工具：${cause.message}`); $('save-status').textContent = '读取失败'; });
