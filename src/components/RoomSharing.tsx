import { useEffect, useState } from 'react';
import { t } from '../shared/text';
import { Download, Upload } from 'lucide-react';
import type { Catalog, ClientMessage, ContentPack, Definition, RoomView } from '../shared/types';
import { CONTENT_VERSION } from '../shared/types';
import { contentHash, encodePack, unavailableCardIds } from '../shared/content';
import { definitions } from '../shared/sample';
import { CARD_LABELS, contentWorkLabel } from '../shared/labels';
import { definitionReferenceIds } from '../client/importPlan';
import { groupShareVersions } from '../shared/roomSharing';
import { ImportPicker, type ImportCandidate, type ImportConflict } from '../workshop/ImportPicker';

// FB-047：等待室里的按作品分享。三条通道相互独立，全部只在未开局时开放：
// ① 参与者挑自己工坊里的任意数量作品 → 提交给房间（RoomProposalSection 里的「提交作品」）。
// ② 房主在提案里挑任意数量，两个按钮两种结果：加入本局房间 / 加入我的工坊（一律只读）。
// ③ 房主从房间整体作品里挑任意数量加入自己工坊（RoomWorksSection，与提案完全无关）。
// 版本冲突（同一件作品被多方提交了不同内容）在这里给出明显的选择提示：
// 要么只保留一个生效版本，要么「保留双方」——没被采用的那版另存副本加入房间，引用自动重映射。

type Proposal = RoomView['proposals'][number];

interface ProposalProps {
  isHost: boolean;
  /** 当前连接的席位 ID：用来认出「房主自己提交的那份提案」（那种只给加入房间，不再抄进自己工坊）。 */
  selfId: string;
  proposals: Proposal[];
  roomCatalog: Catalog;
  library: ContentPack;
  running: boolean;
  send: (message: ClientMessage) => void;
  notify: (message: string) => void;
}

/** 提交时刻打包一份提案（沿用 pickPack 的按 ID 覆盖语义）。 */
function proposalPack(works: Definition[]) {
  return { format: 'orange-forge', version: CONTENT_VERSION, name: '提交给房间的作品', definitions: works } satisfies ContentPack;
}

export function RoomProposalSection({ isHost, selfId, proposals, roomCatalog, library, running, send, notify }: ProposalProps) {
  const [picking, setPicking] = useState(false);
  const [forProposal, setForProposal] = useState<string>();
  const [target, setTarget] = useState<'room' | 'workshop'>('room');
  const [adopt, setAdopt] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // 房内每件作品的现算哈希：与提案项的哈希一比就知道「是不是同一份内容」，不算冲突也不警告。
  const [roomHashes, setRoomHashes] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    const works = definitions(roomCatalog);
    Promise.all(works.map(async definition => [definition.id, await contentHash(definition)] as const)).then(pairs => { if (active) setRoomHashes(new Map(pairs)); }).catch(() => { if (active) setRoomHashes(new Map()); });
    return () => { active = false; };
  }, [roomCatalog]);
  const libraryById = new Map(library.definitions.map(definition => [definition.id, definition]));
  const waiting = proposals.length;

  function submitWorks(works: Definition[]) {
    send({ type: 'propose', pack: proposalPack(works), ids: works.map(definition => definition.id) });
    setPicking(false);
  }

  function openProposal(proposal: Proposal, next: 'room' | 'workshop') {
    setForProposal(proposal.id); setTarget(next); setAdopt({});
  }
  function respond(proposal: Proposal, works: Definition[]) {
    const ids = new Set(works.map(definition => definition.id));
    const adoptPlain: Record<string, string> = {};
    const keepBothCopies: string[] = [];
    const adoptRoomAsCopies: string[] = [];
    for (const [key, value] of Object.entries(adopt)) {
      if (key.startsWith('keep:')) {
        if (value !== '1') continue;
        const id = key.slice('keep:'.length);
        if (!ids.has(id)) continue;
        // 选了「用房里那版」又把「保留双方」勾上 → 要复制的是房里那一版；否则复制的是这份提案那版。
        if (adopt[id] === 'room') adoptRoomAsCopies.push(id); else keepBothCopies.push(id);
      } else adoptPlain[key] = value;
    }
    send({ type: 'proposeRespond', proposalId: proposal.id, accept: true, target, items: [...ids], adopt: adoptPlain, keepBothCopies, adoptRoomAsCopies });
    setForProposal(undefined);
  }

  const conflictGroups = groupShareVersions(roomCatalog, roomHashes,
    proposals.flatMap(proposal => proposal.items.map(item => ({ proposalId: proposal.id, authorName: proposal.authorName, definition: item.definition, hash: item.hash }))));
  const conflictsFor = (proposal: Proposal): ImportConflict[] => [...conflictGroups.values()]
    .filter(group => group.conflict && group.versions.some(version => version.proposalId === proposal.id))
    .map(group => ({
      id: group.id,
      roomHash: group.versions.find(version => version.source === 'room')?.hash,
      roomDefinition: group.versions.find(version => version.source === 'room')?.definition,
      options: group.versions.filter(version => version.source === 'proposal' && version.proposalId === proposal.id)
        .map(version => ({ key: version.proposalId!, label: `${version.authorName ?? '参与者'}提交的这版`, detail: `${contentWorkLabel(version.definition)} · r${version.definition.revision}`, definition: version.definition, hash: version.hash }))
        .concat(group.versions.filter(version => version.source === 'room').map(version => ({ key: 'room', label: '房里现有那版', detail: `${contentWorkLabel(version.definition)} · r${version.definition.revision}`, definition: version.definition, hash: version.hash }))),
    }));

  return <section className="panel room-share"><div className="section-heading"><h2>{isHost ? '内容提案' : '提交作品给房间'}</h2></div>
    <p className="subtle">{isHost
      ? '谁提交的提案在这里逐件挑选：勾好后可以「加入本局房间」（只改本局内容）或「加入我的工坊」（写进这台电脑的作品库，一律只读，不能编辑 / 复制 / 导出）。你自己建房之后新作的东西也照样提交一份，再挑进本局。开局之后不能再分享，要改等本局结束。'
      : '挑几件你的作品提交给房间，房主确认后才能加入本局；房主也可以把它收进自己的工坊，那时它会变成只读。开局之后不能再分享。'}</p>
    {/* 房主没有「一键甩整库」的提交，但可以像别人一样挑几件提交（用于建房之后新作的作品）；
        自己的提案只给「加入本局房间」——那批本来就在这台电脑的库里，再抄进工坊会白白变成只读。 */}
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={running || !library.definitions.length} onClick={() => { setAdopt({}); setPicking(true); }}><Upload size={15} />{isHost ? '挑选作品提交…' : '选择作品提交…'}</button>
      <span className="subtle">{running ? '本局已经开始，内容已经固定。' : `本机作品库 ${library.definitions.length} 项可提交`}</span>
    </div>
    <ul className="room-proposal-list" aria-label={t('room.ui_proposals_aria_label')}>
      {proposals.map(proposal => <li key={proposal.id} className="room-proposal">
        <div className="room-proposal-head">
          <div><strong>{proposal.authorName}</strong><small>{proposal.count} 项内容 · {new Date(proposal.submittedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 提交{proposal.authorId === selfId ? ' · 你提交的' : ''}</small></div>
          {isHost ? <div className="inline-actions">
            <button type="button" className="text-button" onClick={() => setOpen(previous => ({ ...previous, [proposal.id]: !previous[proposal.id] }))}>{open[proposal.id] ? '收起清单' : '展开清单'}</button>
            <button type="button" className="button secondary" onClick={() => openProposal(proposal, 'room')}>挑选加入房间…</button>
            {proposal.authorId !== selfId && <button type="button" className="button secondary" onClick={() => openProposal(proposal, 'workshop')}>挑选加入工坊…</button>}
            <button type="button" className="text-button" onClick={() => send({ type: 'proposeRespond', proposalId: proposal.id, accept: false })}>退回</button>
          </div> : <small className="subtle">待房主确认（{proposal.count} 项）</small>}
        </div>
        {open[proposal.id] && <ul className="room-proposal-items">{proposal.items.map(item => <li key={item.definition.id}>
          <span>{item.definition.name}</span>
          <small>{contentWorkLabel(item.definition)}{item.definition.kind === 'card' ? ` · ${CARD_LABELS[item.definition.cardType]} · 等级 ${item.definition.level} · ${item.definition.cost} 星` : ''} · r{item.definition.revision}</small>
          {conflictGroups.get(item.definition.id)?.conflict && <em className="room-proposal-conflict" title={t('room.ui_conflict_hint')}>有版本冲突</em>}
        </li>)}</ul>}
      </li>)}
      {!waiting && <li className="subtle room-proposal-empty">{isHost ? '目前没有待处理的提案。' : '你还没有提交作品。'}</li>}
    </ul>
    {picking && <ImportPicker
      candidates={library.definitions.map(definition => ({ definition, pack: '我的工坊', readonly: !!definition.locked, revision: undefined }) satisfies ImportCandidate)}
      title={t('room.ui_pick_title')} closeLabel={t('room.ui_pick_close')} confirmLabel={t('room.ui_pick_confirm')}
      intro={`本机作品库共 ${library.definitions.length} 项。挑出要给房间的那几件；它们引用的作品若房间里还没有，会跟着一起提交，否则房主接纳后会变成损坏卡。`}
      note={t('room.ui_pick_note')}
      close={() => setPicking(false)}
      confirm={works => submitWorks(works)} />}
    {forProposal && (() => {
      const proposal = proposals.find(entry => entry.id === forProposal);
      if (!proposal) return null;
      return <ImportPicker
        candidates={proposal.items.map(item => {
          const current = libraryById.get(item.definition.id);
          const same = current && roomHashes.get(current.id) === item.hash;
          return { definition: item.definition, pack: `${proposal.authorName}的提案`, readonly: false, revision: current && !same ? current.revision : undefined } satisfies ImportCandidate;
        })}
        title={target === 'room' ? '把这份提案的作品加入本局房间' : '把这份提案的作品加入我的工坊'}
        closeLabel={t('room.ui_adopt_close')} confirmLabel={target === 'room' ? '加入本局房间' : '加入我的工坊'}
        intro={target === 'workshop'
          ? `这份提案共 ${proposal.items.length} 项。勾上要收进工坊的那几件：**加入工坊的作品一律只读**（不能编辑 / 复制 / 导出）。撞上别人版本的作品会在行里让你选保留哪一版（也可以保留双方）。`
          : `这份提案共 ${proposal.items.length} 项。勾上要收的那几件；撞上别人版本的作品会在行里让你选保留哪一版（也可以保留双方）。`}
        note={target === 'workshop'
          ? '加入工坊的作品一律标成只读：不能编辑、复制、导出，可以删除，也会被同 ID 的新版本覆盖。标着「会覆盖现有作品」的默认没勾——勾上会把你原本可编辑的那件也变成只读。'
          : '加入本局房间只改本局内容，不会动这台电脑的作品库；接纳后所有席位要重新准备。'}
        conflicts={conflictsFor(proposal)} adopt={adopt} onAdopt={setAdopt}
        close={() => setForProposal(undefined)}
        confirm={works => respond(proposal, works)} />;
    })()}
  </section>;
}

interface WorksProps {
  roomCatalog: Catalog;
  library: ContentPack;
  running: boolean;
  send: (message: ClientMessage) => void;
  notify: (message: string) => void;
}

/** FB-047 ③：房主从房间整体作品里挑一批进自己工坊（与提案相互独立）。 */
export function RoomWorksSection({ roomCatalog, library, running, send, notify }: WorksProps) {
  const [picking, setPicking] = useState(false);
  const roomWorks = definitions(roomCatalog);
  // 损坏卡（引用缺失）不进导出清单，也不标成可加入——房主要的是本局真能用的那批。
  const broken = new Set(unavailableCardIds(roomCatalog));
  const libraryById = new Map(library.definitions.map(definition => [definition.id, definition]));
  async function downloadRoomWorks() {
    const usable = roomWorks.filter(definition => !broken.has(definition.id));
    const bytes = await encodePack({ format: 'orange-forge', version: CONTENT_VERSION, name: '房间作品', definitions: usable });
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = '房间作品.ojpack'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`已导出 ${usable.length} 项房间作品到本机下载`);
  }
  return <section className="panel room-share"><div className="section-heading"><h2>房间作品</h2></div>
    <p className="subtle">这一批是本局正在用的作品（建房时从房主的作品库复制，之后由提案补充）。挑中的任意数量可以加入这台电脑的作品库；加入后一律只读。开局之后不能再改动。</p>
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={running} onClick={() => setPicking(true)}><Upload size={15} />选择作品加入工坊…</button>
      <button type="button" className="button secondary" onClick={() => void downloadRoomWorks()}><Download size={15} />下载房间作品</button>
      <span className="subtle">房间里共 {roomWorks.length} 项{broken.size ? `，其中 ${broken.size} 张卡片引用缺失、已标为损坏` : ''}</span>
    </div>
    {picking && <ImportPicker
      candidates={roomWorks.filter(definition => !broken.has(definition.id)).map(definition => {
        const current = libraryById.get(definition.id);
        // 与本机同 ID 且内容不同才叫「会覆盖」；本机那份原本可编辑的被覆盖后会变成只读，所以默认不勾。
        return { definition, pack: '房间作品', readonly: !!current?.locked, revision: current && !current.locked ? current.revision : undefined } satisfies ImportCandidate;
      })}
      title={t('room.ui_adopt_title')} closeLabel={t('room.ui_adopt_room_close')} confirmLabel={t('room.ui_adopt_room_confirm')}
      intro={`房间里可用作品共 ${roomWorks.length - broken.size} 项。挑出的这些会写进这台电脑的作品库，而且一律只读（不能编辑 / 复制 / 导出）。标着「会覆盖现有作品」的默认没勾，勾上会把你原本可编辑的那件也变成只读。`}
      note={t('room.ui_adopt_note')}
      close={() => setPicking(false)}
      confirm={works => { send({ type: 'roomToWorkshop', ids: works.map(definition => definition.id) }); setPicking(false); }} />}
  </section>;
}
