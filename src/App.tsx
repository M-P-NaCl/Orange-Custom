import { useCallback, useEffect, useState } from 'react';
import { t } from './shared/text';
import { BookOpen, ChevronLeft, ChevronRight, Gamepad2, Hammer, Home, Moon, Settings as SettingsIcon, Sun, X } from 'lucide-react';
import type { ContentPack, Definition } from './shared/types';
import { APP_VERSION, BUILD_ID, PROTOCOL_VERSION, RULE_VERSION } from './shared/types';
import { definitions, samplePack, toCatalog } from './shared/sample';
import { validatePack } from './shared/content';
import { EffectLocationError } from './shared/effectErrors';
import { CREATE_AFTER_RELOAD, useRoom, type LocalConfig } from './client/useRoom';
import { useTheme } from './client/theme';
import { Play } from './components/Play';
import { Settings } from './components/Settings';
import { PhotonSettings } from './components/PhotonConnect';
import { HomeShowcase } from './components/HomeShowcase';
import { ContentDetails, inspectDefinition } from './components/ContentDetails';
import { Workshop } from './workshop/Workshop';
import type { SubgraphTemplate } from './shared/graph/subgraphTemplates';

type Page = 'home' | 'play' | 'workshop' | 'help' | 'settings';
export function App() {
  const [page, setPage] = useState<Page>(() => sessionStorage.getItem(CREATE_AFTER_RELOAD) ? 'play' : 'home'); const [library, setLibrary] = useState<ContentPack>(samplePack());
  const [config, setConfig] = useState<LocalConfig>(); const [toast, setToast] = useState(''); const [editing, setEditing] = useState<Definition>();
  const [inspection, setInspection] = useState<string>();
  // FB-037：主页随机作品的「查看明细」弹窗（与工坊、对局里的明细弹窗同一套组件）。
  const [showcase, setShowcase] = useState<Definition>();
  // FB-085（真人 2026-11-20 14:58：「给屏幕左侧菜单增加收起/展开功能。要注意屏幕其余元素的排版」，
  // 2026-11-20 当面定的两条口径）：宽屏下把左侧菜单收成一条 78px 的图标栏，对局因此能给棋盘多让出
  // 146px。落点是侧栏右边缘那颗骑缝小圆钮（收起与展开都在同一个位置，不参与品牌行、导航项、
  // 底部版本号那三排的排版）；收起来那一档与窄屏 ≤900px 的自动图标栏用同一套尺寸与隐字规则。
  // 他这条明确**不写本机存储**：刷新与重开都回到展开，收起只是这一趟按的一下，
  // 与「动画效果」「音乐开关」那种记到 localStorage 的口味不是一类（那两条是当面选的另一档）。
  // 窄屏 ≤900px 本来就是图标栏，那颗按钮在那儿不出现（见 styles.css 的 .sidebar-collapse）。
  const [navCollapsed, setNavCollapsed] = useState(false);
  const { theme, preference, setPreference, toggle: toggleTheme } = useTheme();
  const notify = useCallback((message: string) => setToast(message), []);
  const room = useRoom(config, notify);
  useEffect(() => { let active = true; Promise.all([fetch('/api/config').then(r => r.json()), fetch('/api/library').then(r => r.json())]).then(([cfg, pack]) => { if (active) { setConfig(cfg); setLibrary(validatePack(pack, true)); } }).catch(() => notify(t('room.ui.value_0.4'))); return () => { active = false; }; }, [notify]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6500); return () => clearTimeout(timer); }, [toast]);
  async function savePack(pack: ContentPack) {
    await updateLibrary('POST', validatePack(pack));
  }
  async function deleteWorks(ids: string[]) {
    await updateLibrary('DELETE', { ids });
  }
  async function updateSubgraphTemplates(method: 'POST' | 'PATCH' | 'DELETE', payload: SubgraphTemplate | SubgraphTemplate[] | { id: string; displayName?: string }): Promise<SubgraphTemplate[]> {
    return await writeLocalContent('/api/subgraph-templates', method, payload);
  }
  async function updateLibrary(method: 'POST' | 'DELETE', payload: ContentPack | { ids: string[] }) {
    await writeLocalContent('/api/library', method, payload);
    const stored = await fetch('/api/library').then(r => r.json()); setLibrary(validatePack(stored, true));
  }
  async function writeLocalContent(path: string, method: 'POST' | 'PATCH' | 'DELETE', payload: unknown) {
    const currentResponse = await fetch('/api/config', { cache: 'no-store' });
    if (!currentResponse.ok) throw new Error(t('room.ui.value_1.5'));
    const current: LocalConfig = await currentResponse.json();
    if (current.build !== BUILD_ID || current.protocol !== PROTOCOL_VERSION || current.rules !== RULE_VERSION) {
      throw new Error(t('room.ui.value_2.5'));
    }
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Forge-Key': current.hostKey }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) {
      const message = result.error ?? t('room.ui.value_3.5');
      throw result.location ? new EffectLocationError(message, result.location) : new Error(message);
    }
    return result;
  }
  const catalog = toCatalog(library);
  return <div className={`app-shell ${navCollapsed ? 'nav-collapsed' : ''}`}>
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('home')} aria-label={t('room.ui.s310')}>Orange Custom</button>
      <nav>{([
        ['home', Home, t('room.ui.value_4.5')], ['play', Gamepad2, t('room.ui.value_5.5')], ['workshop', Hammer, t('room.ui.value_6.4')], ['help', BookOpen, t('room.ui.value_7.3')], ['settings', SettingsIcon, t('room.ui.value_8.4')],
      ] as const).map(([id, Icon, label]) => <button key={id} aria-label={label} title={label} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => { setPage(id); if (id === 'workshop') setEditing(undefined); }}><Icon size={19} /><span>{label}</span>{id === 'play' && room.room && <span className="live-dot" />}</button>)}</nav>
      <div className="sidebar-footer">v{APP_VERSION}<button className="text-button theme-toggle" onClick={toggleTheme} title={theme === 'dark' ? t('room.ui.value_9.4') : t('room.ui.value_10.4')}>{theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}{theme === 'dark' ? t('room.ui.value_11.4') : t('room.ui.value_12.3')}</button></div>
      {/* FB-085（真人 2026-11-20 14:58）：收起/展开那颗骑缝小圆钮——半个身子压在侧栏右边框上，
          两态都在同一个位置，所以收起时不会去挤品牌行、导航项与底部那一排（样式见 styles.css）。 */}
      <button type="button" className="sidebar-collapse" onClick={() => setNavCollapsed(value => !value)} aria-label={navCollapsed ? t('room.ui.nav_expand') : t('room.ui.nav_collapse')} title={navCollapsed ? t('room.ui.nav_expand') : t('room.ui.nav_collapse')}>{navCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}</button>
    </aside>
    <main className={`main-content page-${page}`}>
      {page === 'home' && <section className="page-inner home-page">
        <h1>Orange Custom</h1>
        <div className="inline-actions">
          <button className="button primary" onClick={() => setPage('play')}>{t('room.ui.jsx.69')}</button>
          <button className="button secondary" onClick={() => { setEditing(undefined); setPage('workshop'); }}>{t('room.ui.jsx.70')}</button>
        </div>
        <HomeShowcase works={definitions(catalog)} onEdit={work => { setEditing(work); setInspection(undefined); setPage('workshop'); }} onInspect={work => setShowcase(work)} />
      </section>}
      {page === 'play' && <Play network={room} config={config} library={library} savePack={savePack} notify={notify} onInspectFault={(id,blockId)=>{const source=definitions(room.room?.catalog??catalog).find(d=>d.id===id);if(source){setEditing(source);setInspection(blockId);setPage('workshop');}}} />}
      {page === 'workshop' && <Workshop library={library} initial={editing} faultBlockId={inspection} savePack={savePack} deleteWorks={deleteWorks} updateSubgraphTemplates={updateSubgraphTemplates} notify={notify} openSettings={() => { setEditing(undefined); setPage('settings'); }} />}
      {page === 'help' && <Help />}
      {page === 'settings' && <><Settings theme={theme} preference={preference} setPreference={setPreference} /><div className="page-inner"><PhotonSettings config={config} notify={notify} /></div></>}
    </main>
    {showcase && <ContentDetails item={inspectDefinition(showcase)} catalog={catalog} close={() => setShowcase(undefined)} />}
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label={t('room.ui.s309')}><X size={16} /></button></div>}
  </div>;
}

function Help() {
  return <div className="page-inner help-page"><h1>{t('room.ui.value_7.3')}</h1><p className="lead">{t('room.ui.jsx.71')}</p><div className="help-grid">
    <article><h2>{t('roomm.5288')}</h2><p>{t('roomm.5289')}</p><p>{t('roomm.5290')}</p><p>{t('roomm.5291')}</p></article>
    <article><h2>{t('roomm.5292')}</h2><p>{t('roomm.5293')}</p><p>{t('roomm.5294')}</p><p>{t('roomm.5295')}</p></article>
    <article><h2>{t('roomm.5296')}</h2><p>{t('roomm.5297')}</p><p>{t('roomm.5298')}</p><p>{t('roomm.5299')}</p></article>
    <article><h2>{t('roomm.5300')}</h2><p>{t('roomm.5301')}</p><p>{t('roomm.5302')}</p></article>
    <article><h2>{t('roomm.5303')}</h2><p>{t('roomm.5304')}</p><p>{t('roomm.5305')}</p></article>
    <article><h2>{t('roomm.5306')}</h2><p>{t('roomm.5307')}</p><p>{t('roomm.5308')}</p></article>
  </div><div className="help-reference"><BookOpen size={18} /><span>{t('room.ui.jsx.72')}</span><a href="https://fruitbatfactory.com/100orange/userguide2.html" target="_blank" rel="noreferrer">{t('room.ui.jsx.73')}</a><a href="https://steamcommunity.com/app/282800/discussions/0/690871474424173350/" target="_blank" rel="noreferrer">{t('room.ui.jsx.74')}</a></div></div>;
}
