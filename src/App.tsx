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
      <button className="brand" onClick={() => setPage('home')} aria-label="Orange Custom 首页">Orange Custom</button>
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
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label="关闭消息"><X size={16} /></button></div>}
  </div>;
}

function Help() {
  return <div className="page-inner help-page"><h1>规则与指南</h1><p className="lead">所有创作与游戏数据都保存在本机。对局联网发生在你与房主之间；使用「AI 编写」时，游戏只导出文档并检查你上传的回复，不会主动联系第三方服务。</p><div className="help-grid">
    <article><h2>创建与加入房间</h2><p>在“开始游戏”中填写昵称并创建房间。加入房间的席位默认一张卡片都不带：选满 10 张普通卡片、准备后由房主开始（少于四人会自动补充 CPU，最多八席）。</p><p>房主可在房间生成“网页邀请”链接，朋友用手机或电脑浏览器打开即可加入，也可以用同版游戏包填写房主地址和房间码。异地联机需要房主自行配置 TCP 24567 转发或支持 WebSocket 的内网穿透。</p><p>对局右侧栏的「局内聊天」供房间内的人（包括观众）打字交流，消息不影响对局推进，也不进入对局日志。</p></article>
    <article><h2>移动与胜利条件</h2><p>掷骰移动，在分岔选择方向：可以点操作坞里的按钮，也可以直接点棋盘上闪动的候选格子（虫洞节点同理，选中即传送）。路过自己的家园时可以提前停下；落在其他人的家园也能检查 Norma。</p><p>地图上的陷阱只显示其存在，触发前任何人都无法确认它是哪张卡，包括放置者本人；放置只广播「有玩家放置了陷阱」，被踩中时才公开卡名。</p><p>依次满足星星目标 10 / 30 / 70 / 120 / 200，或从第二阶段选择胜利数目标 2 / 5 / 9 / 14，并在家园完成检查。完成最终 Norma 即获胜。</p></article>
    <article><h2>战斗与恢复</h2><p>双方秘密选择战斗卡后同时公开。攻击掷骰加攻击属性；防御减少伤害但至少承受 1 点，闪避必须严格大于攻击值才成功。</p><p>战斗最多一攻一反击。倒地后，下次回合掷恢复骰，失败会降低恢复目标。成功恢复后进入手牌整理。</p><p>每个回合结束同样会整理手牌：超过角色手牌上限（默认 3 张）时逐张弃牌到上限。手牌上限属于角色属性，卡片效果可以提升或降低它。</p></article>
    <article><h2>制作与分享</h2><p>进入工坊，复制示例或新建作品。角色与地图也可以使用“效果节点”。事件节点是入口，操作节点连接其下，数值节点填入凹槽。</p><p>把上下文节点接到事件下，即可在菜单中读取该事件的参数。要在自己的回合获得星星，可将事件的回合范围设为“自己”。</p></article>
    <article><h2>同步作品</h2><p>保存作品后在房间提交本地内容。房主确认提案后，所有人的客户端会自动补齐缺少的内容。接收的作品也可以保存到自己的工坊继续修改。</p><p>开局会固定作品版本。报错或超过 10,000 步的卡片会在本局全部移除，失败效果与费用回滚，作者的作品文件保留。</p></article>
    <article><h2>断线与存档</h2><p>连接中断后，CPU 会接管你的席位。重新连接相同地址时，浏览器中的席位凭证会帮助你回到原位置；请保留浏览器站点数据。</p><p>房主服务每次操作后自动存档。房主重启程序并重新连接后可继续。数据位于游戏包的 data 文件夹，可整体备份。</p></article>
  </div><div className="help-reference"><BookOpen size={18} /><span>Orange Custom 以本项目的规则为准，设计参考《100% Orange Juice》普通对战。</span><a href="https://fruitbatfactory.com/100orange/userguide2.html" target="_blank" rel="noreferrer">官方手册 ↗</a><a href="https://steamcommunity.com/app/282800/discussions/0/690871474424173350/" target="_blank" rel="noreferrer">开发者更新记录 ↗</a></div></div>;
}
