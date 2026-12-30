import type { FieldEvent, GameState } from '../shared/types';
import { t } from '../shared/text';
import { FIELD_LABELS } from '../shared/labels';
import { integer, shuffle } from '../shared/random';
import { changeStars, bounded, context, damageHp, drawCards, healHp, moveUnit, log, uid, type HookEvent } from './helpers';
// FB-091（真人 2026-11-23 10:51）：房间「游戏节奏＝高速」时，战斗与卡片／角色效果**以外**的星星与抽卡翻倍。
//   那条「章节开始收入」与慈善的抽牌都属于「其它方式」，所以两处都过一遍 tempo 那两条函数（正常节奏原样交回）。
import { tempoDrawCount, tempoStarGain } from '../shared/matchSettings';
import { resolveRegion, regionContains } from '../shared/regions';

// Covers the center and two neighboring panels on each side of seed-orbit.
export const BOMB_BLAST_RADIUS = 100;

export const FIELD_PERIOD: Record<FieldEvent, number> = { airRaid: 5, amplify: 6, backtrack: 8, battlefield: 6, bomber: 2, charity: 5, confusion: 7, freeze: 5, goo: 5, homeRoulette: 9, mineLayer: 3, miracle: 5, mystery: 5, randomWarp: 5, regeneration: 5, sprint: 6, treasure: 1, spores: 3 };
const ORDER: FieldEvent[] = ['airRaid','regeneration','amplify','backtrack','battlefield','bomber','charity','confusion','freeze','goo','homeRoulette','mineLayer','miracle','randomWarp','sprint','treasure','spores'];
export function chapterEvents(s: GameState): HookEvent[] {
  const map = s.catalog.maps[s.mapId]; const hooks: HookEvent[] = []; s.chapterOverrides = {};
  if (s.bossScheduled && !s.bossDefeated) { s.bossActive = true; s.bossScheduled = false; log(s, t('engine.plain_35'), 'battle', { presentation: { type: 'boss', actor: 'npc-boss' } }); }
  const active = map.events.filter(e => s.chapter % FIELD_PERIOD[e] === 0 && e !== 'mystery');
  if (map.events.includes('battlefield') && s.chapter >= 6 && s.chapter % 6 <= 2 && !active.includes('battlefield')) active.push('battlefield');
  let mysteryPick: FieldEvent | undefined; // FB-053：神秘抽中的那一项已经自己弹过一窗，主循环就不再补第二窗
  if (map.events.includes('mystery') && s.chapter % 5 === 0) {
    const candidates = ORDER.filter(e => !active.includes(e) && (e !== 'mineLayer' || !!map.mineCardId) && (e !== 'spores' || !!map.sporeCardIds?.length));
    const selected = candidates[integer(s, 0, candidates.length - 1)]; if (selected) { active.push(selected); mysteryPick = selected; log(s, t('engineconv.1049', { p0: FIELD_LABELS[selected] }), 'info', { presentation: { type: 'fieldEvent', actor: '', event: selected, name: FIELD_LABELS[selected], text: t('engine.field_event.mystery_popup', { p0: FIELD_LABELS[selected] }) } }); }
  }
  s.activeFieldEvents = [...new Set(active)];
  // FB-004：场地事件造成的资源变动在弹窗里标注来源。
  const fieldOrigin = (id: FieldEvent) => t('engineconv.1050', { p0: FIELD_LABELS[id] });
  // FB-091：章节开始这份收入属于「战斗与卡片／角色效果以外」，高速那一档翻倍（正常节奏一字不变）。
  // DEV-290：章节开始这份收入也登记「玩家星星变化时」（hooks 与空袭／慈善那几条同队派发）。
  for (const p of s.players) changeStars(p, tempoStarGain(s.settings, p.level + Math.floor(s.chapter / 5)), s, t('engine.plain_36'), hooks);
  const homes = new Set(s.players.map(p => p.home));
  for (const event of ORDER.filter(e => active.includes(e))) {
    // FB-053（真人 2026-11-12 15:41 返工第一条）：弹窗排在该项效果结算之前——客户端按事件顺序播演出，
    // 所以「场地事件 · X」先弹，随后才轮到这一项带来的掉血 / 回血 / 抽牌那些窗。
    // 正文按返工第二条直接写事件名（不写「发动了」），来源行仍按 FB-004 那套标注（词条 engineconv.1050）。
    // 神秘抽中的那一项在上面已经弹过「神秘事件抽中「X」」，这里只补日志，不再补第二个窗。
    if (event !== 'battlefield' || s.chapter % 6 === 0) log(s, t('enginegraph.11146', { p0: FIELD_LABELS[event] }), 'info',
      event === mysteryPick ? undefined : {
        presentation: { type: 'fieldEvent', actor: '', event, name: FIELD_LABELS[event], text: FIELD_LABELS[event], source: fieldOrigin(event) },
      });
    if (event === 'airRaid') for (const p of s.players) damageHp(s, p.id, 1, p.id, hooks, false, fieldOrigin(event));
    if (event === 'regeneration') for (const p of s.players) healHp(s, p.id, 1, fieldOrigin(event));
    // FB-091：慈善的抽牌同样是「卡片／角色效果以外」的途径，高速那一档一次两张。
    if (event === 'charity') for (const p of s.players) drawCards(s, p.id, tempoDrawCount(s.settings, 1), 'draw', hooks, p.id, fieldOrigin(event));
    if (event === 'randomWarp') for (const p of s.players) if (!p.ko) moveUnit(s, p, map.panels[integer(s, 0, map.panels.length - 1)].id, 'warp');
    if (event === 'battlefield') for (const panel of map.panels) if (['bonus','drop'].includes(s.panelOverrides[panel.id] ?? panel.type)) s.chapterOverrides[panel.id] = 'encounter';
    if (event === 'amplify') for (const p of s.players) p.statuses.push({ id: uid(s), sourceId: map.id, sourcePlayer: p.id, stat: ['atk','def','evd'][integer(s,0,2)], amount: 1, remaining: 2, unit: 'chapter' });
    if (event === 'freeze' || event === 'goo') {
      const eligible = shuffle(s, map.panels.filter(p => !homes.has(p.id) && !['ice','slide'].includes(s.chapterOverrides[p.id] ?? s.panelOverrides[p.id] ?? p.type)));
      for (const p of eligible.slice(0,Math.floor(map.panels.length / 3))) s.chapterOverrides[p.id] = event === 'freeze' ? 'ice' : 'goo';
    }
    if (event === 'homeRoulette') { const places = shuffle(s, s.players.map(p=>p.home)); s.players.forEach((p,i)=>p.home=places[i]); }
    if (event === 'mineLayer' && map.mineCardId && !s.disabled.includes(map.mineCardId)) {
      const panels = map.panels.filter(p => !['ice','slide'].includes(s.chapterOverrides[p.id] ?? s.panelOverrides[p.id] ?? p.type));
      if (panels.length) s.traps.push({ card: { uid: uid(s), definitionId: map.mineCardId, generated: true }, panel: panels[integer(s,0,panels.length-1)].id, owner: s.players[0].id, hidden: true });
    }
    if (event === 'confusion') for (const p of s.players) { p.hand = shuffle(s, p.hand); p.hand.forEach(c => c.uid = uid(s,'confused-')); }
    if (event === 'bomber' && s.bombs.length < 256) s.bombs.push({ panel: map.panels[integer(s,0,map.panels.length-1)].id, chapter: s.chapter + integer(s,1,4) });
    if (event === 'treasure' && s.pickups.filter(p=>p.kind!=='spore').length < Math.max(1,Math.floor(map.panels.length/8))) {
      const free=map.panels.filter(p=>!s.pickups.some(c=>c.panel===p.id)); if(free.length)s.pickups.push({panel:free[integer(s,0,free.length-1)].id,kind:integer(s,0,1)?'stars':'hyper'});
    }
    if (event === 'spores' && map.sporeCardIds?.length) {
      const panels=shuffle(s,map.panels.filter(p=>!s.pickups.some(c=>c.panel===p.id)));
      for(const panel of panels.slice(0,Math.max(1,Math.floor(map.panels.length/8)))) s.pickups.push({panel:panel.id,kind:'spore',cardId:map.sporeCardIds[integer(s,0,map.sporeCardIds.length-1)]});
    }
  }
  const explosions = s.bombs.filter(b=>b.chapter<=s.chapter);
  const exploded=new Set<typeof s.bombs[number]>();
  const previousArea = s.areaDisplay;
  while(explosions.length) {
    const bomb=explosions.shift()!;if(exploded.has(bomb))continue;exploded.add(bomb);
    const origin=map.panels.find(p=>p.id===bomb.panel)!;
    const blast = resolveRegion({ shape: 'sector', references: 0, movable: false, rotatable: false },
      { x: origin.x, y: origin.y, angle: 0, size: BOMB_BLAST_RADIUS, aperture: 360 }, () => origin);
    const affected = new Set(map.panels.filter(panel => regionContains(blast, panel)).map(panel => panel.id));
    s.areaDisplay = blast;
    log(s,t('engineconv.1051', { p0: bomb.panel }), 'battle', { presentation: { type: 'area', actor: '', region: blast } });
    for(const p of s.players)if(affected.has(p.position))damageHp(s,p.id,2,p.id,hooks,false,t('engine.plain_37'));
    for(const other of s.bombs)if(!exploded.has(other)&&affected.has(other.panel))explosions.push(other);
  }
  s.bombs=s.bombs.filter(b=>!exploded.has(b));
  if (previousArea) s.areaDisplay = previousArea; else delete s.areaDisplay;
  return hooks;
}
