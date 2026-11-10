import { useCallback, useEffect, useState } from 'react';
import { t } from './shared/text';
import { BookOpen, Gamepad2, Hammer, Home, Moon, Settings as SettingsIcon, Sun, X } from 'lucide-react';
import type { ContentPack, Definition } from './shared/types';
import { APP_VERSION, BUILD_ID, PROTOCOL_VERSION, RULE_VERSION } from './shared/types';
import { definitions, samplePack, toCatalog } from './shared/sample';
import { validatePack } from './shared/content';
import { EffectLocationError } from './shared/effectErrors';
import { CREATE_AFTER_RELOAD, useRoom, type LocalConfig } from './client/useRoom';
import { useTheme } from './client/theme';
import { Play } from './components/Play';
import { Settings } from './components/Settings';
import { HomeShowcase } from './components/HomeShowcase';
import { ContentDetails, inspectDefinition } from './components/ContentDetails';
import { Workshop } from './workshop/Workshop';

type Page = 'home' | 'play' | 'workshop' | 'help' | 'settings';
export function App() {
  const [page, setPage] = useState<Page>(() => sessionStorage.getItem(CREATE_AFTER_RELOAD) ? 'play' : 'home'); const [library, setLibrary] = useState<ContentPack>(samplePack());
  const [config, setConfig] = useState<LocalConfig>(); const [toast, setToast] = useState(''); const [editing, setEditing] = useState<Definition>();
  const [inspection, setInspection] = useState<string>();
  // FB-037：主页随机作品的「查看明细」弹窗（与工坊、对局里的明细弹窗同一套组件）。
  const [showcase, setShowcase] = useState<Definition>();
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
  async function updateLibrary(method: 'POST' | 'DELETE', payload: ContentPack | { ids: string[] }) {
    const currentResponse = await fetch('/api/config', { cache: 'no-store' });
    if (!currentResponse.ok) throw new Error(t('room.ui.value_1.5'));
    const current: LocalConfig = await currentResponse.json();
    if (current.build !== BUILD_ID || current.protocol !== PROTOCOL_VERSION || current.rules !== RULE_VERSION) {
      throw new Error(t('room.ui.value_2.5'));
    }
    const response = await fetch('/api/library', { method, headers: { 'Content-Type': 'application/json', 'X-Forge-Key': current.hostKey }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) {
      const message = result.error ?? t('room.ui.value_3.5');
      throw result.location ? new EffectLocationError(message, result.location) : new Error(message);
    }
    const stored = await fetch('/api/library').then(r => r.json()); setLibrary(validatePack(stored, true));
  }
  const catalog = toCatalog(library);
  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('home')} aria-label={t('room.ui.s310')}>Orange Custom</button>
      <nav>{([
        ['home', Home, t('room.ui.value_4.5')], ['play', Gamepad2, t('room.ui.value_5.5')], ['workshop', Hammer, t('room.ui.value_6.4')], ['help', BookOpen, t('room.ui.value_7.3')], ['settings', SettingsIcon, t('room.ui.value_8.4')],
      ] as const).map(([id, Icon, label]) => <button key={id} aria-label={label} title={label} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => { setPage(id); if (id === 'workshop') setEditing(undefined); }}><Icon size={19} /><span>{label}</span>{id === 'play' && room.room && <span className="live-dot" />}</button>)}</nav>
      <div className="sidebar-footer">v{APP_VERSION}<button className="text-button theme-toggle" onClick={toggleTheme} title={theme === 'dark' ? t('room.ui.value_9.4') : t('room.ui.value_10.4')}>{theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}{theme === 'dark' ? t('room.ui.value_11.4') : t('room.ui.value_12.3')}</button></div>
    </aside>
    <main className={`main-content page-${page}`}>
      {page === 'home' && <section className="page-inner home-page">
        <h1>Orange Custom</h1>
        <div className="inline-actions">
          <button className="button primary" onClick={() => setPage('play')}>创建或加入房间</button>
          <button className="button secondary" onClick={() => { setEditing(undefined); setPage('workshop'); }}>打开工坊</button>
        </div>
        <HomeShowcase works={definitions(catalog)} onEdit={work => { setEditing(work); setInspection(undefined); setPage('workshop'); }} onInspect={work => setShowcase(work)} />
      </section>}
      {page === 'play' && <Play network={room} config={config} library={library} savePack={savePack} notify={notify} onInspectFault={(id,blockId)=>{const source=definitions(room.room?.catalog??catalog).find(d=>d.id===id);if(source){setEditing(source);setInspection(blockId);setPage('workshop');}}} />}
      {page === 'workshop' && <Workshop library={library} initial={editing} faultBlockId={inspection} savePack={savePack} deleteWorks={deleteWorks} notify={notify} openSettings={() => { setEditing(undefined); setPage('settings'); }} />}
      {page === 'help' && <Help />}
      {page === 'settings' && <Settings theme={theme} preference={preference} setPreference={setPreference} />}
    </main>
    {showcase && <ContentDetails item={inspectDefinition(showcase)} catalog={catalog} close={() => setShowcase(undefined)} />}
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label={t('room.ui.s309')}><X size={16} /></button></div>}
  </div>;
}

function Help() {
  return <div className="page-inner help-page"><h1>规则与指南</h1><p className="lead">所有创作与游戏数据都保存在本机。对局联网发生在你与房主之间；使用「AI 编写」时，游戏只导出文档并检查你上传的回复，不会主动联系第三方服务。</p><div className="help-grid">
    <article><h2>{t('roomm.5288')}</h2><p>{t('roomm.5289')}</p><p>{t('roomm.5290')}</p><p>{t('roomm.5291')}</p></article>
    <article><h2>{t('roomm.5292')}</h2><p>{t('roomm.5293')}</p><p>{t('roomm.5294')}</p><p>{t('roomm.5295')}</p></article>
    <article><h2>{t('roomm.5296')}</h2><p>{t('roomm.5297')}</p><p>{t('roomm.5298')}</p><p>{t('roomm.5299')}</p></article>
    <article><h2>{t('roomm.5300')}</h2><p>{t('roomm.5301')}</p><p>{t('roomm.5302')}</p></article>
    <article><h2>{t('roomm.5303')}</h2><p>{t('roomm.5304')}</p><p>{t('roomm.5305')}</p></article>
    <article><h2>{t('roomm.5306')}</h2><p>{t('roomm.5307')}</p><p>{t('roomm.5308')}</p></article>
  </div><div className="help-reference"><BookOpen size={18} /><span>Orange Custom 以本项目的规则为准，设计参考《100% Orange Juice》普通对战。</span><a href="https://fruitbatfactory.com/100orange/userguide2.html" target="_blank" rel="noreferrer">官方手册 ↗</a><a href="https://steamcommunity.com/app/282800/discussions/0/690871474424173350/" target="_blank" rel="noreferrer">开发者更新记录 ↗</a></div></div>;
}
