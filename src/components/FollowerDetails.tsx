import { useEffect, useRef } from 'react';
import { t } from '../shared/text';
import { displayValue } from '../shared/effectValues';
import { STAT_LABELS } from '../shared/labels';
import type { PlayerView } from '../shared/types';
import { activeDefsFor } from '../shared/active';
import { CharacterCard } from './CharacterCard';

/**
 * FB-138（真人 2026-12-14「引入随从功能」）：随从明细弹窗——棋盘上那颗随从徽标与
 * 侧栏随从行点开的都是它。外壳照 ContentDetails 那颗 `<dialog className="content-details">`
 * 同一档（同一套样式与关闭行为），里面是：主人、角色卡面、实例生命与四属性（实时结算）、
 * 状态，以及获得那一刻复制进实例的配置摘要（代替战斗 / 场合 / 共用 / 可交换 / 可复活）。
 * 随从被移除或查不到时什么都不渲染（调用方按同一个判据先过滤）。
 */
export function FollowerDetails({ game, followerId, close }: { game: PlayerView; followerId: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const owner = game.players.find(p => p.follower?.id === followerId);
  const follower = owner?.follower;
  if (!owner || !follower || follower.removed) return null;
  const character = game.catalog.characters[follower.characterId];
  const combat = follower.combat;
  const settings: string[] = [];
  const mode = follower.battleMode ?? 'none';
  if (mode !== 'none') settings.push(mode === 'optional' ? t('room.ui.follower_battle_optional') : t('room.ui.follower_battle_forced'));
  if (!follower.scopeDef && !follower.scopeAtk) settings.push(t('room.ui.follower_scope_all'));
  else if (!follower.scopeAtk) settings.push(t('room.ui.follower_scope_def'));
  else if (!follower.scopeDef) settings.push(t('room.ui.follower_scope_atk'));
  if (follower.share) settings.push(t('room.ui.follower_share_note'));
  if (follower.swap) settings.push(t('room.ui.follower_swap_note'));
  settings.push(follower.revive ? t('room.ui.follower_revive_note') : t('room.ui.follower_no_revive_note'));
  return <dialog className="content-details follower-details" ref={dialog} aria-labelledby="follower-details-heading" onClose={close} onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="follower-details-heading">{t('room.ui.follower_details', { name: character?.name ?? follower.characterId })}</h2><button className="button secondary" onClick={close}>{t('room.ui.jsx.6')}</button></header>
    <p>{t('room.ui.follower_owner', { name: owner.name })}</p>
    {character && <CharacterCard character={character} withDescription={false} actives={activeDefsFor(game.catalog, character)} />}
    <p><strong>{t('common.stat.hp')}</strong> {displayValue(follower.hp)} / {combat?.maxHp ?? character?.hp ?? 0}{follower.ko ? t('room.ui.follower_ko') : ''}</p>
    <p>{(['atk', 'def', 'evd', 'rec'] as const).map(key => <span key={key}>{t('room.ui.follower_stat', { stat: STAT_LABELS[key], value: displayValue(combat?.[key] ?? character?.[key] ?? 0) })}</span>)}</p>
    {follower.statuses.length > 0 && <section aria-label={t('room.ui.follower_statuses')}><h3>{t('room.ui.follower_statuses')}</h3><ul>{follower.statuses.map(status => <li key={status.id}>{t('room.ui.jsxp.24', { p0: String(status.stat), p1: status.amount >= 0 ? '+' : '', p2: String(status.amount), p3: String(status.remaining), p4: String(status.unit) })}</li>)}</ul></section>}
    <section aria-label={t('room.ui.follower_settings')}><h3>{t('room.ui.follower_settings')}</h3><p>{settings.join(t('room.ui.follower_note_separator'))}</p></section>
  </dialog>;
}