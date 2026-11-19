import { useEffect, useState } from 'react';
import { t, tp } from '../shared/text';
import { Download, Upload } from 'lucide-react';
import type { Catalog, ClientMessage, ContentPack, Definition, RoomView } from '../shared/types';
import { CONTENT_VERSION } from '../shared/types';
import { contentHash, encodePack, unavailableCardIds } from '../shared/content';
import { definitions } from '../shared/sample';
import { CARD_LABELS, contentWorkLabel } from '../shared/labels';
// 动态费用（真人 2026-11-19）：分享列表里的费用读数与明细同源（局外显示「不定」）。
import { cardCostText } from '../shared/cardCost';
import { definitionReferenceIds } from '../client/importPlan';
import { groupShareVersions, sharePickFlags } from '../shared/roomSharing';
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
  return { format: 'orange-forge', version: CONTENT_VERSION, name: t('room.ui.value_0.3'), definitions: works } satisfies ContentPack;
}

/**
 * FB-047 返工：把「目标里已经有这件」翻成面板要用的两个标记（`same` 与 `revision`，都不会被默认勾上）。
 * 房间那侧一字不差就是真的一字不差——勾上不会改变房间。工坊那侧还多一层：本机那份原本可编辑的话，
 * 哪怕内容一字不差，接纳也会把它标成只读（服务端一律走 `readOnlyWorks`），所以那种情况仍按「会覆盖」报，
 * 别让「内容相同」这颗徽标把变只读这件事盖过去。已是只读的本机那份被覆盖不会发生这种后果，
 * 口径沿用 FB-042 复验过的样子：不标覆盖、照常默认勾。
 */
function pickMarks(flags: { same: boolean; revision?: number }, existing: Definition | undefined, target: 'room' | 'workshop') {
  if (target === 'room') return { same: flags.same, revision: flags.same ? undefined : flags.revision };
  if (!existing) return { same: false, revision: undefined };
  if (flags.same) return existing.locked ? { same: true, revision: undefined } : { same: false, revision: existing.revision };
  return { same: false, revision: existing.locked ? undefined : flags.revision };
}

export function RoomProposalSection({ isHost, selfId, proposals, roomCatalog, library, running, send, notify }: ProposalProps) {
  const [picking, setPicking] = useState(false);
  const [forProposal, setForProposal] = useState<string>();
  const [target, setTarget] = useState<'room' | 'workshop'>('room');
  const [adopt, setAdopt] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // 房内每件作品的现算哈希：与提案项的哈希一比就知道「是不是同一份内容」，不算冲突也不警告。
  // FB-047 返工（真人 2026-11-11 23:55「重复卡片在选择加入房间时没有默认不勾选」）：
  // 本机工坊库也要一份同样的哈希——「加入我的工坊」那侧的「已有」基准是库，「加入本局房间」那侧是房间。
  const [roomHashes, setRoomHashes] = useState<Map<string, string>>(new Map());
  const [libraryHashes, setLibraryHashes] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    const works = definitions(roomCatalog);
    Promise.all(works.map(async definition => [definition.id, await contentHash(definition)] as const)).then(pairs => { if (active) setRoomHashes(new Map(pairs)); }).catch(() => { if (active) setRoomHashes(new Map()); });
    return () => { active = false; };
  }, [roomCatalog]);
  useEffect(() => {
    let active = true;
    Promise.all(library.definitions.map(async definition => [definition.id, await contentHash(definition)] as const)).then(pairs => { if (active) setLibraryHashes(new Map(pairs)); }).catch(() => { if (active) setLibraryHashes(new Map()); });
    return () => { active = false; };
  }, [library]);
  const libraryById = new Map(library.definitions.map(definition => [definition.id, definition]));
  const roomById = new Map(definitions(roomCatalog).map(definition => [definition.id, definition]));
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
        .map(version => ({ key: version.proposalId!, label: t('roomx.5287', { p0: version.authorName ?? t('roomx.5286') }), detail: `${contentWorkLabel(version.definition)} · r${version.definition.revision}`, definition: version.definition, hash: version.hash }))
        .concat(group.versions.filter(version => version.source === 'room').map(version => ({ key: 'room', label: t('room.ui.value_1.3'), detail: `${contentWorkLabel(version.definition)} · r${version.definition.revision}`, definition: version.definition, hash: version.hash }))),
    }));

  return <section className="panel room-share"><div className="section-heading"><h2>{isHost ? t('room.ui.value_2.3') : t('room.ui.value_3.3')}</h2></div>
    <p className="subtle">{isHost
      ? t('room.ui.value_4.3')
      : t('room.ui.value_5.3')}</p>
    {/* 房主没有「一键甩整库」的提交，但可以像别人一样挑几件提交（用于建房之后新作的作品）；
        自己的提案只给「加入本局房间」——那批本来就在这台电脑的库里，再抄进工坊会白白变成只读。 */}
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={running || !library.definitions.length} onClick={() => { setAdopt({}); setPicking(true); }}><Upload size={15} />{isHost ? t('room.ui.value_6.2') : t('room.ui.value_7.2')}</button>
      <span className="subtle">{running ? t('room.ui.s189') : t('roomx.5246', { p0: library.definitions.length })}</span>
    </div>
    <ul className="room-proposal-list" aria-label={t('room.ui_proposals_aria_label')}>
      {proposals.map(proposal => <li key={proposal.id} className="room-proposal">
        <div className="room-proposal-head">
          <div><strong>{proposal.authorName}</strong><small>{t('room.ui.jsxp.26', { p0: tp(proposal.count), p1: tp(new Date(proposal.submittedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })), p2: tp(proposal.authorId === selfId ? t('room.ui.s190') : '') })}</small></div>
          {isHost ? <div className="inline-actions">
            <button type="button" className="text-button" onClick={() => setOpen(previous => ({ ...previous, [proposal.id]: !previous[proposal.id] }))}>{open[proposal.id] ? t('room.ui.value_8.2') : t('room.ui.value_9.2')}</button>
            <button type="button" className="button secondary" onClick={() => openProposal(proposal, 'room')}>{t('room.ui.jsx.47')}</button>
            {proposal.authorId !== selfId && <button type="button" className="button secondary" onClick={() => openProposal(proposal, 'workshop')}>{t('room.ui.jsx.48')}</button>}
            <button type="button" className="text-button" onClick={() => send({ type: 'proposeRespond', proposalId: proposal.id, accept: false })}>{t('room.ui.jsx.49')}</button>
          </div> : <small className="subtle">{t('room.ui.jsxp.27', { p0: tp(proposal.count) })}</small>}
        </div>
        {open[proposal.id] && <ul className="room-proposal-items">{proposal.items.map(item => <li key={item.definition.id}>
          <span>{item.definition.name}</span>
          {/* 动态费用（真人 2026-11-19）：分享列表与明细一样没有对局状态，接了费用计算子图的卡写「不定」。 */}
          <small>{contentWorkLabel(item.definition)}{item.definition.kind === 'card' ? t('roomx.5247', { p0: CARD_LABELS[item.definition.cardType], p1: item.definition.level, p2: tp(cardCostText(item.definition)) }) : ''} · r{item.definition.revision}</small>
          {conflictGroups.get(item.definition.id)?.conflict && <em className="room-proposal-conflict" title={t('room.ui_conflict_hint')}>{t('room.ui.jsx.50')}</em>}
        </li>)}</ul>}
      </li>)}
      {!waiting && <li className="subtle room-proposal-empty">{isHost ? t('room.ui.value_10.2') : t('room.ui.value_11.2')}</li>}
    </ul>
    {picking && <ImportPicker
      candidates={library.definitions.map(definition => {
        // FB-047 返工：提交侧也按「房间内已有没有」判——房里已经有一字不差那份的默认不勾
        // （建房时整库已经进了房间，默认全勾等于让人再挑一遍重复项）。内容不同的那份仍然默认勾选，
        // 因为提交本身不改房间，房主接纳时才定用哪一版，所以这里只取 `same` 不取覆盖标记。
        const marks = pickMarks(sharePickFlags(roomById.get(definition.id), roomHashes.get(definition.id), libraryHashes.get(definition.id)), roomById.get(definition.id), 'room');
        return { definition, pack: t('room.ui.value_12'), readonly: !!definition.locked, same: marks.same } satisfies ImportCandidate;
      })}
      title={t('room.ui_pick_title')} closeLabel={t('room.ui_pick_close')} confirmLabel={t('room.ui_pick_confirm')}
      intro={t('roomx.5248', { p0: library.definitions.length })}
      note={t('room.ui_pick_note')}
      target="room"
      close={() => setPicking(false)}
      confirm={works => submitWorks(works)} />}
    {forProposal && (() => {
      const proposal = proposals.find(entry => entry.id === forProposal);
      if (!proposal) return null;
      return <ImportPicker
        candidates={proposal.items.map(item => {
          // FB-047 返工：判定基准跟着落点走——「加入本局房间」比房间内那份，「加入我的工坊」比本机库里那份。
          // 一字不差那份默认不勾（勾了不会改变任何东西），同 ID 内容不同那份也默认不勾并写明会覆盖谁。
          const base = target === 'room' ? roomById.get(item.definition.id) : libraryById.get(item.definition.id);
          const baseHash = target === 'room' ? roomHashes.get(item.definition.id) : libraryHashes.get(item.definition.id);
          const marks = pickMarks(sharePickFlags(base, baseHash, item.hash), base, target);
          return {
            definition: item.definition,
            pack: t('roomx.5249', { p0: proposal.authorName }),
            readonly: false,
            same: marks.same,
            revision: marks.revision,
          } satisfies ImportCandidate;
        })}
        title={target === 'room' ? t('room.ui.value_13.2') : t('room.ui.value_14.2')}
        closeLabel={t('room.ui_adopt_close')} confirmLabel={target === 'room' ? t('room.ui.s191') : t('room.ui_adopt_room_confirm')}
        intro={target === 'workshop'
          ? t('roomx.5250', { p0: proposal.items.length })
          : t('roomx.5251', { p0: proposal.items.length })}
        note={target === 'workshop'
          ? t('room.ui.value_15.2')
          : t('room.ui.value_16.2')}
        conflicts={conflictsFor(proposal)} adopt={adopt} onAdopt={setAdopt} target={target}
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
  // FB-047 返工：这块的「已有」基准是房主本机库，所以库里那份也要现算哈希，才能分出「一字不差」与「内容不同」。
  const [roomHashes, setRoomHashes] = useState<Map<string, string>>(new Map());
  const [libraryHashes, setLibraryHashes] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    Promise.all(definitions(roomCatalog).map(async definition => [definition.id, await contentHash(definition)] as const)).then(pairs => { if (active) setRoomHashes(new Map(pairs)); }).catch(() => { if (active) setRoomHashes(new Map()); });
    return () => { active = false; };
  }, [roomCatalog]);
  useEffect(() => {
    let active = true;
    Promise.all(library.definitions.map(async definition => [definition.id, await contentHash(definition)] as const)).then(pairs => { if (active) setLibraryHashes(new Map(pairs)); }).catch(() => { if (active) setLibraryHashes(new Map()); });
    return () => { active = false; };
  }, [library]);
  async function downloadRoomWorks() {
    try {
      const usable = roomWorks.filter(definition => !broken.has(definition.id));
      const bytes = encodePack({ format: 'orange-forge', version: CONTENT_VERSION, name: t('room.ui.text_0.4'), definitions: usable });
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = t('room.ui.s192'); anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(t('roomx.5252', { p0: usable.length }));
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }
  return <section className="panel room-share"><div className="section-heading"><h2>{t('room.ui.text_0.4')}</h2></div>
    <p className="subtle">{t('room.ui.text_1.3')}</p>
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={running} onClick={() => setPicking(true)}><Upload size={15} />{t('room.ui.jsx.51')}</button>
      <button type="button" className="button secondary" onClick={() => void downloadRoomWorks()}><Download size={15} />{t('room.ui.jsx.52')}</button>
      <span className="subtle">{t('room.ui.jsxp.28', { p0: tp(roomWorks.length), p1: tp(broken.size ? t('roomx.5253', { p0: broken.size }) : '') })}</span>
    </div>
    {picking && <ImportPicker
      candidates={roomWorks.filter(definition => !broken.has(definition.id)).map(definition => {
        const current = libraryById.get(definition.id);
        // 与本机同 ID 且内容不同才叫「会覆盖」；本机那份原本可编辑的被覆盖后会变成只读，所以默认不勾。
        // FB-047 返工：一字不差那份在本机那份已经是只读的情况下才算真重复（默认不勾 + 「与工坊里已有内容一字不差」）；
        // 本机那份还可编辑时仍按「会覆盖」报，因为接纳会把它的可编辑性吃掉。
        const marks = pickMarks(sharePickFlags(current, libraryHashes.get(definition.id), roomHashes.get(definition.id)), current, 'workshop');
        return { definition, pack: t('room.ui.text_0.4'), readonly: !!current?.locked, same: marks.same, revision: marks.revision } satisfies ImportCandidate;
      })}
      title={t('room.ui_adopt_title')} closeLabel={t('room.ui_adopt_room_close')} confirmLabel={t('room.ui_adopt_room_confirm')}
      intro={t('roomx.5254', { p0: roomWorks.length - broken.size })}
      note={t('room.ui_adopt_note')}
      target="workshop"
      close={() => setPicking(false)}
      confirm={works => { send({ type: 'roomToWorkshop', ids: works.map(definition => definition.id) }); setPicking(false); }} />}
  </section>;
}
