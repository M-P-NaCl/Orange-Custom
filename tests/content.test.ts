import { describe, expect, it } from 'vitest';
import { encodePack, decodePack, validatePack, mergePack, contentHash, canonical, upgradePackGraphs, upgradeStoredDefinition, validateReferences, droppedPlayerStartStars } from '../src/shared/content';
import { CONTENT_VERSION } from '../src/shared/types';
import { findReserve } from '../src/engine/reserves';
import { upgradeLegacyStats } from '../src/shared/legacyStats';
import { authoredContentLinks, collectDefinitionReferences, emptyContentReferences } from '../src/shared/contentLinks';
import { effectTextParts } from '../src/shared/effectText';
import { graphEffectText } from '../src/shared/graph/text';
import { compileEffectGraph } from '../src/shared/graph/compiler';
// 动态费用（真人 2026-11-19）：造一张形状对得上的计算子图，用来钉 `costGraphId` 这条引用的存取。
import { createGraph, createNode, t as gt } from '../src/shared/graph/types';
import type { EffectGraphDocument } from '../src/shared/graph/types';
import { samplePack, toCatalog, definitions } from '../src/shared/sample';
import { BLANK_HYPER_ID } from '../src/shared/blankHyper';
import type { CardDefinition, CharacterDefinition, Definition, MapDefinition, ReserveDefinition, Script, Statement } from '../src/shared/types';

describe('portable, validated content',()=>{
  it('carries the battle-usable flag through saving and leaves older works untouched',()=>{
    // 卡片属性「可以在战斗中使用」（battleUsable）是可选字段：勾上的那张随作品与内容包一起走，
    // 旧作品没这一条也不会凭空多出一个 false（四个版本号一律不动；旧版读到新包只把不认识的那一条剥掉，
    // 行为回到「不能在战斗里用」，不会把老作品判死）。
    const pack=structuredClone(samplePack());
    const marked=pack.definitions.find(item=>item.kind==='card'&&item.cardType==='boost') as CardDefinition;
    const untouched=pack.definitions.find(item=>item.kind==='card'&&item.cardType==='battle') as CardDefinition;
    marked.battleUsable=true;
    const validated=validatePack(pack);
    expect((validated.definitions.find(item=>item.id===marked.id) as CardDefinition).battleUsable).toBe(true);
    expect('battleUsable' in (validated.definitions.find(item=>item.id===untouched.id) as CardDefinition)).toBe(false);
    // 导出 → 导入这一趟字节往返之后仍然带着它（同一个校验通道）。
    const round=decodePack(encodePack(validated));
    expect((round.definitions.find(item=>item.id===marked.id) as CardDefinition).battleUsable).toBe(true);
    // 没这一条的老作品照旧通得过校验，也没有被补写。
    const legacy=structuredClone(samplePack());
    (legacy.definitions as CardDefinition[]).forEach(item=>{ if(item.kind==='card') delete item.battleUsable; });
    expect(validatePack(legacy).definitions.every(item=>item.kind!=='card'||!('battleUsable' in item))).toBe(true);
  });

  it('accepts a zero hand limit and zero card uses on player characters (DEV-287)',()=>{
    // 真人 2026-12-30：「让玩家的手卡上限和用卡次数可以等于0」——两个角色字段都许写 0：
    // 手卡上限 0＝回合结束全部弃牌；用卡次数 0＝待机不出卡。保存、字节往返与房间冻结内容走同一条校验通道。
    const pack=structuredClone(samplePack());
    const hero=pack.definitions.find(item=>item.kind==='character'&&item.role==='player') as CharacterDefinition;
    hero.handKeep=0; hero.cardUses=0;
    const validated=validatePack(pack);
    const saved=validated.definitions.find(item=>item.id===hero.id) as CharacterDefinition;
    expect(saved.handKeep).toBe(0); expect(saved.cardUses).toBe(0);
    const round=decodePack(encodePack(validated));
    expect((round.definitions.find(item=>item.id===hero.id) as CharacterDefinition).handKeep).toBe(0);
    expect((round.definitions.find(item=>item.id===hero.id) as CharacterDefinition).cardUses).toBe(0);
    // 不写这两个字段的旧作品照旧拿默认值（三张上限、一次出卡），不会被这条改动波及。
    expect((samplePack().definitions.find(item=>item.id===hero.id) as CharacterDefinition).handKeep).toBe(3);
  });

  it('round trips the optional graph trigger location without rewriting legacy graphs',()=>{
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(item=>item.kind==='card') as CardDefinition;
    card.cardType='banner'; card.scripts=[];
    const graph=createGraph('event','手牌记录','onDamage'); graph.triggerLocation='hand';
    card.effectGraph={version:2,graphs:[graph],variables:[],records:[]};
    const validated=validatePack(pack);
    const saved=validated.definitions.find(item=>item.id===card.id) as CardDefinition;
    expect(saved.effectGraph?.graphs[0].triggerLocation).toBe('hand');
    const round=decodePack(encodePack(validated));
    expect((round.definitions.find(item=>item.id===card.id) as CardDefinition).effectGraph?.graphs[0].triggerLocation).toBe('hand');
    const legacy=structuredClone(samplePack());
    expect(validatePack(legacy).definitions.every(item=>item.kind!=='card'||!item.effectGraph?.graphs.some(graph=>graph.triggerLocation!==undefined))).toBe(true);
  });

  it('carries the follower statements and the follower role through saving (FB-138)',()=>{
    // FB-138（真人 2026-12-14「引入随从功能」）：随从是第三种单位——role 枚举多一档，
    // 三颗随从语句（获得 / 交换 / 失去）走与其他语句同一条校验与字节往返。
    const pack=structuredClone(samplePack());
    const follower=pack.definitions.find(item=>item.kind==='character'&&item.id==='seed-wild') as CharacterDefinition;
    // 把野怪那件改成随从角色（获得节点不限 role——这条正好钉「任何角色作品都能当随从」）。
    follower.role='follower';
    const card=pack.definitions.find(item=>item.kind==='card'&&item.cardType==='boost') as CardDefinition;
    card.effectGraph=undefined;
    card.scripts=[{event:'onPlay',body:[
      {op:'grantFollower',target:{op:'context',key:'self'},characterId:'seed-wild',battleMode:'optional',scopeDef:true,scopeAtk:false,share:true,swap:true,revive:false},
      {op:'swapFollower',target:{op:'context',key:'self'}},
      {op:'loseFollower',target:{op:'context',key:'self'}},
    ]}];
    const validated=validatePack(pack);
    expect((validated.definitions.find(item=>item.id==='seed-wild') as CharacterDefinition).role).toBe('follower');
    const validatedCard=validated.definitions.find(item=>item.id===card.id) as CardDefinition;
    expect(validatedCard.scripts[0].body.map(node=>node.op)).toEqual(['grantFollower','swapFollower','loseFollower']);
    // 字节往返之后五份配置一字不改。
    const round=decodePack(encodePack(validated));
    const roundCard=round.definitions.find(item=>item.id===card.id) as CardDefinition;
    const grant=roundCard.scripts[0].body[0] as Extract<Statement,{op:'grantFollower'}>;
    expect([grant.characterId,grant.battleMode,grant.scopeDef,grant.scopeAtk,grant.share,grant.swap,grant.revive]).toEqual(['seed-wild','optional',true,false,true,true,false]);
    // 两条文本通道都把配置摘要写出来：语句通道（作品明细里那份生成文本）与节点图通道。
    const statementText=effectTextParts(validatedCard.scripts,validatedCard.cardType,undefined,undefined).map(part=>typeof part==='string'?part:part.label).join('');
    expect(statementText).toContain('获得随从');
    expect(statementText).toContain('可选代替');
    expect(statementText).toContain('只代替进攻'); // scopeAtk 勾掉、scopeDef 留着＝只代替进攻
    expect(statementText).toContain('共用玩家内容');
    expect(statementText).toContain('倒下即移除');
    const nodeGraph=createGraph('event','随从','onPlay');
    const grantNode=createNode('action:grantFollower');
    grantNode.config={battleMode:'optional',scopeDef:true,scopeAtk:false,share:true,swap:true,revive:false};
    grantNode.values={target:{$ref:'player',id:'p1'},definition:{$ref:'character',id:'seed-wild'}};
    nodeGraph.nodes.push(grantNode);
    nodeGraph.edges.push({id:'run',source:nodeGraph.nodes[0].id,sourcePort:'next',target:grantNode.id,targetPort:'in',kind:'exec'});
    const graphText=graphEffectText({version:2,graphs:[nodeGraph],variables:[],records:[]},nodeGraph.id);
    expect(graphText).toContain('获得随从');
    expect(graphText).toContain('可选代替');
    expect(graphText).toContain('只代替进攻');
    expect(graphText).toContain('倒下即移除');
    // 旧包（版本号 6）照旧通得过：随从的 role 与语句只写在新作品里。
    const legacy=structuredClone(samplePack());
    legacy.version=6;
    expect(validatePack(legacy).version).toBe(CONTENT_VERSION);
    expect(validatePack(legacy).definitions.every(item=>item.kind!=='character'||item.role!=='follower')).toBe(true);
  });

  it('carries the held-work display badge through saving, holds its shape, and leaves older works untouched (FB-120)',()=>{
    // FB-120（真人 2026-11-30，DEV-136）：作品「持有期间的展示」也是可选展示字段，与 battleUsable／nameRuby 同一条口径——
    // 配了才随作品与内容包一起走，旧作品没这一条照常过校验也不被补写，四个版本号与 CONTENT_VERSION 一律不动。
    const base = (id: string, extra: Record<string, unknown>): Definition => ({
      id, kind: 'reserve', name: `展示储备 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], ...extra,
    } as ReserveDefinition);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: 'FB-120', definitions: [
      base('fb120-aura', { display: { style: 'aura', source: 'image' } }),
      base('fb120-text', { display: { style: 'float', source: 'text', text: '🔥 蓄力中' } }),
      base('fb120-plain', {}),
    ] };
    const validated = validatePack(pack);
    const aura = validated.definitions.find(item => item.id === 'fb120-aura') as ReserveDefinition;
    const text = validated.definitions.find(item => item.id === 'fb120-text') as ReserveDefinition;
    const plain = validated.definitions.find(item => item.id === 'fb120-plain') as ReserveDefinition;
    expect(aura.display).toEqual({ style: 'aura', source: 'image' });
    expect(text.display).toEqual({ style: 'float', source: 'text', text: '🔥 蓄力中' });
    // 「配了才有」：没配的这件不会凭空被补一条默认档（界面据此一颗都不画）。
    expect('display' in plain).toBe(false);
    // 导出 → 导入这一趟往返仍然带着（同一个校验通道）。
    const round = decodePack(encodePack(validated));
    expect((round.definitions.find(item => item.id === 'fb120-text') as ReserveDefinition).display?.text).toBe('🔥 蓄力中');
    // 形状闸门：形态与来源都是必填的代码，`.strict()` 拒掉作者手抖多写的那一栏（比如自定义颜色——这一族不做）。
    expect(() => validatePack({ ...pack, definitions: [base('fb120-bad', { display: { style: 'badge', source: 'image', color: '#ff0000' } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb120-bad', { display: { source: 'image' } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb120-bad', { display: { style: 'none', source: 'image' } })] })).toThrow();
    // 文本按**码点**限到 24：一个 emoji（一对代理）算一个字，12 个 emoji 通得过；25 个方块字被拒。
    expect(() => validatePack({ ...pack, definitions: [base('fb120-emoji', { display: { style: 'badge', source: 'text', text: '🔥'.repeat(12) } })] })).not.toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb120-long', { display: { style: 'badge', source: 'text', text: '字'.repeat(25) } })] })).toThrow();
    // 文本档留空不在校验层判死（工坊里给提示、界面按作品图像显示），空串才被那条码点下限拦下。
    expect(() => validatePack({ ...pack, definitions: [base('fb120-empty', { display: { style: 'badge', source: 'text' } })] })).not.toThrow();
    // 示例内容按真人 2026-11-30 12:4x 圈定的待圈第⑤条**预配两件**（一进对局就能看到），其余作品仍一字不带。
    expect(samplePack().definitions.filter(item => 'display' in item).map(item => `${item.kind}:${item.id}`)).toEqual(['card:seed-together']);
    const gift = samplePack().definitions.find(item => item.id === 'seed-together') as CardDefinition;
    expect(gift.cardType).toBe('gift');
    expect(gift.display).toEqual({ style: 'orbit', source: 'text', text: '🎁', motion: 'float' });
    // 另一件预配的是战斗卡「攻击提升」名下的**卡内储备**——它不是顶层定义，藏在 `inlineReserves[]` 里；
    // 示例作品本来就没有图，所以那颗「角标＋作品图像」走的是「没有图就用作品名第一个字」那条退让。
    const battle = samplePack().definitions.find(item => item.id === 'seed-brave') as CardDefinition;
    expect(battle.inlineReserves?.[0].id).toBe('seed-brave-reserve');
    expect(battle.inlineReserves?.[0].display).toEqual({ style: 'badge', source: 'image' });
    expect(samplePack().definitions.filter(item => item.kind === 'reserve' || item.kind === 'map' || item.kind === 'character').every(item => !('display' in item))).toBe(true);
  });

  it('carries the global field effect through saving, holds its shape, and leaves older works untouched (FB-137)', () => {
    // FB-137（真人 2026-12-14，DEV-192）：全局效果的「场地特效」也是可选展示字段，与 display 同一条口径——
    // 配了才随作品与内容包一起走，旧作品没这一条照常过校验也不被补写，四个版本号与 CONTENT_VERSION 一律不动。
    const base = (id: string, kind: 'reserve' | 'global', extra: Record<string, unknown>): Definition => ({
      id, kind, name: `场地 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], ...extra,
    } as ReserveDefinition);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: 'FB-137', definitions: [
      base('fb137-rain', 'global', { fieldFx: { kind: 'rain', tone: 'blue', source: 'image' } }),
      base('fb137-banner', 'global', { fieldFx: { kind: 'iconBanner', tone: 'seat', source: 'text', text: '风暴' } }),
      base('fb137-bare', 'global', {}),
      // 储备作品带着这一条也收得下（只是对局里不画——与卡片带 display 的惰性口径一致）。
      base('fb137-reserve', 'reserve', { fieldFx: { kind: 'snow', tone: 'white', source: 'image' } }),
    ] };
    const validated = validatePack(pack);
    const rain = validated.definitions.find(item => item.id === 'fb137-rain') as ReserveDefinition;
    expect(rain.fieldFx).toEqual({ kind: 'rain', tone: 'blue', source: 'image' });
    // 「配了才有」：没配的这件不会凭空被补一条（界面据此一颗都不画）。
    expect('fieldFx' in validated.definitions.find(item => item.id === 'fb137-bare')!).toBe(false);
    // 导出 → 导入这一趟往返仍然带着（同一个校验通道）。
    const round = decodePack(encodePack(validated));
    expect((round.definitions.find(item => item.id === 'fb137-banner') as ReserveDefinition).fieldFx?.text).toBe('风暴');
    // 形状闸门：种类／配色／来源都是必填的代码，`.strict()` 拒掉多写的那一栏（比如自定义颜色——这一族不做）。
    expect(() => validatePack({ ...pack, definitions: [base('fb137-bad', 'global', { fieldFx: { kind: 'rain', tone: 'blue', source: 'image', color: '#ff0000' } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb137-bad', 'global', { fieldFx: { tone: 'blue', source: 'image' } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb137-bad', 'global', { fieldFx: { kind: 'rain', tone: 'blue' } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb137-bad', 'global', { fieldFx: { kind: 'sun', tone: 'blue', source: 'image' } })] })).toThrow();
    // 文本同样按**码点**限到 24（与展示节同一把尺）：12 个 emoji 通得过；25 个方块字被拒。
    expect(() => validatePack({ ...pack, definitions: [base('fb137-emoji', 'global', { fieldFx: { kind: 'iconBanner', tone: 'seat', source: 'text', text: '🔥'.repeat(12) } })] })).not.toThrow();
    expect(() => validatePack({ ...pack, definitions: [base('fb137-long', 'global', { fieldFx: { kind: 'iconBanner', tone: 'seat', source: 'text', text: '字'.repeat(25) } })] })).toThrow();
    // 旧包（版本号 6）照旧通得过：场地特效只写在新作品里。
    const legacy = structuredClone(samplePack());
    legacy.version = 6;
    expect(validatePack(legacy).version).toBe(CONTENT_VERSION);
    expect(validatePack(legacy).definitions.every(item => !('fieldFx' in item))).toBe(true);
  });

  it('carries the field card type, fieldFx and background through saving and accepts version 7 (FB-143)', () => {
    // FB-143（真人 2026-12-16）：新卡片种类 field 与场地特效/背景字段走同一条校验与字节往返；
    // CONTENT_VERSION 升 8，1～7 旧包继续认（只是旧客户端不认场地卡的作品）。
    const fieldCard = (id: string, extra: Record<string, unknown>): CardDefinition => ({
      id, kind: 'card', name: `场地卡 ${id}`, author: '', revision: 1, description: '', scripts: [],
      cardType: 'field', cost: 0, level: 1, maxCopies: 3, hyper: false, ...extra,
    } as CardDefinition);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: 'FB-143', definitions: [
      fieldCard('fb143-fx', { fieldFx: { kind: 'rain', tone: 'seat', source: 'image' }, background: { url: 'https://example.com/field.png' } }),
      fieldCard('fb143-plain', {}),
    ] };
    const validated = validatePack(pack);
    const fx = validated.definitions.find(item => item.id === 'fb143-fx') as CardDefinition;
    expect(fx.cardType).toBe('field');
    expect(fx.fieldFx).toEqual({ kind: 'rain', tone: 'seat', source: 'image' });
    expect(fx.background).toEqual({ url: 'https://example.com/field.png' });
    expect('fieldFx' in validated.definitions.find(item => item.id === 'fb143-plain')!).toBe(false);
    expect('background' in validated.definitions.find(item => item.id === 'fb143-plain')!).toBe(false);
    const round = decodePack(encodePack(validated));
    expect((round.definitions.find(item => item.id === 'fb143-fx') as CardDefinition).background?.url).toBe('https://example.com/field.png');
    expect((round.definitions.find(item => item.id === 'fb143-fx') as CardDefinition).fieldFx?.kind).toBe('rain');
    // 场地背景链接复用地图背景口径：无效链接当场点名；额外字段被 .strict() 拒掉。
    expect(() => validatePack({ ...pack, definitions: [fieldCard('fb143-bad-url', { background: { url: 'field.png' } })] })).toThrow('背景图片的链接无效');
    expect(() => validatePack({ ...pack, definitions: [fieldCard('fb143-bad-shape', { background: { url: 'https://example.com/field.png', tile: true } })] })).toThrow();
    // 旧包（版本号 7）照旧通得过，版本号回写为当前 CONTENT_VERSION。
    const legacy = structuredClone(samplePack());
    legacy.version = 7;
    expect(validatePack(legacy).version).toBe(CONTENT_VERSION);
    expect(validatePack(legacy).definitions.every(item => !('fieldFx' in item) && !('background' in item))).toBe(true);
  });

  /** 一张形状对得上的专属费用子图：零入参、第一个输出是数值、直接返回 2。 */
  function costGraph() {
    const graph = createGraph('function', '费用算法');
    const returns = createNode('return');
    graph.nodes.push(returns);
    graph.edges.push({ id: 'e-cost', source: graph.nodes[0].id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' });
    graph.outputs = [{ id: 'cost', label: '费用', type: gt.finite, default: 2 }];
    return graph;
  }

  it('keeps the dynamic cost switch and its graph reference through packing', () => {
    // 动态费用（真人 2026-11-19，复验改成「开关 + 一张自动生成、删不掉的专属图」）：
    // `dynamicCost` 是开关、`costGraphId` 是那张图的 ID，两条都是可选字段，随作品与内容包一起走；
    // 旧作品两条都没有照常通过校验、也不被补写（四个版本号一律不动，旧版读到只会把这两条剥掉）。
    // FB-148（真人 2026-12-21）：「显示数字」子设置（`costShowNumber`）同样随作品与内容包一起走。
    const pack = structuredClone(samplePack());
    const marked = pack.definitions.find(item => item.kind === 'card' && item.cardType === 'boost') as CardDefinition;
    const untouched = pack.definitions.find(item => item.kind === 'card' && item.cardType === 'battle') as CardDefinition;
    const graph = costGraph();
    marked.effectGraph!.graphs.push(graph);
    marked.costGraphId = graph.id;
    marked.dynamicCost = true;
    marked.costShowNumber = true;
    const validated = validatePack(pack);
    const kept = validated.definitions.find(item => item.id === marked.id) as CardDefinition;
    expect(kept.costGraphId).toBe(graph.id);
    expect(kept.dynamicCost).toBe(true);
    expect(kept.costShowNumber).toBe(true);
    expect('costGraphId' in (validated.definitions.find(item => item.id === untouched.id) as CardDefinition)).toBe(false);
    expect('costShowNumber' in (validated.definitions.find(item => item.id === untouched.id) as CardDefinition)).toBe(false);
    // .ojpack 一来一回也还在（导出、导入、房间分享都走这条路）。
    const round = decodePack(encodePack(validated));
    const back = round.definitions.find(item => item.id === marked.id) as CardDefinition;
    expect(back.costGraphId).toBe(graph.id);
    expect(back.dynamicCost).toBe(true);
    expect(back.costShowNumber).toBe(true);
    // 开着开关、却指着一张不存在的图（整图快照替换会弄成这样）：保存当场就该点名。
    const dangling = structuredClone(samplePack());
    const pinned = dangling.definitions.find(item => item.kind === 'card') as CardDefinition;
    pinned.costGraphId = 'g-not-there';
    pinned.dynamicCost = true;
    expect(() => validatePack(dangling)).toThrow(/找不到这张卡的费用计算子图/);
    // 图留着、开关关着（关掉动态费用只是把图藏起来）：照旧按固定费用结算，也不因图的形状拦下保存。
    const dormant = structuredClone(samplePack());
    const sleeper = dormant.definitions.find(item => item.kind === 'card') as CardDefinition;
    sleeper.effectGraph!.graphs.push(costGraph());
    sleeper.costGraphId = sleeper.effectGraph!.graphs.at(-1)!.id;
    expect(validatePack(dormant).definitions.find(item => item.id === sleeper.id)).toMatchObject({ costGraphId: sleeper.costGraphId });
    // 两条都没有的老作品：校验照过、也不被补写出来（规范哈希因此不变，房间分享不会被惊动）。
    const legacy = structuredClone(samplePack());
    (legacy.definitions as CardDefinition[]).forEach(item => { if (item.kind === 'card') { delete item.costGraphId; delete item.dynamicCost; delete item.costShowNumber; } });
    expect(validatePack(legacy).definitions.every(item => item.kind !== 'card' || !('costGraphId' in item) || !('dynamicCost' in item) || !('costShowNumber' in item))).toBe(true);
  });
  it('refuses works that pin or impersonate the built-in blank Hyper id (FB-052)',()=>{
    const catalog=toCatalog(samplePack());
    // 内置空白 Hyper 只在按席位下发的视图与结算里现取，作品目录里从来没有这件东西。
    expect(catalog.cards[BLANK_HYPER_ID]).toBeUndefined();
    // 「给予卡片」这类语句里的卡片 ID 字段走的是同一条 ID 校验：`__` 开头是引擎保留段，保存时就进不来
    // （比「引用了不存在的卡片」更早一层，作者连写死的机会都没有；运行时兜底见 tests/engine.test.ts）。
    const pack=structuredClone(samplePack());
    const giver=pack.definitions.find(d=>d.kind==='card')! as CardDefinition;
    giver.effectGraph=undefined;
    giver.scripts=[{event:'onPlay',id:'pin-blank',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:BLANK_HYPER_ID}]} as never];
    expect(()=>validatePack(pack)).toThrow(/由引擎保留/);
    // 也不能造一件 ID 撞车的作品：`__` 开头本来就是引擎保留段。
    const clash=structuredClone(samplePack());
    clash.definitions.push({...clash.definitions.find(d=>d.kind==='card')!, id:BLANK_HYPER_ID, name:'我自己也叫空白'} as CardDefinition);
    expect(()=>validatePack(clash)).toThrow(/由引擎保留/);
    // 空白 Hyper 不进作品库、不进导出：内容包里没有它，四个版本号与 `.ojpack` 格式都不用动。
    expect(definitions(catalog).some(definition=>definition.id===BLANK_HYPER_ID)).toBe(false);
    expect(decodePack(encodePack(samplePack())).definitions.some(definition=>definition.id===BLANK_HYPER_ID)).toBe(false);
  });

  it('keeps the starter flag on round trip and refuses starter-and-Hyper at once (DEV-205)', () => {
    const pack = structuredClone(samplePack());
    // 示例里那张起步卡照常过校验、原样带回（可选字段，旧包没有它也不判死）。
    const starter = pack.definitions.find(d => d.id === 'seed-starter') as CardDefinition;
    expect(starter.starter).toBe(true);
    expect(starter.hyper).toBe(false);
    const validated = validatePack(pack);
    expect((validated.definitions.find(d => d.id === 'seed-starter') as CardDefinition).starter).toBe(true);
    // 旧作品没有这个字段：校验照过、也不被补写出来。
    const legacy = structuredClone(samplePack());
    (legacy.definitions as CardDefinition[]).forEach(item => { if (item.kind === 'card') delete item.starter; });
    expect(validatePack(legacy).definitions.every(item => item.kind !== 'card' || !('starter' in item))).toBe(true);
    // 起步卡与 Hyper 卡互斥：两者同时为真当场拒（工坊那两颗勾选框是联动的，这里兜住手写的包）。
    const both = structuredClone(samplePack());
    (both.definitions.find(d => d.id === 'seed-starter') as CardDefinition).hyper = true;
    expect(() => validatePack(both)).toThrow(/不能同时是 Hyper 卡与起步卡/);
    // 字节往返照旧（.ojpack 里带着这一条）。
    expect(decodePack(encodePack(pack)).definitions.find(d => d.id === 'seed-starter')).toMatchObject({ starter: true });
  });

  it('keeps optional work tags on round trip and accepts works without them (FB-019)',()=>{
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(d=>d.kind==='card')! as CardDefinition;
    card.tags=['近战','范围','标签二'];
    const validated=validatePack(pack);
    expect((validated.definitions.find(d=>d.id===card.id) as CardDefinition).tags).toEqual(['近战','范围','标签二']);
    // 旧作品没有 tags 字段照常通过校验。
    const legacy=structuredClone(samplePack()); (legacy.definitions.find(d=>d.kind==='card') as CardDefinition).tags=undefined;
    expect((validatePack(legacy).definitions.find(d=>d.kind==='card') as CardDefinition).tags).toBeUndefined();
  });
  it('preserves optional flavor text in packs and stored definitions', () => {
    const pack = upgradePackGraphs(samplePack());
    const card = pack.definitions.find(d => d.kind === 'card')!;
    card.flavorText = '夜风翻过了山。\n灯仍亮着。';
    const restored = decodePack(encodePack(pack));
    const work = restored.definitions.find(d => d.id === card.id)!;
    expect(work.flavorText).toBe(card.flavorText);
    expect(upgradeStoredDefinition(JSON.parse(JSON.stringify(work)))).toMatchObject({ flavorText: card.flavorText });
    expect(restored.definitions.find(d => d.kind === 'map')?.flavorText).toBeUndefined();
  });

  it('carries the display-only name reading on every kind of work and leaves older works untouched', () => {
    // 作品名「注音」：与风味文本同一类，只在界面上显示（哪些地方显示写在 shared/types.ts 的
    // ContentBase.nameRuby）。字段挂在共用的 base 上，所以每一种作品与卡内储备都能带；
    // 旧作品没这一条照常通过校验，四个版本号一律不动。
    const pack = upgradePackGraphs(samplePack());
    for (const work of pack.definitions) work.nameRuby = 'よみの なまえ';
    const owner = pack.definitions.find(work => work.kind === 'card' && (work as CardDefinition).inlineReserves?.length) as CardDefinition;
    owner.inlineReserves![0].nameRuby = '储备よみ';
    const restored = decodePack(encodePack(pack));
    for (const work of restored.definitions) {
      expect(work.nameRuby).toBe('よみの なまえ');
      expect(upgradeStoredDefinition(JSON.parse(JSON.stringify(work)))).toMatchObject({ nameRuby: 'よみの なまえ' });
    }
    // 卡内储备随本体一起走，也带着自己那一行注音。
    expect((restored.definitions.find(work => work.id === owner.id) as CardDefinition).inlineReserves?.[0].nameRuby).toBe('储备よみ');
    // 旧作品与旧内容包没有这一条：照旧通得过校验，也不会被补写一个空串进去。
    const legacy = validatePack(structuredClone(samplePack()));
    for (const work of legacy.definitions) expect('nameRuby' in work).toBe(false);
    // 工坊把那一行清空时写的是 undefined 而不是空串，所以没碰过这条的旧作品保存之后规范哈希不变
    // （房间分享按哈希判「这件已经有了」那类比对不会被惊动，与 battleUsable 同一条口径）。
    expect(canonical({ ...legacy.definitions[0], nameRuby: undefined })).toBe(canonical(legacy.definitions[0]));
  });

  it('lets ordinary cards subscribe standard events and ignores the retired triggers field (FB-020)',()=>{
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(d=>d.kind==='card'&&(d as CardDefinition).cardType!=='gift'&&(d as CardDefinition).cardType!=='banner')! as CardDefinition;
    card.effectGraph=undefined; // validatePack 会按 effectGraph 重建 scripts，本例只想看手写 scripts 的校验口径。
    card.scripts=[...(card.scripts??[]),{event:'onDamage',id:'scar-count',body:[
      {op:'remember',scope:'card',name:'受伤次数',value:{op:'binary',operator:'+',left:{op:'memory',scope:'card',name:'受伤次数'},right:{op:'literal',value:1}}},
      {op:'setMarker',value:{op:'literal',value:'累计受伤'}},
    ]}];
    const validated=validatePack(pack);
    const saved=(validated.definitions.find(d=>d.id===card.id) as CardDefinition).scripts;
    expect(saved.some(script=>script.event==='onDamage')).toBe(true);
    // 未知事件入口仍被内容校验拒绝。
    const unknownEvent=structuredClone(validated);
    (unknownEvent.definitions.find(d=>d.id===card.id) as CardDefinition).scripts=[{event:'onBigThing',body:[{op:'log',text:'x'}]} as never];
    expect(()=>validatePack(unknownEvent)).toThrow();
    // 第四波短暂引入过的 `triggers` 简写：从未随发布包分发，导入时直接忽略、不再校验。
    const legacy=structuredClone(validated) as any;
    legacy.definitions.find((d:{id:string})=>d.id===card.id).triggers=[{event:'tookDamage',body:[{op:'draw',target:{op:'context',key:'self'},count:{op:'literal',value:1},mode:'draw'}]}];
    const migrated=validatePack(legacy) as any;
    expect(migrated.definitions.find((d:{id:string})=>d.id===card.id).triggers).toBeUndefined();
  });
  it('accepts the optional flag on a hand-written 玩家选择 statement and round trips it',()=>{
    // 「可选」的玩家选择：语句里的 optional 标记过得了内容校验，也原样往返（旧语句没有这个字段，照旧通得过）。
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(d=>d.kind==='card'&&(d as CardDefinition).cardType!=='gift'&&(d as CardDefinition).cardType!=='banner')! as CardDefinition;
    card.effectGraph=undefined;
    card.scripts=[{event:'onPlay',id:'opt-choose',body:[{op:'choose',options:{op:'list',items:[{op:'literal',value:'甲'},{op:'literal',value:'乙'}]},name:'x',label:'选一个',optional:true}]}];
    const validated=validatePack(pack);
    const saved=((validated.definitions.find(d=>d.id===card.id) as CardDefinition).scripts??[]).find(script=>script.id==='opt-choose');
    expect((saved?.body[0] as {op:string;optional?:boolean}).optional).toBe(true);
    expect(decodePack(encodePack(validated)).definitions.some(d=>d.id===card.id)).toBe(true);
  });
  it('accepts the operator expression on a hand-written 玩家选择 statement and round trips it (操作者)',()=>{
    // 真人 2026-12-15：「操作者」是语句上的可选表达式字段——过得了内容校验、原样往返；
    // 旧语句没有这个字段，照旧通得过（上一条用例就是那一档）。
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(d=>d.kind==='card'&&(d as CardDefinition).cardType!=='gift'&&(d as CardDefinition).cardType!=='banner')! as CardDefinition;
    card.effectGraph=undefined;
    card.scripts=[{event:'onPlay',id:'op-choose',body:[{op:'choose',options:{op:'list',items:[{op:'literal',value:'甲'},{op:'literal',value:'乙'}]},name:'x',label:'选一个',operator:{op:'context',key:'self'}}]}];
    const validated=validatePack(pack);
    const saved=((validated.definitions.find(d=>d.id===card.id) as CardDefinition).scripts??[]).find(script=>script.id==='op-choose');
    expect((saved?.body[0] as {op:string;operator?:{op:string}}).operator).toEqual({op:'context',key:'self'});
    expect(decodePack(encodePack(validated)).definitions.some(d=>d.id===card.id)).toBe(true);
  });
  it('accepts a hand-written 展示列表 statement and round trips it (展示列表)',()=>{
    // 「展示列表」（真人 2026-12-12）：手写语句过得了内容校验，也原样往返；选项缺了在校验这一步就被拦下。
    // DEV-212（真人 2026-12-16）：「玩家」改可选——没带 target 的语句照样过校验、照样往返（运行时默认效果拥有者）。
    const pack=structuredClone(samplePack());
    const card=pack.definitions.find(d=>d.kind==='card'&&(d as CardDefinition).cardType!=='gift'&&(d as CardDefinition).cardType!=='banner')! as CardDefinition;
    card.effectGraph=undefined;
    card.scripts=[{event:'onPlay',id:'dl-list',body:[{op:'displayList',options:{op:'list',items:[{op:'literal',value:'甲'},{op:'literal',value:'乙'}]},target:{op:'context',key:'self'},label:'看看'}]}];
    const validated=validatePack(pack);
    const saved=((validated.definitions.find(d=>d.id===card.id) as CardDefinition).scripts??[]).find(script=>script.id==='dl-list');
    expect((saved?.body[0] as {op:string}).op).toBe('displayList');
    expect(decodePack(encodePack(validated)).definitions.some(d=>d.id===card.id)).toBe(true);
    const missing=structuredClone(pack);
    const target=(missing.definitions.find(d=>d.id===card.id) as CardDefinition).scripts![0].body[0] as {op:string;target?:unknown};
    delete target.target;
    const validatedMissing=validatePack(missing);
    expect(decodePack(encodePack(validatedMissing)).definitions.some(d=>d.id===card.id)).toBe(true);
  });
  it('upgrades the legacy evade spelling and the missing hand cap before validating',()=>{
    const pack=structuredClone(samplePack());
    const hero=pack.definitions.find(d=>d.kind==='character'&&d.role==='player')! as unknown as Record<string,unknown>;
    hero.eva=2; delete hero.evd; delete hero.handKeep;
    const validated=validatePack(pack);
    const upgraded=validated.definitions.find(d=>d.kind==='character'&&d.role==='player')! as CharacterDefinition;
    expect(upgraded.evd).toBe(2); expect(Object.hasOwn(upgraded,'eva')).toBe(false); expect(upgraded.handKeep).toBe(3);
  });
  it('renames eva in passive values, scripts, node configs and property ports, and only those places',()=>{
    const legacy={ kind:'character', id:'old', name:'旧角色', role:'player', eva:{ infinity:1 }, passive:{ eva:-1, atk:1 }, handKeep:4,
      passiveEffect:{ body:[{ op:'passiveModifier', stat:'eva', amount:{ op:'literal', value:1 } },{ op:'read', target:{ op:'context', key:'self' }, stat:'atk' }] },
      effectGraph:{ version:2, graphs:[{ id:'g', kind:'passive', nodes:[
        { id:'n1', type:'action:passiveModifier', position:{ x:0, y:0 }, config:{ stat:'eva' }, values:{} },
        { id:'n2', type:'properties', position:{ x:0, y:0 }, config:{}, values:{} },
        { id:'n3', type:'kit:sortProperty', position:{ x:0, y:0 }, config:{ object:'unit', property:'base_eva' }, values:{} },
        { id:'n4', type:'properties', position:{ x:0, y:0 }, config:{ recordId:'r' }, values:{ object:{ $record:'r', fields:{ eva:1 } } } },
      ], edges:[
        { id:'e1', source:'n2', sourcePort:'eva', target:'n1', targetPort:'amount', kind:'data' },
        { id:'e2', source:'n4', sourcePort:'eva', target:'n3', targetPort:'list', kind:'data' },
      ], inputs:[], outputs:[] }], variables:[{ id:'v', name:'eva', type:{ kind:'finite' }, scope:'local', default:0 }], records:[] },
    } as unknown as Definition;
    const upgraded=upgradeLegacyStats(legacy) as unknown as Record<string, any>;
    expect(upgraded.evd).toEqual({ infinity:1 }); expect(Object.hasOwn(upgraded,'eva')).toBe(false);
    expect(upgraded.passive).toEqual({ evd:-1, atk:1 }); expect(upgraded.handKeep).toBe(4);
    expect(upgraded.passiveEffect.body[0].stat).toBe('evd'); expect(upgraded.passiveEffect.body[1].stat).toBe('atk');
    const graph=upgraded.effectGraph.graphs[0];
    expect(graph.nodes[0].config.stat).toBe('evd'); expect(graph.nodes[2].config.property).toBe('base_evd');
    expect(graph.edges[0].sourcePort).toBe('evd');
    // 结构字段与变量名是作者的自定义标识，不参与属性名升级。
    expect(graph.edges[1].sourcePort).toBe('eva'); expect(graph.nodes[3].values.object.fields.eva).toBe(1);
    expect(upgraded.effectGraph.variables[0].name).toBe('eva');
  });
  it('round trips the entire editable sample as a small compressed pack',()=>{const pack=upgradePackGraphs(samplePack());const encoded=encodePack(pack);expect(encoded.length).toBeLessThan(16000);expect(decodePack(encoded)).toEqual(pack);});
  // FB-077（真人 2026-11-13 22:14：「去掉角色的『开局星星』的属性，对应功能要由房间设置以及角色效果来实现」）：
  // 玩家角色那条在**载入时就被丢掉**（导入旧包、旧作品库、房间提案、续局读档都走 validatePack 这条路），
  // 野怪与 Boss 那份照旧留着（那一栏在它们身上改名「起始持有星星」）。旧导出 v1 / v2 仍认。
  it('drops the retired opening stars from player characters but keeps them for wild and boss (FB-077)',()=>{
    const pack=structuredClone(samplePack());
    const player=pack.definitions.find(d=>d.kind==='character'&&d.role==='player') as CharacterDefinition;
    const wild=pack.definitions.find(d=>d.kind==='character'&&d.role==='wild') as CharacterDefinition;
    player.stars=5; wild.stars=7;
    // 导入侧那份只读检查给一句话用（真人的口径是「旧字段自动丢弃（导入提示里写一句）」）。
    expect(droppedPlayerStartStars(pack)).toEqual([player.name]);
    const validated=validatePack(pack);
    const after=validated.definitions.find(d=>d.id===player.id) as CharacterDefinition;
    expect('stars' in after).toBe(false);
    expect((validated.definitions.find(d=>d.id===wild.id) as CharacterDefinition).stars).toBe(7);
    // 丢掉之后仍然是合法作品，能进目录也能开局（开局几颗星改由 FB-076 那份「对局设置」给）。
    expect(()=>toCatalog(validated)).not.toThrow();
    expect(validated.version).toBe(CONTENT_VERSION);
    expect(validatePack({ ...pack, version: 1 }).version).toBe(CONTENT_VERSION);
  });
  it('hashes content independently of object key order and changes with its scripts',async()=>{const a=samplePack().definitions[0];const b=Object.fromEntries(Object.entries(a).reverse()) as typeof a;expect(await contentHash(a)).toBe(await contentHash(b));b.name+='!';expect(await contentHash(a)).not.toBe(await contentHash(b));});
  it('rejects missing routes, isolated spawns and duplicate IDs',()=>{
    const pack=samplePack();const map=pack.definitions.find(d=>d.kind==='map') as MapDefinition;map.panels[0].exits=['missing'];expect(()=>validatePack(pack)).toThrow(/路线/);
    map.panels[0].exits=['p0'];expect(()=>validatePack(pack)).toThrow(/无法到达/);
    map.panels[0].exits=['p1'];map.panels[1].id='p0';expect(()=>validatePack(pack)).toThrow(/重复/);
  });
  it('round trips optional map layout and rejects bounds that exclude existing panels', () => {
    const pack = samplePack();
    const map = pack.definitions.find((item): item is MapDefinition => item.kind === 'map')!;
    expect(map.titlePosition).toBeUndefined();
    expect(map.placementBounds).toBeUndefined();
    map.titlePosition = { x: 900, y: 50 };
    map.placementBounds = { left: 95, top: 85, right: 805, bottom: 675 };
    const restored = decodePack(encodePack(pack)).definitions.find((item): item is MapDefinition => item.kind === 'map')!;
    expect(restored.titlePosition).toEqual(map.titlePosition);
    expect(restored.placementBounds).toEqual(map.placementBounds);
    map.placementBounds.right = 800;
    expect(() => validatePack(pack)).toThrow(/在边界外/);
    map.placementBounds.right = 95;
    expect(() => validatePack(pack)).toThrow(/左边界必须小于右边界/);
  });
  it('rejects arbitrary executable code, nonfinite stats, unknown operations and reserved keys',()=>{
    const pack=samplePack();const card=pack.definitions[0];delete card.effectGraph;card.scripts=[{event:'onPlay',body:[{op:'eval',code:'process.exit()'} as never]}];expect(()=>validatePack(pack)).toThrow();
    const bad=JSON.parse('{"__proto__":{"polluted":true}}');expect(()=>validatePack(bad)).toThrow(/无效字段/);expect(({} as Record<string,unknown>).polluted).toBeUndefined();
    const next=samplePack();(next.definitions[0] as unknown as {cost:number}).cost=Infinity;expect(()=>validatePack(next)).toThrow();
  });
  it('rejects references that cannot be resolved by the merged room content',()=>{const pack=samplePack();const character=pack.definitions.find(d=>d.kind==='character'&&d.role==='player')!;if(character.kind==='character')character.hyperId='missing';expect(()=>mergePack(toCatalog(samplePack()),pack)).toThrow(/Hyper 卡/);});
  it('rejects oversized archives and deep expression structures before interpreting',()=>{
    expect(()=>decodePack(new Uint8Array(8*1024*1024+1))).toThrow(/8 MiB/);
    const pack=samplePack();let nested:unknown={op:'literal',value:1};for(let i=0;i<70;i++)nested={op:'not',value:nested};pack.definitions[0].scripts=[{event:'onPlay',body:[{op:'set',name:'x',value:nested as never}]}];expect(()=>validatePack(pack)).toThrow(/过深/);
  });
  it('rejects image URL scripts and invalid or oversized WebP payloads',()=>{const pack=samplePack();pack.definitions[0].image='javascript:alert(1)';expect(()=>validatePack(pack)).toThrow(/WebP/);pack.definitions[0].image='data:image/webp;base64,AAAA';expect(()=>validatePack(pack)).toThrow(/WebP/);});
});
describe('content links into other definitions',()=>{
  it('parses link markup for every kind of work without touching other brackets',()=>{
    const parts=authoredContentLinks('参阅[外部说明](reserve:link-external)与[目标卡](card:link-target)，还有[队友](character:link-hero)、[场地](map:link-board)，[普通文字]保留。');
    expect(parts.filter(part=>typeof part!=='string')).toEqual([
      {label:'外部说明',kind:'reserve',id:'link-external'},
      {label:'目标卡',kind:'card',id:'link-target'},
      {label:'队友',kind:'character',id:'link-hero'},
      {label:'场地',kind:'map',id:'link-board'},
    ]);
    expect(authoredContentLinks('示例[方括号]文本（reserve:not-markup）').every(part=>typeof part==='string')).toBe(true);
    expect(authoredContentLinks('未支持的对象类型[标注](thing:link-x)').every(part=>typeof part==='string')).toBe(true);
  });
  it('collects references from authored text, legacy scripts and the whole graph document',()=>{
    const into=emptyContentReferences();
    const definition={kind:'card',id:'c',name:'c',author:'',revision:1,description:'见[卡](card:other-card)与[同伴](character:described-character)。',cardType:'boost',cost:0,level:1,maxCopies:1,hyper:false,
      scripts:[{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'given-card'},{op:'grantReserve',target:{op:'context',key:'self'},duration:{op:'literal',value:1},layers:{op:'literal',value:1},reserveId:'given-reserve'}]}],
      effectGraph:{version:2,graphs:[{id:'g',name:'g',kind:'event',hook:'onPlay',nodes:[
        {id:'n1',type:'action:giveCard',position:{x:0,y:0},config:{},values:{definition:{$ref:'cardDefinition',id:'graph-card'}}},
        {id:'n2',type:'legacy:read',position:{x:0,y:0},config:{reserveId:'legacy-reserve'},values:{}},
        {id:'n3',type:'lookup',position:{x:0,y:0},config:{object:'cardDefinition'},values:{id:'found-card'}},
        {id:'n4',type:'lookup',position:{x:0,y:0},config:{object:'character'},values:{id:'found-character'}},
        {id:'n5',type:'action:giveCard',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'runtime-player'},hero:{$ref:'character',id:'graph-character'},board:{$ref:'map',id:'graph-map'}}},
      ],edges:[],inputs:[],outputs:[]}],variables:[{id:'v',name:'v',type:{kind:'text'},scope:'local',default:'{$ref:cardDefinition,id:nope}'}],records:[]}} as unknown as Definition;
    collectDefinitionReferences(definition,into);
    expect([...into.card].sort()).toEqual(['found-card','given-card','graph-card','other-card']);
    expect([...into.reserve].sort()).toEqual(['given-reserve','legacy-reserve']);
    expect([...into.character].sort()).toEqual(['described-character','found-character','graph-character']);
    expect([...into.map].sort()).toEqual(['graph-map']);
  });
  it('collects the works a map or character pins outside the effect layer',()=>{
    const into=emptyContentReferences();
    const map={kind:'map',id:'m',name:'m',author:'',revision:1,description:'',panels:[],spawns:{},wildIds:['map-wild-b','map-wild-a'],bossId:'map-boss',events:[],mineCardId:'map-mine',sporeCardIds:['map-spore'],scripts:[]} as unknown as Definition;
    collectDefinitionReferences(map,into);
    expect([...into.character].sort()).toEqual(['map-boss','map-wild-a','map-wild-b']);
    expect([...into.card].sort()).toEqual(['map-mine','map-spore']);
    const hero={kind:'character',id:'h',name:'h',author:'',revision:1,description:'',role:'player',hp:1,handKeep:3,atk:0,def:0,evd:0,rec:0,stars:0,hyperId:'hyper-card',scripts:[]} as unknown as Definition;
    collectDefinitionReferences(hero,into);
    expect([...into.card].sort()).toEqual(['hyper-card','map-mine','map-spore']);
  });
  it('renders fixed constants of every kind in generated graph text as link markup',()=>{
    const document={version:2,graphs:[{id:'g',name:'g',kind:'event',hook:'onPlay',nodes:[
      {id:'e',type:'entry',position:{x:0,y:0},config:{},values:{}},
      {id:'give',type:'action:giveCard',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'cardDefinition',id:'link-target'}}},
      {id:'grant',type:'action:grantReserve',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'reserveDefinition',id:'link-external'},duration:1,layers:1}},
      {id:'hero',type:'action:giveCard',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'character',id:'link-hero'}}},
      {id:'board',type:'action:giveCard',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'map',id:'link-board'}}},
    ],edges:[
      {id:'x',source:'e',sourcePort:'next',target:'give',targetPort:'in',kind:'exec'},
      {id:'y',source:'give',sourcePort:'next',target:'grant',targetPort:'in',kind:'exec'},
      {id:'z',source:'grant',sourcePort:'next',target:'hero',targetPort:'in',kind:'exec'},
      {id:'w',source:'hero',sourcePort:'next',target:'board',targetPort:'in',kind:'exec'},
    ],inputs:[],outputs:[]}],variables:[],records:[]} as EffectGraphDocument;
    const rendered=graphEffectText(document,'g');
    expect(rendered).toContain('[link-target](card:link-target)');
    expect(rendered).toContain('[link-external](reserve:link-external)');
    expect(rendered).toContain('[link-hero](character:link-hero)');
    expect(rendered).toContain('[link-board](map:link-board)');
    // Runtime instance references are not works, so they stay plain text.
    expect(rendered).not.toContain('(player:p1)');
    const parts=effectTextParts([{event:'onPlay',body:[{op:'graph',graphId:'g'}]}],'boost',undefined,document);
    expect(parts.some(part=>typeof part!=='string'&&part.kind==='card'&&part.id==='link-target')).toBe(true);
    expect(parts.some(part=>typeof part!=='string'&&part.kind==='reserve'&&part.id==='link-external')).toBe(true);
    expect(parts.some(part=>typeof part!=='string'&&part.kind==='character'&&part.id==='link-hero')).toBe(true);
  });
  // FB-055：图里有没配好的变量节点时，生成效果文本不能抛错——工坊「作品属性」页与明细弹窗都走这条路，
  // 抛错会让 React 把整页卸掉（真人 2026-11-12 04:14 的「作品编辑偶发白屏」）。
  it('renders unconfigured or dangling variable nodes in generated graph text instead of throwing (FB-055)',()=>{
    const build=(variableId:string,withEdge:boolean)=>{
      const graph={id:'g',name:'g',kind:'event',hook:'onPlay',nodes:[
        {id:'e',type:'entry',position:{x:0,y:0},config:{},values:{}},
        {id:'heal',type:'action:heal',position:{x:300,y:0},config:{},values:{amount:1}},
        {id:'read',type:'variable',position:{x:300,y:200},config:{variableId},values:{}},
      ],edges:[
        {id:'x',source:'e',sourcePort:'next',target:'heal',targetPort:'in',kind:'exec'},
        {id:'y',source:'e',sourcePort:'self',target:'heal',targetPort:'target',kind:'data'},
        ...(withEdge?[{id:'z',source:'read',sourcePort:'value',target:'heal',targetPort:'amount',kind:'data' as const}]:[]),
      ],inputs:[],outputs:[]} ;
      return {version:2,graphs:[graph],variables:[],records:[]} as EffectGraphDocument;
    };
    const card={kind:'card',id:'fb055',name:'fb055',author:'',revision:1,description:'',cardType:'boost',cost:1,level:1,maxCopies:1,hyper:false,scripts:[]} as unknown as Definition;
    for(const [variableId,withEdge] of [['',true],['gone-variable',true],['',false],['gone-variable',false]] as [string,boolean][]){
      const document=build(variableId,withEdge);
      const compiled=compileEffectGraph(document,card);
      // 编译侧：连着执行线的没选变量节点报错；挂在半空的也照样生成 graph 语句——预览正是拿着它崩的。
      expect(compiled.scripts.some(script=>script.body.some(node=>node.op==='graph'))).toBe(true);
      if(withEdge)expect(compiled.diagnostics.some(item=>item.severity==='error'&&/变量/.test(item.message))).toBe(true);
      const text=graphEffectText(document,'g');
      // 挂进执行链 / 当作输入用的变量节点没选变量时，这一行写成占位话术而不是抛错。
      if(withEdge){
        expect(text).toContain('（变量未选择）');
        const parts=effectTextParts(compiled.scripts,'boost',undefined,document);
        expect(parts.some(part=>typeof part==='string'&&part.includes('变量未选择'))).toBe(true);
      }else expect(text).toContain('治疗');
    }
  });
  it('keeps legacy giveCard script text as a resolvable card link',()=>{
    const parts=effectTextParts([{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'legacy-target'}]}],'boost');
    expect(parts.some(part=>typeof part!=='string'&&part.kind==='card'&&part.id==='legacy-target')).toBe(true);
    expect(effectTextParts([{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'legacy-target'}]}],'boost').map(part=>typeof part==='string'?part:part.label).join('')).toContain('legacy-target');
  });
  // FB-054：角色也能拥有卡内储备——数据面、引用面与存档面都与卡片同一条口径。
  it('lets characters carry inline reserves, with the owning work still the only granter',()=>{
    const pack=structuredClone(samplePack());
    const hero=pack.definitions.find(d=>d.kind==='character'&&d.role==='player')! as CharacterDefinition;
    const rage={ id:'hero-rage', kind:'reserve', name:'角色狂暴', description:'', author:'', revision:1, stacking:'cross', unit:'chapter',
      scripts:[{event:'turnStart',turnScope:'self',body:[{op:'log',text:'狂暴中'}]}] } as unknown as ReserveDefinition;
    hero.effectGraph=undefined;
    hero.inlineReserves=[rage];
    hero.scripts=[{event:'chapterStart',turnScope:'self',body:[{op:'grantReserve',target:{op:'context',key:'self'},reserveId:'hero-rage',duration:{op:'literal',value:1},layers:{op:'literal',value:1}}]}] as Script[];
    const validated=validatePack(pack);
    const saved=validated.definitions.find(d=>d.id===hero.id) as CharacterDefinition;
    expect(saved.inlineReserves?.[0].id).toBe('hero-rage');
    // 卡内储备随本体存，不在包里单独成项。
    expect(validated.definitions.some(d=>d.id==='hero-rage')).toBe(false);
    const catalog=toCatalog(validated);
    expect(findReserve(catalog,'hero-rage')?.name).toBe('角色狂暴');
    expect(()=>validateReferences(catalog)).not.toThrow();
    // 别的作品只能查询 / 消耗 / 结束：授予别人那份在保存这一步就该被拦下。
    const stranger={ ...(catalog.cards['seed-pocket'] as CardDefinition), scripts:[{event:'onPlay',body:[{op:'grantReserve',target:{op:'context',key:'self'},reserveId:'hero-rage',duration:{op:'literal',value:1},layers:{op:'literal',value:1}}]}] as Script[] };
    expect(()=>validateReferences({ ...catalog, cards:{ ...catalog.cards, 'seed-pocket': stranger } })).toThrow(/hero-rage/);
    // 作品 ID 仍然全局唯一：角色的卡内储备撞上现有作品同样报。
    const clash=structuredClone(validated) as any;
    clash.definitions.find((d:{id:string})=>d.id===hero.id).inlineReserves[0].id='seed-pocket';
    expect(()=>validatePack(clash)).toThrow();
    // 续局与房间快照那条路：内层储备里的旧 scripts 形状不因严格校验判死（与卡片 storedCardSchema 同口径）。
    const stored=structuredClone(validated) as any;
    stored.definitions.find((d:{id:string})=>d.id===hero.id).inlineReserves[0].scripts=[{event:'turnStart',body:[{op:'clearEffects',target:{op:'context',key:'self'}}]}];
    expect(()=>validatePack(stored)).toThrow();
    expect(validatePack(stored,true).definitions.some((d:{id:string})=>d.id===hero.id)).toBe(true);
    const upgraded=upgradeStoredDefinition(stored.definitions.find((d:{id:string})=>d.id===hero.id)) as CharacterDefinition;
    expect(upgraded.inlineReserves?.[0].scripts?.[0]?.body).toEqual([]);
  });
});
