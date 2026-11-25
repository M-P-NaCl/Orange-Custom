import { describe, expect, it } from 'vitest';
import { asNumber } from '../src/shared/effectValues';
import { createGame, applyCommand, advance, getPlayerView, recoveryTarget } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { damageHp, context, expire, removeDisabled, stat } from '../src/engine/helpers';
import { chapterEvents, BOMB_BLAST_RADIUS } from '../src/engine/fields';
import { regionContains } from '../src/shared/regions';
import { blocksChoice, enqueuePresentation } from '../src/components/presentationQueue';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import { FIELD_LABELS } from '../src/shared/labels';
import type { Expr, FieldEvent, GameEvent, GameState, ReserveDefinition, Statement, Value } from '../src/shared/types';
import { definitions } from '../src/shared/sample';
import { validatePack, validateReferences } from '../src/shared/content';

// FIELD_LABELS 的表是按字面量 key 拼的（少一条就编译报错），按代码取用要过一层 Record。
const fieldNames: Record<FieldEvent, string> = FIELD_LABELS;

function game(){const c=toCatalog(samplePack());return createGame(c,'seed-orbit',Array.from({length:4},(_,i)=>({id:`u${i}`,name:`旅人${i}`,characterId:'seed-wanderer',deck:defaultDeck(c)})),99);}
function choose(s:GameState,value:string){return applyCommand(s,s.pending!.actor,{id:'test',choiceId:s.pending!.id,value});}
function withScript(s:GameState,body:Statement[]){s.catalog.cards['custom']={...s.catalog.cards['seed-pocket'],id:'custom',scripts:[{event:'onPlay',body}]};return{sourceId:'custom',hook:'onPlay' as const,context:context(s,'u0')};}
describe('modern mechanics and creative content',()=>{
  it('bomb radius covers exactly five orbit panels at every origin, including wraparound', () => {
    const s=game(),map=s.catalog.maps[s.mapId]; map.events=[]; s.chapter=3;
    expect(BOMB_BLAST_RADIUS).toBe(100);
    for(let i=0;i<48;i++) {
      const positions=[i,(i+2)%48,(i+46)%48,(i+3)%48];
      s.players.forEach((p,j)=>{p.position=`p${positions[j]}`;p.hp=5;p.ko=false;});
      s.bombs=[{panel:`p${i}`,chapter:3}]; chapterEvents(s);
      expect(s.players.map(p=>p.hp)).toEqual([3,3,3,5]);
      const event=s.events.filter(e=>e.presentation?.type==='area').at(-1)!;
      if(event.presentation?.type!=='area')throw new Error('Missing explosion region');
      const region=event.presentation.region;
      const hit=map.panels.filter(p=>regionContains(region,p)).map(p=>p.id).sort();
      expect(hit).toEqual([-2,-1,0,1,2].map(offset=>`p${(i+offset+48)%48}`).sort());
      expect(s.bombs).toEqual([]);
    }
  });
  it('bombs use circular center distances including the boundary and expose the blast before damage', () => {
    const s=game(),map=s.catalog.maps[s.mapId];map.events=[];s.chapter=3;s.capturePresentation=true;
    const points=[{x:500,y:500},{x:560,y:580},{x:500,y:601},{x:570,y:570}];
    s.players.forEach((p,i)=>{Object.assign(map.panels[i],points[i]);p.position=map.panels[i].id;p.hp=5;});
    s.bombs=[{panel:'p0',chapter:3}];const hooks=chapterEvents(s);
    expect(s.players.map(p=>p.hp)).toEqual([3,3,5,3]);
    expect(hooks.filter(h=>h.hook==='onDamage')).toHaveLength(3);
    const blast=s.events.findIndex(e=>e.presentation?.type==='area');
    const damage=s.events.filter(e=>e.presentation?.type==='resource'&&e.presentation.resource==='hp');
    expect(damage).toHaveLength(3);
    for(const event of damage){expect(s.events.indexOf(event)).toBeGreaterThan(blast);expect(event.snapshot?.areaDisplay).toMatchObject({shape:'sector',size:100,aperture:360,x:500,y:500});expect(event.presentation).toMatchObject({delta:-2,source:'场地事件「炸弹」'});}
    expect(s.areaDisplay).toBeUndefined();
  });
  it('bombs chain within the same circle and each bomb explodes once', () => {
    const s=game(),map=s.catalog.maps[s.mapId];map.events=[];s.chapter=3;
    [{x:500,y:500},{x:560,y:580},{x:620,y:660},{x:1000,y:1000}].forEach((p,i)=>Object.assign(map.panels[i],p));
    s.players.forEach((p,i)=>{p.position=i===0?'p2':'p3';p.hp=5;});
    s.bombs=[{panel:'p0',chapter:3},{panel:'p1',chapter:99},{panel:'p2',chapter:99},{panel:'p3',chapter:99}];
    chapterEvents(s);
    expect(s.bombs).toEqual([{panel:'p3',chapter:99}]);
    expect(s.events.filter(e=>e.presentation?.type==='area')).toHaveLength(3);
    expect(s.players.map(p=>p.hp)).toEqual([1,5,5,5]);
  });
  it('reports the played or triggered card to listeners on a different card', () => {
    const s = game();
    const eventContext = (key: Extract<Expr, { op: 'context' }>['key']): Expr => ({ op: 'context', key });
    const cardDetails = [eventContext('eventActor'), eventContext('eventCard'), eventContext('eventCardUid')];
    s.catalog.cards['watcher'] = {
      ...s.catalog.cards['seed-pocket'], id: 'watcher', cardType: 'gift',
      scripts: [
        { event: 'onCardPlayed', body: [
          { op: 'remember', name: '用卡', value: { op: 'list', items: [self, ...cardDetails] } },
          { op: 'remember', name: '用卡次数', value: { op: 'binary', operator: '+', left: { op: 'memory', name: '用卡次数' }, right: literal(1) } },
        ] },
        { event: 'onTrap', body: [
          { op: 'remember', name: '陷阱', value: { op: 'list', items: [self, ...cardDetails, eventContext('eventTrapOwner'), eventContext('panel')] } },
        ] },
      ],
    };
    s.players[2].hand = [{ uid: 'watching', definitionId: 'watcher' }];
    s.players[0].stars = 100;
    s.players[0].hand = [{ uid: 'played-card', definitionId: 'seed-pocket' }, { uid: 'placed-trap', definitionId: 'seed-trip' }];
    s.pending = undefined;
    s.tasks = [{ type: 'standby' }];
    const played = choose(advance(s), 'played-card');
    expect(played.memory['watcher:u2'].用卡).toEqual(['u2', 'u0', 'seed-pocket', 'played-card']);
    expect(played.memory['watcher:u2'].陷阱).toBeUndefined();

    played.players[0].cardsPlayed = 0;
    played.pending = undefined;
    played.tasks = [{ type: 'standby' }];
    const placed = choose(advance(played), 'placed-trap');
    expect(placed.memory['watcher:u2'].用卡).toEqual(['u2', 'u0', 'seed-trip', 'placed-trap']);
    expect(placed.memory['watcher:u2'].陷阱).toBeUndefined();

    const panel = placed.traps[0].panel;
    placed.players[1].position = panel;
    placed.turn = 1;
    placed.pending = undefined;
    placed.tasks = [{ type: 'land' }];
    const triggered = advance(placed);
    expect(triggered.memory['watcher:u2'].用卡次数).toBe(2);
    expect(triggered.memory['watcher:u2'].陷阱).toEqual(['u2', 'u1', 'seed-trip', 'placed-trap', 'u0', panel]);
  });
  it('consumes matching reserves oldest first and skips permanent time and absent effects', () => {
    const s = game();
    s.reserves = [
      { id: 'permanent', definitionId: 'reserve', owner: 'u1', layers: 1, remaining: 'permanent' },
      { id: 'early', definitionId: 'reserve', owner: 'u1', layers: 2, remaining: 2 },
      { id: 'later', definitionId: 'reserve', owner: 'u1', layers: 3, remaining: 5 },
      { id: 'other', definitionId: 'reserve', owner: 'u2', layers: 4, remaining: 6 },
    ];
    const consume = (mode: 'layers' | 'duration', amount: number): Statement => ({
      op: 'consumeReserve', target: literal('u1'), reserveId: 'reserve', mode, amount: literal(amount),
    });
    const act = withScript(s, [
      { ...consume('layers', 1), target: self, amount: { op: 'variable', name: '未赋值' } } as Statement,
      consume('duration', 3), consume('layers', 2),
    ]);
    const result = executeEffect(s, act);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.reserves).toEqual([
      { id: 'later', definitionId: 'reserve', owner: 'u1', layers: 2, remaining: 4 },
      { id: 'other', definitionId: 'reserve', owner: 'u2', layers: 4, remaining: 6 },
    ]);
  });
  it('publishes held gifts and counts without revealing the rest of another hand', () => {
    const s = game();
    s.catalog.cards.gift = { ...s.catalog.cards['seed-rest'], id: 'gift', cardType: 'gift' };
    s.players[1].hand = [
      { uid: 'gift-one', definitionId: 'gift' }, { uid: 'gift-two', definitionId: 'gift' },
      { uid: 'private', definitionId: 'seed-rest' },
    ];
    // FB-095 之后视图里那份名单按出手次序排（真人 11-23 15:2x 的追加口径：「按照局内出手次序为准」），
    // 这条测的是隐藏信息，按下标取行不再可靠，改成按席位 ID 找那一行。
    const otherRow = (view: ReturnType<typeof getPlayerView>) => view.players.find(p => p.id === 'u1')!;
    expect(otherRow(getPlayerView(s, 'u0'))).toMatchObject({ hand: [], handCount: 3, gifts: [{ definitionId: 'gift', count: 2 }] });
    s.activeFieldEvents = ['confusion'];
    expect(otherRow(getPlayerView(s, 'u0'))).toMatchObject({ hand: [], gifts: [{ definitionId: 'gift', count: 2 }] });
    const ownView = getPlayerView(s, 'u1').players.find(p => p.id === 'u1')!;
    expect(ownView.gifts).toEqual([{ definitionId: 'gift', count: 2 }]);
    expect(ownView.hand.map(card => card.definitionId)).toEqual(['__hidden', '__hidden', '__hidden']);
  });
  it('stores infinity as a distinct value and keeps permanent reserves until ended', () => {
    const s = game();
    const positive = { op: 'literal', value: { infinity: 1 } } as const;
    const negative = { op: 'literal', value: { infinity: -1 } } as const;
    const act = withScript(s, [
      { op: 'remember', name: '无穷', value: positive },
      { op: 'remember', name: '同值', value: { op: 'binary', operator: '==', left: positive, right: positive } },
      { op: 'remember', name: '有序', value: { op: 'binary', operator: '<', left: negative, right: literal(-999999) } },
      { op: 'remember', name: '反号', value: { op: 'binary', operator: '*', left: positive, right: literal(-2) } },
      { op: 'remember', name: '归零', value: { op: 'binary', operator: '*', left: negative, right: literal(0) } },
      { op: 'grantReserve', target: self, reserveId: 'permanent-test', duration: positive, layers: literal(1) },
    ]);
    s.catalog.reserves = {
      'permanent-test': { id: 'permanent-test', kind: 'reserve', author: '', revision: 1, name: '永久', description: '', unit: 'turn', stacking: 'stack', scripts: [] },
    };
    const applied = executeEffect(s, act);
    expect(applied.trace.error).toBeUndefined();
    const restored: GameState = JSON.parse(JSON.stringify(applied.state));
    expect(restored.memory['custom:u0']).toEqual({ 无穷: { infinity: 1 }, 同值: true, 有序: true, 反号: { infinity: -1 }, 归零: 0 });
    for (let count = 0; count < 3; count++) expire(restored, 'turn', 'u0');
    expect(restored.reserves?.[0]?.remaining).toBe('permanent');
    const finiteGrant = withScript(restored, [{ op: 'grantReserve', target: self, reserveId: 'permanent-test', duration: literal(2), layers: literal(2) }]);
    const refreshed = executeEffect(restored, finiteGrant).state;
    expect(refreshed.reserves?.[0]).toMatchObject({ remaining: 2, layers: 3 });
    expire(refreshed, 'turn', 'u0');
    expire(refreshed, 'turn', 'u0');
    expect(refreshed.reserves).toEqual([]);
    const end = withScript(restored, [{ op: 'endReserve', target: self, reserveId: 'permanent-test' }]);
    expect(executeEffect(restored, end).state.reserves).toEqual([]);
  });
  it('applies the custom rules for infinite addition, subtraction, division and remainder', () => {
    const s = game();
    const pos = { infinity: 1 } as const;
    const neg = { infinity: -1 } as const;
    const cases: [Extract<Expr, { op: 'binary' }>['operator'], Value, Value, Value][] = [
      ['+', pos, neg, neg], ['+', neg, pos, neg], ['-', pos, pos, neg], ['-', neg, neg, neg],
      ['-', 2, neg, pos], ['-', pos, 2, pos], ['*', neg, neg, pos], ['/', pos, -2, neg],
      ['/', neg, -2, pos], ['/', pos, pos, 0], ['/', neg, neg, 0], ['/', 7, neg, 0],
      ['%', pos, 2, 0], ['%', neg, -3, 0], ['%', -7, pos, -7], ['%', pos, neg, 0],
    ];
    const act = withScript(s, cases.map(([operator, left, right], index) => ({
      op: 'remember', name: String(index), value: { op: 'binary', operator, left: { op: 'literal', value: left }, right: { op: 'literal', value: right } },
    })));
    expect(Object.values(executeEffect(s, act).state.memory['custom:u0'])).toEqual(cases.map(row => row[3]));
  });
  it.each(['hp', 'stars'] as const)('rejects positive infinite %s and floors negative infinity to zero', stat => {
    const s = game();
    const positive = withScript(s, [
      { op: 'remember', name: '临时', value: literal(1) },
      { op: 'change', target: self, stat, amount: { op: 'literal', value: { infinity: 1 } } },
    ]);
    const rejected = executeEffect(s, positive);
    expect(rejected.trace.error).toContain('不能为∞');
    expect(rejected.state.players[0][stat]).toBe(s.players[0][stat]);
    expect(rejected.state.memory['custom:u0']).toBeUndefined();
    const negative = withScript(s, [{ op: 'change', target: self, stat, amount: { op: 'literal', value: { infinity: -1 } } }]);
    const applied = executeEffect(s, negative);
    expect(applied.trace.error).toBeUndefined();
    expect(applied.state.players[0][stat]).toBe(0);
    if (stat === 'hp') expect(applied.state.players[0].ko).toBe(true);
  });
  it('preserves infinite attributes and resolves equal infinite attack and defense or evade', () => {
    for (const response of ['def', 'evd'] as const) {
      const s = game();
      const character = s.catalog.characters['seed-wanderer'];
      Object.assign(character, { atk: { infinity: 1 }, def: { infinity: 1 }, evd: { infinity: 1 }, rec: { infinity: -1 } });
      expect(stat(s, 'u0', 'rec')).toEqual({ infinity: -1 });
      expect(recoveryTarget(stat(s, 'u0', 'rec'))).toBe(1);
      expect(recoveryTarget({ infinity: 1 })).toBe(6);
      validatePack({ ...samplePack(), definitions: definitions(s.catalog) });
      s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: true, strike: 1 };
      s.pending = undefined;
      s.tasks = [{ type: 'attack' }];
      const attacking = advance(s);
      expect(JSON.parse(JSON.stringify(attacking.battle)).attackRoll).toEqual({ infinity: 1 });
      const resolved = choose(attacking, response);
      expect(resolved.players[0].hp).toBe(response === 'def' ? 4 : 0);
    }
  });
  it('applies passive character, gift and placed banner modifiers without running an event', () => {
    const s = game();
    s.catalog.characters['seed-wanderer'].passive = { atk: 1 };
    const source = s.catalog.cards['seed-rest'];
    s.catalog.cards.gift = { ...source, id: 'gift', cardType: 'gift', passive: { atk: 2 } };
    s.catalog.cards.banner = { ...source, id: 'banner', cardType: 'banner', passive: { atk: 3 } };
    s.players[0].hand.push({ uid: 'gift', definitionId: 'gift' });
    s.banners.push({ owner: 'u0', panel: s.players[0].home, hidden: false, card: { uid: 'banner', definitionId: 'banner' } });
    expect(stat(s, 'u0', 'atk')).toBe(6);
    expect(stat(s, 'u1', 'atk')).toBe(1);
    s.banners = [];
    s.players[0].hand = [];
    expect(stat(s, 'u0', 'atk')).toBe(1);
  });
  it('recomputes conditional passive modifiers without mutating state or recursing on stat reads', () => {
    const s = game();
    const character = s.catalog.characters['seed-wanderer'];
    character.passiveEffect = {
      target: { kind: 'self' },
      body: [{
        op: 'if',
        condition: { op: 'binary', operator: '<=', left: { op: 'read', target: self, stat: 'hp' }, right: literal(2) },
        then: [{
          op: 'repeat', count: literal(2), body: [{
            op: 'passiveModifier', stat: 'atk',
            amount: { op: 'binary', operator: '+', left: { op: 'read', target: self, stat: 'atk' }, right: literal(1) },
          }],
        }],
        else: [],
      }],
    };
    s.players[0].hp = 3;
    expect(stat(s, 'u0', 'atk')).toBe(0);
    s.players[0].hp = 2;
    const snapshot = structuredClone(s);
    expect(stat(s, 'u0', 'atk')).toBe(2);
    expect(stat(s, 'u1', 'atk')).toBe(0);
    expect(s).toEqual(snapshot);
  });
  it('applies each passive modifier to its own player parameter or to all players', () => {
    const s = game();
    const character = s.catalog.characters['seed-wanderer'];
    character.passiveEffect = {
      body: [
        { op: 'passiveModifier', stat: 'atk', amount: literal(1), target: 'all' },
        { op: 'passiveModifier', stat: 'atk', amount: literal(2), target: self },
        {
          op: 'passiveModifier', stat: 'atk', amount: literal(3),
          target: { op: 'at', list: { op: 'context', key: 'opponents' }, index: literal(0) },
        },
      ],
    };
    s.players[0].characterId = 'aura';
    s.catalog.characters.aura = { ...character, id: 'aura' };
    delete character.passiveEffect;
    expect(s.players.map(player => stat(s, player.id, 'atk'))).toEqual([3, 4, 1, 1]);
  });
  it('targets all players or a specific seat from another player’s passive sources', () => {
    const s = game();
    const character = s.catalog.characters['seed-wanderer'];
    s.catalog.characters.aura = { ...character, id: 'aura', passive: { atk: 1 }, passiveTarget: { kind: 'all' } };
    s.players[0].characterId = 'aura';
    s.catalog.cards.gift = { ...s.catalog.cards['seed-rest'], id: 'gift', cardType: 'gift', passive: { atk: 2 }, passiveTarget: { kind: 'seat', seat: 2 } };
    s.players[0].hand.push({ uid: 'gift', definitionId: 'gift' });
    expect(s.players.map(player => stat(s, player.id, 'atk'))).toEqual([1, 3, 1, 1]);
    s.catalog.cards.gift.passiveTarget = { kind: 'seat', seat: 8 };
    expect(s.players.map(player => stat(s, player.id, 'atk'))).toEqual([1, 1, 1, 1]);
    s.catalog.reserves = {
      'reserve-aura': { id: 'reserve-aura', name: '修正', kind: 'reserve', author: '', revision: 1, description: '', scripts: [], stacking: 'stack', unit: 'turn', passive: { atk: 1 }, passiveTarget: { kind: 'all' } },
    };
    s.reserves = [{ id: 'r1', definitionId: 'reserve-aura', owner: 'u2', remaining: 1, layers: 2 }];
    expect(s.players.map(player => stat(s, player.id, 'atk'))).toEqual([3, 3, 3, 3]);
    expire(s, 'turn', 'u2');
    expect(s.players.map(player => stat(s, player.id, 'atk'))).toEqual([1, 1, 1, 1]);
  });
  it('keeps cross reserves separate and refreshes and adds stacks on repeated grants', () => {
    const s = game();
    const cross: ReserveDefinition = {
      id: 'cross', kind: 'reserve', author: '', revision: 1, name: '交叉', description: '', unit: 'turn', stacking: 'cross', passive: { move: 1 },
      scripts: [{ event: 'turnStart', turnScope: 'self', body: [
        { op: 'remember', name: '层', value: { op: 'context', key: 'layers' } },
        { op: 'change', target: self, stat: 'stars', amount: { op: 'context', key: 'layers' } },
      ] }],
    };
    const stack: ReserveDefinition = { ...cross, id: 'stack', name: '堆叠', stacking: 'stack' };
    s.catalog.reserves = { stack };
    const grant = (reserveId: string, duration: number, layers: number): Statement => ({ op: 'grantReserve', target: self, reserveId, duration: literal(duration), layers: literal(layers) });
    const act = withScript(s, [
      grant('cross', 1, 1), grant('cross', 3, 2), grant('stack', 4, 2), grant('stack', 2, 3),
      { op: 'remember', name: '交叉总层数', value: { op: 'reserveLayers', target: self, reserveId: 'cross' } },
      { op: 'remember', name: '堆叠总层数', value: { op: 'reserveLayers', target: self, reserveId: 'stack' } },
      { op: 'remember', name: '其他玩家层数', value: { op: 'reserveLayers', target: literal('u1'), reserveId: 'cross' } },
    ]);
    s.catalog.cards.custom.inlineReserves = [cross];
    validatePack({ ...samplePack(), definitions: definitions(s.catalog) });
    validateReferences(s.catalog);
    const granted = executeEffect(s, act).state;
    expect(granted.memory['custom:u0']).toMatchObject({ 交叉总层数: 3, 堆叠总层数: 5, 其他玩家层数: 0 });
    expect(granted.reserves?.map(effect => [effect.definitionId, effect.remaining, effect.layers])).toEqual([['cross', 1, 1], ['cross', 3, 2], ['stack', 2, 5]]);
    expect(stat(granted, 'u0', 'move')).toBe(8);
    const response = executeEffect(granted, { sourceId: '__hook', hook: 'turnStart', context: context(granted, 'u0') }).state;
    expect(response.players[0].stars).toBe(asNumber(s.players[0].stars) + 8);
    expect(response.reserves?.map(effect => effect.memory?.层)).toEqual([1, 2, 5]);
    expect(getPlayerView(response, 'u1').reserves?.every(effect => !Object.hasOwn(effect, 'memory'))).toBe(true);
    expire(response, 'turn', 'u1');
    expect(stat(response, 'u0', 'move')).toBe(8);
    expire(response, 'turn', 'u0');
    expect(stat(response, 'u0', 'move')).toBe(7);
    expire(response, 'turn', 'u0');
    expect(stat(response, 'u0', 'move')).toBe(2);
  });
  // FB-054：角色也能拥有卡内储备。引擎这一侧与卡片同一条路——由所属角色自己的效果图授予、
  // 储备按独立储备效果结算、作品被禁用或出错时那一层实例一起撤走。
  it('runs inline reserves carried by a character and clears them together with it', () => {
    const s = game();
    const rage: ReserveDefinition = {
      id: 'hero-rage', kind: 'reserve', author: '', revision: 1, name: '角色狂暴', description: '', unit: 'chapter', stacking: 'cross',
      passive: { atk: 2 }, passiveTarget: { kind: 'self' },
      scripts: [{ event: 'turnStart', turnScope: 'self', body: [{ op: 'remember', name: '响应过', value: literal(1) }] }],
    };
    const hero = s.catalog.characters['seed-wanderer'];
    hero.effectGraph = undefined;
    hero.inlineReserves = [rage];
    // 角色没有「使用卡片时」，自带常驻走事件图：章节开始后授予自己，时长 3 个轮次。
    hero.scripts = [{ event: 'chapterStart', turnScope: 'self', body: [
      { op: 'grantReserve', target: self, reserveId: 'hero-rage', duration: literal(3), layers: literal(1) },
    ] }];
    validatePack({ ...samplePack(), definitions: definitions(s.catalog) });
    validateReferences(s.catalog);
    const mine = asNumber(stat(s, 'u0', 'atk'));
    const others = asNumber(stat(s, 'u1', 'atk'));
    const granted = executeEffect(s, { sourceId: 'seed-wanderer', hook: 'chapterStart', context: context(s, 'u0') }).state;
    expect(granted.reserves?.map(effect => [effect.definitionId, effect.owner, effect.remaining, effect.layers])).toEqual([['hero-rage', 'u0', 3, 1]]);
    expect(asNumber(stat(granted, 'u0', 'atk'))).toBe(mine + 2);
    expect(asNumber(stat(granted, 'u1', 'atk'))).toBe(others);
    // 储备图自己也是一个执行源：下一次回合开始照常跑，记录写在这份实例上。
    const responded = executeEffect(granted, { sourceId: '__hook', hook: 'turnStart', context: context(granted, 'u0') }).state;
    expect(responded.reserves?.[0].memory).toMatchObject({ 响应过: 1 });
    // 作品被禁用 / 出错时的清理：卡片与角色同一条口径，它携带的储备实例一并撤掉。
    removeDisabled(responded, 'seed-wanderer');
    expect(responded.reserves ?? []).toEqual([]);
    // 别的作品想授予这份储备：运行时报「不存在或不可引用」，状态不动。
    const denied = executeEffect(responded, withScript(responded, [
      { op: 'grantReserve', target: self, reserveId: 'hero-rage', duration: literal(1), layers: literal(1) },
    ]));
    expect(denied.trace.error).toContain('hero-rage');
    expect(denied.state.reserves ?? []).toEqual([]);
  });
  // 真人 2026-11-25：同一件作品携带的内置储备要互相能用——「谁能授予」的范围从「本体自己」放开到
  // 「整件作品」（本体与它名下每一份内置储备），于是内置储备自己的图里也能授予兄弟姐妹那一份。
  // 范围仍然只到这件作品：别的作品照旧授予不了，保存的静态校验与运行时同一口径。
  it('lets an inline reserve grant a sibling reserve carried by the same work', () => {
    const s = game();
    const shield: ReserveDefinition = {
      id: 'hero-shield', kind: 'reserve', author: '', revision: 1, name: '角色护盾', description: '', unit: 'chapter', stacking: 'cross',
      passive: { def: 1 }, passiveTarget: { kind: 'self' }, scripts: [],
    };
    const rage: ReserveDefinition = {
      id: 'hero-rage', kind: 'reserve', author: '', revision: 1, name: '角色狂暴', description: '', unit: 'chapter', stacking: 'cross',
      passive: { atk: 2 }, passiveTarget: { kind: 'self' },
      // 这份内置储备在自己的图上授予同一件作品的另一份内置储备。
      scripts: [{ event: 'turnStart', turnScope: 'self', body: [
        { op: 'grantReserve', target: self, reserveId: 'hero-shield', duration: literal(1), layers: literal(1) },
      ] }],
    };
    const hero = s.catalog.characters['seed-wanderer'];
    hero.effectGraph = undefined;
    hero.inlineReserves = [rage, shield];
    hero.scripts = [{ event: 'chapterStart', turnScope: 'self', body: [
      { op: 'grantReserve', target: self, reserveId: 'hero-rage', duration: literal(3), layers: literal(1) },
    ] }];
    // 保存那一道静态校验：改之前这里抛「引用了不存在的储备效果 hero-shield」，作品根本存不下来。
    validatePack({ ...samplePack(), definitions: definitions(s.catalog) });
    validateReferences(s.catalog);
    const granted = executeEffect(s, { sourceId: 'seed-wanderer', hook: 'chapterStart', context: context(s, 'u0') }).state;
    expect(granted.reserves?.map(effect => [effect.definitionId, effect.owner])).toEqual([['hero-rage', 'u0']]);
    // 内置储备自己也是一个执行源：改之前在这里抛「不存在或不可引用」。
    const responded = executeEffect(granted, { sourceId: '__hook', hook: 'turnStart', context: context(granted, 'u0') });
    expect(responded.trace.error ?? '').not.toContain('hero-shield');
    expect(responded.state.reserves?.map(effect => effect.definitionId)).toEqual(['hero-rage', 'hero-shield']);
    // 别的作品想授予同一份内置储备：仍然报「不存在或不可引用」，状态不动。
    const before = responded.state.reserves?.length ?? 0;
    const denied = executeEffect(responded.state, withScript(responded.state, [
      { op: 'grantReserve', target: self, reserveId: 'hero-shield', duration: literal(1), layers: literal(1) },
    ]));
    expect(denied.trace.error).toContain('hero-shield');
    expect(denied.state.reserves?.length).toBe(before);
  });
  it('commits a deterministic effect die and sends the same result to its listeners', () => {
    const s = game();
    const act = withScript(s, [
      { op: 'set', name: '点数', value: { op: 'rollDie', target: self } },
      { op: 'change', target: self, stat: 'stars', amount: { op: 'variable', name: '点数' } },
      { op: 'set', name: '随机数', value: { op: 'random', min: literal(1), max: literal(6) } },
    ]);
    s.catalog.characters['seed-wanderer'].scripts = [{
      event: 'onEffectRoll', body: [{ op: 'remember', name: '接收点数', value: { op: 'context', key: 'amount' } }],
    }];
    const result = executeEffect(s, act).state;
    const rolls = result.events.filter(event => event.die !== undefined);
    expect(rolls).toHaveLength(1);
    const die = rolls[0].die!;
    expect(die).toBeGreaterThanOrEqual(1);
    expect(die).toBeLessThanOrEqual(6);
    expect(result.players[0].stars).toBe(asNumber(s.players[0].stars) + die);
    expect(result.memory['seed-wanderer:u1'].接收点数).toBe(die);
    expect(executeEffect(s, act).state).toEqual(result);
  });
  it('knocks a unit out without damage or a second KO on repeat', () => {
    const s = game();
    const act = withScript(s, [{ op: 'knockOut', target: literal('u1') }, { op: 'knockOut', target: literal('u1') }]);
    s.catalog.maps[s.mapId].scripts = [
      { event: 'onKO', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(1) }] },
      { event: 'onDamage', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(100) }] },
    ];
    const result = executeEffect(s, act).state;
    expect(result.players[1]).toMatchObject({ hp: 0, ko: true, stars: asNumber(s.players[1].stars) + 1 });
    expect(result.players[0].wins).toBe(0);
  });
  it('filters own and other turns', () => {
    const s = game();
    s.catalog.characters['seed-wanderer'].scripts = [
      { event: 'turnStart', turnScope: 'self', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(5) }] },
      { event: 'turnStart', turnScope: 'others', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(2) }] },
    ];
    const turn = executeEffect(s, { sourceId: '__hook', hook: 'turnStart', context: context(s, 'u0') }).state;
    expect(turn.players[0].stars).toBe(asNumber(s.players[0].stars) + 5);
    expect(turn.players[1].stars).toBe(asNumber(s.players[1].stars) + 2);
    s.catalog.characters['seed-wanderer'].scripts = s.catalog.characters['seed-wanderer'].scripts.map(script => ({ ...script, event: 'onDamage' }));
    const damage = executeEffect(s, { sourceId: '__hook', hook: 'onDamage', context: context(s, 'u1', 'u0') }).state;
    expect(damage.players[0].stars).toBe(asNumber(s.players[0].stars) + 5);
    expect(damage.players[1].stars).toBe(asNumber(s.players[1].stars) + 2);
  });
  it('uses strict evade comparison and minimum defend damage',()=>{
    for(const mode of ['def','evd']){
      let s=game();s.battle={attacker:'u0',defender:'u1',choices:{},revealed:true,strike:1,currentAttacker:'u0',currentDefender:'u1',attackRoll:1};s.tasks=[];s.pending={id:'defense',actor:'u1',kind:'defense',label:'选择',options:[{value:mode,label:mode}]};
      if(mode==='evd')s.catalog.characters['seed-wanderer'].evd=-100;
      s=choose(s,mode);expect(s.players[1].hp).toBe(4);expect(s.battle).toBeUndefined();
    }
  });
  it('caps positive battle attributes at nine',()=>{const s=game();s.catalog.characters['seed-wanderer'].atk=50;expect(stat(s,'u0','atk')).toBe(9);});
  it('awards all wild stars and doubles wild wins on a double encounter',()=>{const s=game();const n=s.npcs.find(n=>!n.boss)!;n.stars=17;s.battle={attacker:'u0',defender:n.id,choices:{},revealed:true,strike:0,bonusWin:true};damageHp(s,n.id,99,'u0',[],true);expect(s.players[0].stars).toBe(18);expect(s.players[0].wins).toBe(2);});
  it('sets traps without executing their damage until landing',()=>{
    let s=game();s.players[0].stars=20;s.players[0].hand=[{uid:'trip',definitionId:'seed-trip'}];s.pending!.options.push({value:'trip',label:'放陷阱'});s=choose(s,'trip');expect(s.players[0].hp).toBe(5);expect(s.traps).toHaveLength(1);expect(s.players[0].stars).toBe(15);
    const placement = getPlayerView(s, 'u1').events.at(-1)!;
    expect(placement.text).toContain('放置陷阱');
    expect(placement.text).not.toContain(s.catalog.cards['seed-trip'].name);
    expect(placement.sourceId).toBeUndefined();
    expect(placement.card).toBeUndefined();
    expect(placement.presentation).toEqual({ type: 'trapPlaced', actor: 'u0', text: `${s.players[0].name}设置了一张陷阱` });
    s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.traps).toHaveLength(0);expect(s.players[0].hp).toBe(4); // trap -2, home +1
    const publicEvents = getPlayerView(s, 'u1').events.filter(event => event.seq > placement.seq && (event.card || event.kind === 'hp'));
    expect(publicEvents.map(event => event.text)).toEqual([
      expect.stringContaining('陷阱已触发'), expect.stringContaining('受到 2 点伤害'), expect.stringContaining('恢复了 1 HP'),
    ]);
    expect(publicEvents[0].card?.id).toBe('seed-trip');
  });
  it('skips the original panel when a trap forcibly relocates its victim',()=>{
    let s=game();const panel=s.catalog.maps[s.mapId].panels.find(p=>p.type==='bonus')!;s.players[0].position=panel.id;s.players[0].home='p12';s.players[0].stars=0;
    s.catalog.cards['teleport']={...s.catalog.cards['seed-trip'],id:'teleport',scripts:[{event:'onPlay',body:[{op:'move',target:{op:'context',key:'eventTarget'},panel:literal('p2')}]}]};s.traps=[{owner:'u1',panel:panel.id,hidden:true,card:{uid:'t',definitionId:'teleport'}}];s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.players[0].position).toBe('p2');expect(s.players[0].stars).toBe(0);
  });
  it('banner effects persist on the board and stop after another player lands',()=>{
    let s=game();s.catalog.cards['banner']={...s.catalog.cards['seed-pocket'],id:'banner',cardType:'banner',scripts:[{event:'turnStart',body:[{op:'change',target:self,stat:'stars',amount:literal(2)}]}]};s.players[0].hand=[{uid:'flag',definitionId:'banner'}];s.pending!.options.push({value:'flag',label:'放旗帜'});s=choose(s,'flag');expect(s.banners).toHaveLength(1);
    s=executeEffect(s,{sourceId:'__hook',hook:'turnStart',context:context(s,'u1')}).state;expect(s.players[0].stars).toBe(3);
    s.turn=1;s.players[1].position=s.banners[0].panel;s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.banners).toHaveLength(0);expect(s.discard.some(c=>c.definitionId==='banner')).toBe(true);
  });
  it('memory remains isolated by content and owner across activations',()=>{
    const s=game();const act=withScript(s,[{op:'remember',name:'计数',value:{op:'binary',operator:'+',left:{op:'memory',name:'计数'},right:literal(1)}}]);let a=executeEffect(s,act).state;a=executeEffect(a,act).state;const b=executeEffect(a,{...act,context:context(a,'u1')}).state;expect(b.memory['custom:u0']['计数']).toBe(2);expect(b.memory['custom:u1']['计数']).toBe(1);expect(getPlayerView(b,'u0')).not.toHaveProperty('memory');
  });
  it('numeric choices keep their type and can be used in arithmetic',()=>{const s=game();const act=withScript(s,[{op:'choose',options:{op:'list',items:[literal(2),literal(5)]},name:'数值',label:'请选择数值'},{op:'change',target:self,stat:'stars',amount:{op:'variable',name:'数值'}}]);const r=executeEffect(s,act,['5']);expect(r.trace.error).toBeUndefined();expect(r.state.players[0].stars).toBe(6);});
  it('enforces the operation budget across separate engine hook activations',()=>{const s=game();s.chainSteps=9999;const act=withScript(s,[{op:'change',target:self,stat:'stars',amount:literal(5)}]);const r=executeEffect(s,act);expect(r.trace.error).toContain('10000');expect(r.state.players[0].stars).toBe(1);});
  it('air raid precedes regeneration regardless of map author ordering',()=>{const s=game();s.catalog.maps[s.mapId].events=['regeneration','airRaid'];s.chapter=5;s.players[0].hp=1;chapterEvents(s);expect(s.players[0].ko).toBe(true);expect(s.players[0].hp).toBe(0);});
  it('freezes a third of panels while preserving homes and expires next chapter',()=>{const s=game();s.catalog.maps[s.mapId].events=['freeze'];s.chapter=5;chapterEvents(s);expect(Object.values(s.chapterOverrides).filter(v=>v==='ice')).toHaveLength(16);for(const p of s.players)expect(s.chapterOverrides[p.home]).toBeUndefined();s.chapter=6;chapterEvents(s);expect(s.chapterOverrides).toEqual({});});
  it('sprint activates every sixth chapter and home roulette every ninth',()=>{const s=game();s.catalog.maps[s.mapId].events=['sprint','homeRoulette'];s.chapter=5;chapterEvents(s);expect(s.activeFieldEvents).toEqual([]);s.chapter=6;chapterEvents(s);expect(s.activeFieldEvents).toEqual(['sprint']);s.chapter=9;chapterEvents(s);expect(s.activeFieldEvents).toEqual(['homeRoulette']);});
  it('conceals even the owner card definitions during confusion',()=>{const s=game();s.catalog.maps[s.mapId].events=['confusion'];s.chapter=7;chapterEvents(s);const view=getPlayerView(s,'u0');expect(view.players[0].hand.every(c=>c.definitionId==='__hidden')).toBe(true);expect(s.players[0].hand.every(c=>c.definitionId!=='__hidden')).toBe(true);});
  // FB-053：场地事件发动不再只留一行日志——发动的项目一项弹一次窗（中文名不在测试里抄字典，只比 event 代码与句式）。
  it('pops one presentation window per activated field event (FB-053)',()=>{
    // 第 18 轮：加速（每 6 轮）与家园轮盘（每 9 轮）同时发动，就该弹两条。
    const s=game();s.catalog.maps[s.mapId].events=['sprint','homeRoulette'];s.chapter=18;chapterEvents(s);
    const popped=s.events.filter(e=>e.presentation?.type==='fieldEvent');
    expect(s.activeFieldEvents).toEqual(expect.arrayContaining(['sprint','homeRoulette']));
    expect(popped).toHaveLength(s.activeFieldEvents.length);
    expect(popped.map(e=>(e.presentation as {event:string}).event)).toEqual(expect.arrayContaining(['sprint','homeRoulette']));
    for(const event of popped){
      const data=event.presentation as {name:string;text:string;source:string};
      // 真人 2026-11-12 15:41 返工第二条：正文不写「发动了」，直接显示事件名，中文名仍只取 FIELD_LABELS 一处。
      expect(data.name).toBeTruthy();
      expect(data.text).toBe(fieldNames[(event.presentation as {event:FieldEvent}).event]);
      expect(data.source).toContain(data.name);
    }
    // 真人返工第一条：弹窗排在该项效果结算之前（客户端按事件顺序播，先弹公告、后见效果）。
    // 只比「来源挂着这一项」的那些抽牌——开局发牌也带抽牌演出，seq 比发动那轮更早，不能混进来。
    const first=game();first.catalog.maps[first.mapId].events=['charity'];first.chapter=5;chapterEvents(first);
    const name=FIELD_LABELS.charity;
    const popup=first.events.find(e=>e.presentation?.type==='fieldEvent'&&(e.presentation as {event:string}).event==='charity');
    const draws=first.events.filter(e=>e.presentation?.type==='draw'&&(e.presentation as {source?:string}).source?.endsWith(`${name}」`));
    expect(popup).toBeTruthy();
    expect(draws.length).toBeGreaterThan(0);
    for(const draw of draws)expect(popup!.seq).toBeLessThan(draw.seq);
    // 没发动的那一轮不弹任何东西；抽中神秘的那一项只弹一窗（「神秘事件抽中…」），不补第二窗。
    const quiet=game();quiet.catalog.maps[quiet.mapId].events=['sprint','homeRoulette'];quiet.chapter=7;chapterEvents(quiet);
    expect(quiet.events.some(e=>e.presentation?.type==='fieldEvent')).toBe(false);
    const odd=game();odd.catalog.maps[odd.mapId].events=['mystery'];odd.chapter=5;chapterEvents(odd);
    const drawn=odd.events.filter(e=>e.presentation?.type==='fieldEvent');
    expect(drawn.length).toBe(1);
    expect((drawn[0]!.presentation as {text:string}).text).toContain('神秘事件抽中');
    // 公告级弹窗：队列被裁剪时先牺牲它，且不压住玩家的待选择。
    const announcement={seq:1,chapter:6,text:'',kind:'info' as const,presentation:{type:'fieldEvent' as const,actor:'',event:'sprint',name:'疾行',text:'疾行'}};
    const keep={seq:2,chapter:6,text:'',kind:'roll' as const,presentation:{type:'roll' as const,actor:'u0',purpose:'move',raw:3,total:3,dice:1}};
    let queue: GameEvent[] = [keep, announcement];
    for(let index=0;index<6;index++)queue=enqueuePresentation(queue,[{...announcement,seq:10+index}]);
    expect(queue.some(e=>e.presentation?.type==='roll')).toBe(true);
    expect(blocksChoice(announcement)).toBe(false);
  });
  it('requires same-group warp nodes and retains movement after teleport',()=>{
    let s=game();const panels=s.catalog.maps[s.mapId].panels;panels.find(p=>p.id==='p1')!.type='warpNode';panels.find(p=>p.id==='p10')!.type='warpNode';panels.find(p=>p.id==='p20')!.type='warpNode';panels.find(p=>p.id==='p20')!.warpGroup=1;s.players[0].position='p1';s.movement=3;s.pending=undefined;s.tasks=[{type:'arrive'}];s=advance(s);expect(s.pending?.kind).toBe('warpNode');expect(s.pending?.options.map(o=>o.value)).toEqual(['p1','p10']);expect(s.movement).toBe(3);s=choose(s,'p10');expect(s.players[0].position).not.toBe('p1');
  });
  it('selects warp destinations by the effective panel type', () => {
    const s = game();
    const panels = s.catalog.maps[s.mapId].panels;
    panels.find(p => p.id === 'p1')!.type = 'warpNode';
    panels.find(p => p.id === 'p10')!.type = 'warpNode';
    s.panelOverrides.p10 = 'neutral';
    s.panelOverrides.p11 = 'warpNode';
    s.players[0].position = 'p1';
    s.movement = 3;
    s.pending = undefined;
    s.tasks = [{ type: 'arrive' }];
    expect(advance(s).pending?.options.map(option => option.value)).toEqual(['p1', 'p11']);
  });
});
