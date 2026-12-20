/**
 * FB-146：界面管理工具的拾取器与面板（注入到游戏页里跑）。
 *
 * 与游戏同一文档，所以能直接点选界面元素。三种模式：
 *  - **操作**：点击照常操作游戏（工具只挂一个抽屉）；
 *  - **反馈**：点一个界面元素 → 反查 key → 填表记一条反馈（单独维护，编号 UI-xxx）；
 *  - **文本**：点一段带词条的文字 → 定位 key → 改文案（同句联动）→ 预览 → 写字典 → 重建。
 *
 * 反馈/文本模式会拦截点击（不触发游戏操作），翻页走抽屉里的导航按钮。模式记在 localStorage。
 */
const MODES = [['operate', '操作'], ['feedback', '反馈'], ['text', '文本']];
const NAV = [['概览', 'home'], ['对局', 'play'], ['工坊', 'workshop'], ['设置', 'settings']];
const store = { mode: localStorage.getItem('forge-ui-mode') || 'operate' };

const api = async (path, body) => {
  // 拾取器注入在游戏页（位于 /）里跑：相对路径 api/… 会解析成 /api/… 被代理转到隔离实例（回
  // 「本机操作凭证无效」/「接口不存在」）。工具自有接口都挂在 /ui/ 下，这里统一补上；已是绝对路径的原样用。
  const url = path.startsWith('/') ? path : `/ui/${path}`;
  const response = await fetch(url, body === undefined
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
};
const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/* ------------------------------------------------------------------ 抽屉骨架 */

const root = document.createElement('div');
root.id = 'forge-ui-tool';
root.innerHTML = `
  <aside class="forge-ui-drawer" aria-label="界面管理工具">
    <header class="forge-ui-head">
      <strong class="forge-ui-title">界面管理</strong>
      <span class="forge-ui-status" id="forge-ui-status">…</span>
      <button class="forge-ui-restart" data-action="restart" title="重启隔离实例">重启</button>
      <button class="forge-ui-collapse" data-action="collapse" title="收起/展开">收起</button>
    </header>
    <nav class="forge-ui-modes" id="forge-ui-modes"></nav>
    <nav class="forge-ui-nav" id="forge-ui-nav"></nav>
    <div class="forge-ui-body" id="forge-ui-body"></div>
  </aside>`;
document.body.appendChild(root);

const els = {
  status: root.querySelector('#forge-ui-status'),
  modes: root.querySelector('#forge-ui-modes'),
  nav: root.querySelector('#forge-ui-nav'),
  body: root.querySelector('#forge-ui-body'),
};

// 瞬时提示（已记／已写入／重建完成／报错）：renderStatus 在 statusLock 有效期内不覆盖它，
// 否则 render() 紧跟的 renderStatus 会在几十毫秒内把确认语冲成「实例 :端口」。
let statusLock = 0;
function flashStatus(message, ms = 4000) { els.status.textContent = message; statusLock = Date.now() + ms; }

/* ------------------------------------------------------------------ 状态 */

const state = {
  pick: null,            // { text, markedKey, page, selector, result }
  view: 'pick',          // pick | list（反馈模式子视图）
  feedback: [], summary: null,
  meta: null,
  preview: null,         // 文本预览计划
  busy: false,
  hover: null,
};

/* ------------------------------------------------------------------ 渲染 */

function renderModes() {
  els.modes.innerHTML = MODES.map(([id, label]) =>
    `<button data-mode="${id}" class="${store.mode === id ? 'on' : ''}" aria-pressed="${store.mode === id}">${label}</button>`).join('');
}
function renderNav() {
  els.nav.innerHTML = NAV.map(([label]) => `<button data-nav="${esc(label)}" title="翻到${esc(label)}">${esc(label)}</button>`).join('');
  els.nav.classList.toggle('hidden', store.mode === 'operate');
}
function renderStatus() {
  api('api/instance').then(info => {
    if (Date.now() < statusLock) return;
    els.status.textContent = info.running ? `实例 :${info.localPort}` : '实例未就绪';
    els.status.classList.toggle('down', !info.running);
  }).catch(() => { if (Date.now() >= statusLock) els.status.textContent = '实例？'; });
}

function renderBody() {
  if (store.mode === 'operate') {
    els.body.innerHTML = `<p class="forge-ui-hint">操作模式：点击照常操作游戏。切到「反馈」或「文本」再点界面元素即可拾取。</p>`;
    return;
  }
  if (store.mode === 'feedback') return renderFeedback();
  return renderText();
}

function renderFeedback() {
  const tabs = `<div class="forge-ui-tabs">
    <button data-view="pick" class="${state.view === 'pick' ? 'on' : ''}">拾取记录</button>
    <button data-view="list" class="${state.view === 'list' ? 'on' : ''}">反馈列表</button>
  </div>`;
  if (state.view === 'list') {
    const items = state.feedback.map(item => `
      <li class="forge-ui-item">
        <span class="forge-ui-id">${esc(item.id)}</span>
        <span class="forge-ui-item-title">${esc(item.title)}</span>
        <span class="forge-ui-item-status">${esc(item.status)}</span>
      </li>`).join('');
    els.body.innerHTML = `${tabs}<p class="forge-ui-hint">共 ${state.summary?.total ?? 0} 条（未处理 ${state.summary?.open ?? 0}）。点界面元素记新反馈。</p>
      <ul class="forge-ui-list">${items || '<li class="forge-ui-hint">还没有反馈。</li>'}</ul>`;
    return;
  }
  if (!state.pick) {
    els.body.innerHTML = `${tabs}<p class="forge-ui-hint">点一个界面元素来记录反馈。带词条标记的元素会直接定位到 key。</p>`;
    return;
  }
  const pick = state.pick;
  const result = pick.result;
  const target = result.source === 'candidates' ? '' : `<p class="forge-ui-key">key：<code>${esc(result.key || '（未定位）')}</code> · ${esc(result.source)}</p>`;
  const candidateHtml = result.source === 'candidates'
    ? `<ul class="forge-ui-cands">${result.candidates.map((c, i) => `<li><button data-cand="${i}"><code>${esc(c.key)}</code> ${esc(c.row?.value ?? '')}</button></li>`).join('')}</ul>`
    : '';
  const enums = state.meta?.enums ?? {};
  els.body.innerHTML = `${tabs}
    <div class="forge-ui-pickinfo">拾取：<q>${esc(pick.text)}</q>${target}${candidateHtml}</div>
    <form class="forge-ui-form" id="forge-ui-feedback-form">
      <label>标题<input name="title" value="${esc(pick.text).slice(0, 60)}" /></label>
      <label>严重度<select name="severity">${(enums.severities ?? []).map(s => `<option${s === '一般' ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
      <label>模块<select name="area"><option value="">（不选）</option>${(enums.areas ?? []).map(a => `<option>${esc(a)}</option>`).join('')}</select></label>
      <label>说明<textarea name="detail" rows="3" placeholder="想怎么改、为什么"></textarea></label>
      <div class="forge-ui-actions">
        <button type="submit" data-action="record">记录反馈</button>
        <button type="button" data-action="repick">重选</button>
      </div>
    </form>`;
}

function renderText() {
  if (!state.pick) {
    els.body.innerHTML = `<p class="forge-ui-hint">点一段带词条的文字来改文案。没标记的会走反查＋已学映射，歧义时让你挑。</p>`;
    return;
  }
  const pick = state.pick;
  const result = pick.result;
  const target = result.source === 'candidates' ? '' : result.row;
  if (result.source === 'candidates') {
    els.body.innerHTML = `<p class="forge-ui-hint">「${esc(pick.text)}」对上多条，挑一条：</p>
      <ul class="forge-ui-cands">${result.candidates.map((c, i) => `<li><button data-cand="${i}"><code>${esc(c.key)}</code> ${esc(c.row?.value ?? '')}</button></li>`).join('')}</ul>`;
    return;
  }
  if (!target) {
    els.body.innerHTML = `<p class="forge-ui-hint">「${esc(pick.text)}」没对上任何词条。</p><div class="forge-ui-actions"><button data-action="repick">重选</button></div>`;
    return;
  }
  const related = (target.related ?? []).map(item => `<label class="forge-ui-sync"><input type="checkbox" value="${esc(item.key)}" checked /> ${esc(item.key)}<small>${esc(item.source)}</small></label>`).join('');
  const previewHtml = state.preview ? `
    <div class="forge-ui-preview">
      ${state.preview.blockers.map(b => `<p class="forge-ui-block">⚠ ${esc(b)}</p>`).join('')}
      ${state.preview.items.map(item => `<p><code>${esc(item.key)}</code>：${esc(item.oldValue)} → <b>${esc(item.newValue)}</b><small>${esc(item.file)}:${item.line}</small></p>`).join('')}
      <div class="forge-ui-actions">
        <button data-action="write" ${state.preview.blockers.length ? 'disabled' : ''}>写入字典</button>
        <button data-action="allowrisk" ${state.preview.blockers.length ? '' : 'disabled'}>我知道后果</button>
      </div>
    </div>` : '';
  els.body.innerHTML = `
    <p class="forge-ui-key"><code>${esc(target.key)}</code> · ${esc(target.source ?? '')}</p>
    <p class="forge-ui-value">当前：${esc(target.value)}</p>
    <form class="forge-ui-form" id="forge-ui-text-form">
      <label>新文案<textarea name="value" rows="3">${esc(target.value)}</textarea></label>
      ${related ? `<div class="forge-ui-related"><small>同句 / 手工相关（一起改）：</small>${related}</div>` : ''}
      <div class="forge-ui-actions">
        <button type="submit" data-action="preview">预览改动</button>
        <button type="button" data-action="repick">重选</button>
        <button type="button" data-action="rebuild">重建并重启</button>
      </div>
    </form>${previewHtml}`;
}

function render() { renderModes(); renderNav(); renderBody(); renderStatus(); }

/* ------------------------------------------------------------------ 拾取 */

function describeSelector(el) {
  const parts = [];
  let node = el;
  for (let depth = 0; node && depth < 3; depth += 1) {
    const tag = node.tagName?.toLowerCase() ?? '';
    if (!tag || tag === 'body' || tag === 'html') break;
    const cls = (node.className && typeof node.className === 'string' ? node.className.split(/\s+/)[0] : '');
    parts.unshift(cls ? `${tag}.${cls}` : tag);
    node = node.parentElement;
  }
  return parts.join(' > ');
}

function pickFromEvent(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const marked = target.closest('[data-text-key]');
  const markedKey = marked?.getAttribute('data-text-key') ?? '';
  const source = marked ?? target;
  const text = (source.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return;
  const page = location.pathname;
  const selector = describeSelector(source);
  api('api/pick', { text, markedKey, page, selector }).then(async result => {
    state.pick = { text, markedKey, page, selector, result };
    state.preview = null;
    state.view = 'pick';
    // 定位到 key 就补上同句/手工相关（文本模式的联动勾选要用）；取不到就不显示勾选，不拦拾取。
    if (result.key && result.row) {
      try {
        const rel = await api(`api/related?key=${encodeURIComponent(result.key)}`);
        result.row = { ...result.row, related: rel.related ?? [], source: rel.source ?? '' };
      } catch { /* 关联取不到就算了 */ }
    }
    render();
    if (result.source !== 'candidates' && result.key && store.mode === 'feedback') {
      api('api/mapping', { text, key: result.key }).catch(() => {});
    }
  }).catch(error => { flashStatus(error.message); });
}

/* ------------------------------------------------------------------ 事件 */

let hoverEl = null;
function setHover(el) {
  if (hoverEl === el) return;
  hoverEl?.classList.remove('forge-ui-hover');
  hoverEl = el;
  el?.classList.add('forge-ui-hover');
}

document.addEventListener('click', event => {
  if (store.mode === 'operate') return;
  if (root.contains(event.target)) return;                 // 抽屉内部照常
  event.preventDefault();
  event.stopPropagation();
  pickFromEvent(event);
}, true);
document.addEventListener('mouseover', event => {
  if (store.mode === 'operate' || !(event.target instanceof Element)) return setHover(null);
  setHover(event.target.closest('[data-text-key]') ?? event.target);
}, true);
document.addEventListener('mouseout', event => { if (store.mode !== 'operate') setHover(null); }, true);

root.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  // 抽屉里的按钮全是 JS 动作：拦下默认行为，别让 type="submit" 的按钮（记录反馈／预览改动）
  // 把表单提交成整页导航，把抽屉状态冲掉。Enter 触发的那一份由下面的 submit 监听接住。
  event.preventDefault();
  const { mode, nav, view, action, cand } = button.dataset;
  try {
    if (mode) {
      store.mode = mode; localStorage.setItem('forge-ui-mode', mode);
      state.pick = null; state.preview = null; state.view = 'pick';
      if (mode === 'feedback') await loadFeedback();
      render();
      return;
    }
    if (nav) {
      const item = [...document.querySelectorAll('.nav-item')].find(node => node.textContent.includes(nav));
      item?.click();
      return;
    }
    if (view) { state.view = view; if (view === 'list') await loadFeedback(); render(); return; }
    if (cand !== undefined && state.pick) {
      const chosen = state.pick.result.candidates[Number(cand)];
      if (chosen) {
        await api('api/mapping', { text: state.pick.text, key: chosen.key });
        const fresh = await api('api/pick', { text: state.pick.text, markedKey: '', page: state.pick.page, selector: state.pick.selector });
        state.pick = { ...state.pick, result: fresh };
        state.preview = null;
        render();
      }
      return;
    }
    if (action === 'repick') { state.pick = null; state.preview = null; render(); return; }
    if (action === 'restart') { await api('api/instance/restart', {}); statusLock = 0; renderStatus(); return; }
    if (action === 'collapse') { root.classList.toggle('collapsed'); button.textContent = root.classList.contains('collapsed') ? '展开' : '收起'; return; }
    if (action === 'record') {
      const form = root.querySelector('#forge-ui-feedback-form');
      const data = Object.fromEntries(new FormData(form));
      const { item } = await api('api/feedback', { ...data, pick: state.pick ? { text: state.pick.text, key: state.pick.result.key, page: state.pick.page, selector: state.pick.selector } : {} });
      await loadFeedback();
      state.pick = null; state.view = 'list';
      render();
      flashStatus(`已记 ${item.id}`);
      return;
    }
    if (action === 'preview') {
      const form = root.querySelector('#forge-ui-text-form');
      const value = form.querySelector('[name=value]').value;
      const syncKeys = [...root.querySelectorAll('.forge-ui-sync input:checked')].map(input => input.value);
      state.preview = (await api('api/texts/preview', { key: state.pick.result.key, value, syncKeys })).plan;
      render();
      return;
    }
    if (action === 'allowrisk') {
      const form = root.querySelector('#forge-ui-text-form');
      const value = form.querySelector('[name=value]').value;
      const syncKeys = [...root.querySelectorAll('.forge-ui-sync input:checked')].map(input => input.value);
      state.preview = (await api('api/texts/preview', { key: state.pick.result.key, value, syncKeys, allowRisk: [state.pick.result.key, ...syncKeys] })).plan;
      render();
      return;
    }
    if (action === 'write') {
      const result = await api('api/texts/apply', { plan: state.preview, token: state.preview.token });
      state.preview = null; state.pick = null;
      render();
      flashStatus(result.ok ? `已写入 ${result.written?.length ?? 0} 条` : (result.reason ?? '没写入'));
      return;
    }
    if (action === 'rebuild') {
      flashStatus('重建中…', 60000);
      const result = await api('api/rebuild', { full: true });
      flashStatus(result.ui?.ok ? '重建完成' : '重建失败（看日志）');
      return;
    }
  } catch (error) { flashStatus(error.message); }
});

// Enter 在表单里触发的是 submit（不是按钮 click）：拦下导航，转去点那张表单的提交按钮，
// 按钮 click 又会被上面的点击监听 preventDefault，不会再提交一次——不会打转。
root.addEventListener('submit', event => {
  event.preventDefault();
  event.target.querySelector('button[type="submit"]')?.click();
});

async function loadFeedback() {
  try {
    const data = await api('api/feedback');
    state.feedback = data.items; state.summary = data.summary;
  } catch { /* 服务没起就先空着 */ }
}

/* ------------------------------------------------------------------ 启动 */

state.meta = api('api/meta').catch(() => null).then(meta => { state.meta = meta; });
loadFeedback();
render();
setInterval(renderStatus, 8000);
