import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronRight, CircleHelp, Compass, Gamepad2, Hammer, Home, Layers3, Leaf, Map, Plus, Radio, Sparkles, Users, X } from 'lucide-react';
import type { ContentPack, Definition } from './shared/types';
import { APP_VERSION } from './shared/types';
import { definitions, samplePack, toCatalog } from './shared/sample';
import { validatePack } from './shared/content';
import { Board } from './components/Board';
import { CardArt } from './components/CardArt';
import { CARD_LABELS } from './shared/labels';
import { useRoom, type LocalConfig } from './client/useRoom';
import { Play } from './components/Play';
import { Workshop } from './workshop/Workshop';

type Page = 'home' | 'play' | 'workshop' | 'help';
export function App() {
  const [page, setPage] = useState<Page>('home'); const [library, setLibrary] = useState<ContentPack>(samplePack());
  const [config, setConfig] = useState<LocalConfig>(); const [toast, setToast] = useState(''); const [editing, setEditing] = useState<Definition>();
  const [inspection, setInspection] = useState<string>();
  const notify = useCallback((message: string) => setToast(message), []);
  const room = useRoom(config, notify);
  useEffect(() => { let active = true; Promise.all([fetch('/api/config').then(r => r.json()), fetch('/api/library').then(r => r.json())]).then(([cfg, pack]) => { if (active) { setConfig(cfg); setLibrary(validatePack(pack)); } }).catch(() => notify('无法连接本地数据服务，请通过启动脚本打开游戏')); return () => { active = false; }; }, [notify]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6500); return () => clearTimeout(timer); }, [toast]);
  async function savePack(pack: ContentPack) {
    const valid = validatePack(pack);
    const response = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forge-Key': config?.hostKey ?? '' }, body: JSON.stringify(valid) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error ?? '保存失败');
    const stored = await fetch('/api/library').then(r => r.json()); setLibrary(validatePack(stored));
  }
  const catalog = toCatalog(library);
  function openWorkshop(item?: Definition) { setEditing(item); setInspection(undefined); setPage('workshop'); }
  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('home')} aria-label="橙匠首页"><span className="brand-mark"><span /><Leaf size={15} /></span><span>橙匠<small>ORANGE FORGE</small></span></button>
      <div className="nav-label">创作与冒险</div>
      <nav>{([
        ['home', Home, '概览'], ['play', Gamepad2, '开始游戏'], ['workshop', Hammer, '内容工坊'], ['help', BookOpen, '规则与指南'],
      ] as const).map(([id, Icon, label]) => <button key={id} aria-label={label} title={label} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => { setPage(id); if (id === 'workshop') setEditing(undefined); }}><Icon size={19} /><span>{label}</span>{id === 'play' && room.room && <span className="live-dot" />}</button>)}</nav>
      <div className="sidebar-note"><span className="note-doodle">✳</span><strong>灵感没有标准答案</strong><p>一张卡、一位角色、一座小岛。<br />下一段故事，由你创造。</p><button onClick={() => openWorkshop()}>去工坊看看 <ArrowUpRight size={14} /></button></div>
      <div className="sidebar-footer"><span className="local-dot" />本地优先 · 自由创作<button aria-label="打开使用帮助" onClick={() => setPage('help')}><CircleHelp size={16} /></button><small>ORANGE FORGE / v{APP_VERSION}</small></div>
    </aside>
    <main className={`main-content page-${page}`}>
      <header className="topbar"><span>你的灵感游乐场 <span className="breadcrumb">/ {({ home: '概览', play: '开始游戏', workshop: '内容工坊', help: '规则与指南' })[page]}</span></span><div className="topbar-right"><span className="status-pill"><span className={room.connected ? 'live-dot' : 'local-dot'} />{room.connected ? room.status : '离线也能创作'}</span><div className="avatar" title="本地创作者">匠</div></div></header>
      {page === 'home' && <div className="page-inner home-page">
        <div className="page-heading"><div><div className="eyebrow">A LITTLE IDEA. A WHOLE NEW GAME.</div><h1>欢迎来到，你的桌游工坊<span className="heading-flower">✳</span></h1><p>从一个小小的灵感开始，让大家玩到你的想象。</p></div><span className="date-tag"><Compass size={15} />下一局，尚未定义</span></div>
        <section className="hero-panel">
          <div className="hero-copy"><span className="hero-badge"><span />为创造者准备的桌游</span><h2>把灵感，<br />变成<span>下一局。</span></h2><p>自己设计卡片、创造角色、搭建地图。<br />邀请朋友，在你们共同创造的世界里冒险。</p><div className="hero-actions"><button className="button primary" onClick={() => setPage('play')}><Gamepad2 size={18} />开始一局 <ChevronRight size={16} /></button><button className="button hero-secondary" onClick={() => openWorkshop()}><Hammer size={17} />打开工坊</button></div><div className="hero-footnote"><Users size={15} />最多 8 位旅人 <span>·</span> 自制内容自动同步 <span>·</span> 房主直连</div></div>
          <div className="hero-visual"><span className="hero-sun">✳</span><span className="hero-scribble">a world made by you ↘</span><div className="hero-board"><Board map={catalog.maps['seed-orbit'] ?? Object.values(catalog.maps)[0]} small /></div><div className="floating-card card-left"><CardArt item={catalog.cards['seed-pocket']} /><span>口袋星光</span><small>你的第一点灵感</small></div><div className="floating-label"><span>✦</span>每一步，都有新可能</div></div>
        </section>
        <section className="start-section"><div className="section-heading"><h2>你的世界，从这里开始 <span>MAKE IT YOURS</span></h2><button className="text-button" onClick={() => openWorkshop()}>进入内容工坊 <ArrowUpRight size={16} /></button></div><div className="creation-grid">
          <button className="creation-tile" onClick={() => openWorkshop({ ...catalog.cards['seed-rest'], id: '', name: '我的新卡片' })}><div className="tile-icon peach"><Layers3 size={25} /></div><span className="tile-count">{Object.keys(catalog.cards).length} 张卡片</span><h3>设计一张卡片 <ArrowUpRight size={18} /></h3><p>拖一拖积木，让奇思妙想生效。</p><span className="tile-line" /></button>
          <button className="creation-tile" onClick={() => openWorkshop({ ...catalog.characters['seed-wanderer'], id: '', name: '我的新角色' })}><div className="tile-icon sage"><Users size={25} /></div><span className="tile-count">{Object.keys(catalog.characters).length} 个角色</span><h3>创造一个角色 <ArrowUpRight size={18} /></h3><p>赋予性格、能力，还有专属的光芒。</p><span className="tile-line" /></button>
          <button className="creation-tile" onClick={() => openWorkshop({ ...catalog.maps['seed-orbit'], id: '', name: '我的新地图' })}><div className="tile-icon lavender"><Map size={25} /></div><span className="tile-count">{Object.keys(catalog.maps).length} 张地图</span><h3>搭建一座小岛 <ArrowUpRight size={18} /></h3><p>连接格子，把路途变成故事。</p><span className="tile-line" /></button>
        </div></section>
        <section className="sample-section"><div className="section-heading"><h2>一点起步灵感 <span>START SMALL, DREAM BIG</span></h2><button className="text-button" onClick={() => openWorkshop()}>查看全部作品 <ArrowUpRight size={16} /></button></div><div className="sample-grid">{Object.values(catalog.cards).slice(0, 4).map(item => <button className="sample-card" key={item.id} onClick={() => openWorkshop(item)}><CardArt item={item} /><div><span className="small-label">{CARD_LABELS[item.cardType]}卡片 <span>LV.{item.level}</span></span><h3>{item.name}</h3><p>{item.description}</p><div className="sample-card-bottom"><span><Leaf size={12} />{item.author}</span><ArrowUpRight size={16} /></div></div></button>)}</div></section>
        <div className="home-bottom"><Sparkles size={17} /><span>不需要编程经验。所有示例都可以复制、拆开，再变成你的作品。</span><button onClick={() => setPage('help')}>看看创作指南 <ChevronRight size={14} /></button></div>
      </div>}
      {page === 'play' && <Play network={room} config={config} library={library} savePack={savePack} notify={notify} onInspectFault={(id,blockId)=>{const source=definitions(room.room?.catalog??catalog).find(d=>d.id===id);if(source){setEditing(source);setInspection(blockId);setPage('workshop');}}} />}
      {page === 'workshop' && <Workshop library={library} initial={editing} faultBlockId={inspection} savePack={savePack} notify={notify} />}
      {page === 'help' && <Help />}
    </main>
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label="关闭消息"><X size={16} /></button></div>}
  </div>;
}

function Help() {
  return <div className="page-inner help-page"><div className="eyebrow">PLAY. CREATE. SHARE.</div><h1>把第一局，变成你的第一步。</h1><p className="lead">所有创作与游戏数据都保存在本机。联网只发生在你与房主之间。</p><div className="help-grid">
    <article><span className="help-number">01</span><h2>开始冒险</h2><p>在“开始游戏”中填写昵称并创建房间。选择角色与 10 张普通卡片，准备后由房主开始。少于四人会自动补充 CPU，最多八席。</p><p>其他玩家使用相同游戏包，启动自己的客户端，输入房主地址和房间码。房主需要转发 TCP 24567，或为该端口配置支持 WebSocket 的内网穿透。</p></article>
    <article><span className="help-number">02</span><h2>赢得这场旅程</h2><p>掷骰移动，在分岔选择方向。路过自己的家园时可以提前停下；落在其他人的家园也能检查 Norma。</p><p>依次满足星星目标 10 / 30 / 70 / 120 / 200，或从第二阶段选择胜利数目标 2 / 5 / 9 / 14，并在家园完成检查。完成最终 Norma 即获胜。</p></article>
    <article><span className="help-number">03</span><h2>战斗与恢复</h2><p>双方秘密选择战斗卡后同时公开。攻击掷骰加攻击属性；防御减少伤害但至少承受 1 点，闪避必须严格大于攻击值才成功。</p><p>战斗最多一攻一反击。倒地后，下次回合掷恢复骰，失败会降低恢复目标。成功恢复后进入手牌整理。</p></article>
    <article><span className="help-number">04</span><h2>制作与分享</h2><p>进入工坊，复制示例或新建作品。角色与地图也可以使用“效果积木”。事件积木是入口，操作积木连接其下，数值积木填入凹槽。</p><p>“效果拥有者”和“触发事件的单位”可能不同，例如只想在自己的回合获得星星，应先判断两者相等。用测试台检查变量与执行顺序。</p></article>
    <article><span className="help-number">05</span><h2>让朋友玩到你的想象</h2><p>保存作品后在房间提交本地内容。房主确认提案后，所有人的客户端会自动补齐缺少的内容。接收的作品也可以保存到自己的工坊继续修改。</p><p>开局会固定作品版本。报错或超过 10,000 步的卡片会在本局全部移除，失败效果与费用回滚，作者的作品文件保留。</p></article>
    <article><span className="help-number">06</span><h2>断线也能回来</h2><p>连接中断后，CPU 会接管你的席位。重新连接相同地址时，浏览器中的席位凭证会帮助你回到原位置；请保留浏览器站点数据。</p><p>房主服务每次操作后自动存档。房主重启程序并重新连接后可继续。数据位于游戏包的 data 文件夹，可整体备份。</p></article>
  </div><div className="help-reference"><BookOpen size={18} /><span>橙匠以本项目的规则为准，设计参考《100% Orange Juice》普通对战。</span><a href="https://fruitbatfactory.com/100orange/userguide2.html" target="_blank" rel="noreferrer">官方手册 ↗</a><a href="https://steamcommunity.com/app/282800/discussions/0/690871474424173350/" target="_blank" rel="noreferrer">开发者更新记录 ↗</a></div></div>;
}
