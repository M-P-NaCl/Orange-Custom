import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context } from '../src/engine/helpers';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { decodePack, encodePack, validatePack } from '../src/shared/content';
import { nodeDefinition } from '../src/shared/graph/registry';
import { createGraph, createNode, type EffectGraphDocument } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { nodeConfigFields } from '../src/shared/graph/configuration';
import { recordNodeProblem } from '../src/shared/graph/placement';
import { blocksChoice, isPresentationEvent } from '../src/components/presentationQueue';
import { CUSTOM_EFFECT_LIMITS, cutAtRuleBoundary, cutAtTagBoundary, runCustomScript, sanitizeSvgMarkup, scopeCss, validateCustomScript, type CustomScriptContext, type CustomScriptWorld } from '../src/shared/customEffectRuntime';
import { buildCustomEffectAiDocument, parseCustomEffectResponse } from '../src/shared/customEffectAi';
import { CONTENT_VERSION, type CardDefinition, type GameState, type PlayerSetup, type Statement } from '../src/shared/types';

/**
 * DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
 * 一条特效含数个段按偏移排先后」）：「自定义特效」节点（action:customEffect）的判据——这份钉的就是它
 * 「参数化＋脚本决定时间线＋进队列并等待」的那几条：脚本夹取与退让不抛错、steps 逐段夹取、
 * CSS 作用域与 markup 清洗、引擎把脚本跑完再下发解析好的 steps、端口随参数数量变、只读记录图放行、内容包往返。
 * 画法与 keyframes 在 components/Board.tsx／game-presentation.css，那边由浏览器分组钉。
 */

function game(count = 2) {
  const catalog = toCatalog(samplePack());
  const seats: PlayerSetup[] = Array.from({ length: count }, (_, i) => ({ id: `u${i}`, name: `玩家${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }));
  return createGame(catalog, 'seed-orbit', seats, 42);
}
function card(s: GameState, body: Statement[], triggerRecord = false) {
  s.catalog.cards['test-effect'] = { ...s.catalog.cards['seed-pocket'], id: 'test-effect', name: '测试特效卡', cost: 3, scripts: [{ event: 'onPlay', body }] };
  return { sourceId: 'test-effect', hook: 'onPlay' as const, context: { ...context(s, s.players[0].id), ...(triggerRecord ? { triggerRecord: true } : {}) } };
}
const gameSnapshot = (over: Partial<CustomScriptContext['game']> = {}): CustomScriptContext['game'] => ({ chapter: 1, turn: 0, players: [{ id: 'u0', seat: 1, hp: 20, maxHp: 20, ko: false, name: '玩家0' }, { id: 'u1', seat: 2, hp: 20, maxHp: 20, ko: false, name: '玩家1' }], ...over });
const ctx = (over: Partial<CustomScriptContext> = {}): CustomScriptContext => ({ seq: 1, self: 'u0', params: [], game: gameSnapshot(), ...over });
/** 预览／单测用的世界桩：seatColor／point／name 按 id 给假值（引擎那边读真状态）。 */
const world: CustomScriptWorld = {
  seatColor: value => (typeof value === 'string' && value === 'u0' ? '#d9a13a' : undefined),
  point: value => (typeof value === 'string' && value === 'p1' ? { x: 120, y: 340 } : null),
  name: value => (typeof value === 'string' && value === 'u0' ? '玩家0' : undefined),
};

describe('DEV-228 重设计 自定义特效：受限运行时', () => {
  it('脚本校验：空脚本合法、语法错当场点名', () => {
    expect(validateCustomScript('')).toBeUndefined();
    expect(validateCustomScript('   ')).toBeUndefined();
    expect(validateCustomScript('return { durationMs: 900 };')).toBeUndefined();
    expect(validateCustomScript('return { durationMs: 900')).toBeTruthy();
  });

  it('duration 夹 [200, 5000]、缺省 1200；一段都没给＝steps 缺省（引擎兜底）', () => {
    expect(runCustomScript('', ctx(), 1)).toEqual({ durationMs: CUSTOM_EFFECT_LIMITS.durationDefault });
    expect(runCustomScript('return { durationMs: 900 };', ctx(), 1).durationMs).toBe(900);
    expect(runCustomScript('return { durationMs: 5 };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationMin);
    expect(runCustomScript('return { durationMs: 99999 };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationMax);
    expect(runCustomScript('return { durationMs: "x" };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    expect(runCustomScript('return { durationMs: 500 };', ctx(), 1).steps).toBeUndefined();
  });

  it('steps 逐段夹取：delayMs∈[0,5000]、段时长不超过整条、scope 落 board／fullscreen、markup 截断、color 收字符串', () => {
    // markup 要堆到新上限（markupMax 200000）之上才测得到截断：30000 个 <rect/> ≈21 万字符。
    const result = runCustomScript('return { durationMs: 900, steps: [{ delayMs: -5, durationMs: 99999, scope: "meteor", markup: "' + '<rect/>'.repeat(30000) + '", color: "  #abc  " }] };', ctx(), 1);
    const step = result.steps![0];
    expect(step.delayMs).toBe(0);
    expect(step.durationMs).toBeLessThanOrEqual(900);
    expect(step.scope).toBe('board');
    expect(step.markup!.length).toBeLessThanOrEqual(CUSTOM_EFFECT_LIMITS.markupMax);
    expect(step.markup!.endsWith('>'), 'markup 截断该落在完整标签边界').toBe(true);
    expect(step.color).toBe('#abc');
    // 段数超过 stepMax 截断。
    const many = runCustomScript(`return { durationMs: 900, steps: [${Array.from({ length: CUSTOM_EFFECT_LIMITS.stepMax + 5 }, (_, i) => `{ delayMs: ${i} }`).join(',')}] };`, ctx(), 1);
    expect(many.steps).toHaveLength(CUSTOM_EFFECT_LIMITS.stepMax);
  });

  it('段 css 超上限按规则边界截断：不留半条规则（Board 接在后面的段级兜底不被吞）、一条完整规则都放不下时给空', () => {
    // DEV-228（真人 2026-12-22「AI 生成特效时经常会出现动效缺失」）：AI 密集生成的段 css 常超上限——
    // 旧的裸 slice 会拦腰截在规则中间，悬空的半条规则把 Board 紧跟其后的兜底（reveal／段内 animation-delay／
    // transform-box／fill）整个吞掉。现在切在最后一个完整规则处。
    // 规则要堆到新上限（cssMax 400000）之上才测得到截断：6000 条 ≈48 万字符。
    const rules = Array.from({ length: 6000 }, (_, i) => `.a${i}{animation:a${i} 1s linear both}@keyframes a${i}{from{opacity:0}to{opacity:1}}`).join('');
    expect(rules.length).toBeGreaterThan(CUSTOM_EFFECT_LIMITS.cssMax);
    const result = runCustomScript(`return { durationMs: 900, steps: [{ delayMs: 0, markup: '<g/>', css: ${JSON.stringify(rules)} }] };`, ctx(), 1);
    const css = result.steps![0].css!;
    expect(css.length).toBeLessThanOrEqual(CUSTOM_EFFECT_LIMITS.cssMax);
    expect(css.endsWith('}'), 'css 截断该落在完整规则边界').toBe(true);
    expect((css.match(/\{/g) ?? []).length).toBe((css.match(/\}/g) ?? []).length); // 花括号配平
    // scopeCss 之后再接 Board 的段级兜底：整体仍然配平（浏览器不会把兜底吞进半条规则）。
    const combined = scopeCss(css, 'fx-1') + '\n.fx-1 .fx-custom, .fx-1 .fx-custom * { animation-delay: var(--fx-step-delay); }';
    expect((combined.match(/\{/g) ?? []).length).toBe((combined.match(/\}/g) ?? []).length);
    // 导出函数的边界：一条完整规则都放不下（超长单块）＝空串；没超上限原样。
    expect(cutAtRuleBoundary(`@keyframes huge{${'0%{opacity:0}'.repeat(500)}}`, 100)).toBe('');
    expect(cutAtRuleBoundary('.a{opacity:1}', 100)).toBe('.a{opacity:1}');
    expect(cutAtTagBoundary('<rect/><rect/><rect/>', 15)).toBe('<rect/><rect/>');
    expect(cutAtTagBoundary('abc', 10)).toBe('abc');
    expect(cutAtTagBoundary('<rect<rect<rect', 10)).toBe('');
  });

  it('exitOverview 只收布尔：true 透传、false／缺省／非布尔都不带', () => {
    const on = runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, exitOverview: true, camera: { shake: { amplitude: 8, cycles: 4 } } }] };', ctx(), 1);
    expect(on.steps![0].exitOverview).toBe(true);
    expect(runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, exitOverview: false }] };', ctx(), 1).steps![0].exitOverview).toBeUndefined();
    expect(runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0 }] };', ctx(), 1).steps![0].exitOverview).toBeUndefined();
    expect(runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, exitOverview: "yes" }] };', ctx(), 1).steps![0].exitOverview).toBeUndefined();
  });

  it('镜头段逐项夹取：振幅≤40、次数 1–8、缩放≤4、停留占比≤0.6；非法 camera 不带', () => {
    const result = runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, camera: { shake: { amplitude: 100, cycles: 99 }, glide: { zoom: 10, holdShare: 0.9 } } }] };', ctx(), 1);
    const camera = result.steps![0].camera!;
    expect(camera.shake).toEqual({ amplitude: CUSTOM_EFFECT_LIMITS.shakeMax, cycles: CUSTOM_EFFECT_LIMITS.cyclesMax });
    expect(camera.glide).toMatchObject({ zoom: CUSTOM_EFFECT_LIMITS.zoomMax, holdShare: CUSTOM_EFFECT_LIMITS.holdMax });
    expect(runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, camera: { nope: 1 } }] };', ctx(), 1).steps![0].camera).toBeUndefined();
    expect(runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, camera: "shake" }] };', ctx(), 1).steps![0].camera).toBeUndefined();
  });

  it('at 收有限数值与字符串：x／y 取整、unit／panel 收 id', () => {
    const result = runCustomScript('return { durationMs: 900, steps: [{ delayMs: 0, at: { x: 100.456, y: -2.5, unit: "u0", panel: "p1" } }] };', ctx(), 1);
    expect(result.steps![0].at).toEqual({ unit: 'u0', panel: 'p1', x: 100.46, y: -2.5 });
  });

  it('抛错／返回非对象退让成缺省时长＋error，不打断这条效果', () => {
    const thrown = runCustomScript('throw new Error("boom");', ctx(), 1);
    expect(thrown.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    expect(thrown.error).toContain('boom');
    const notObject = runCustomScript('return 42;', ctx(), 1);
    expect(notObject.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    expect(notObject.error).toBeTruthy();
  });

  it('沙箱：window/document/globalThis/fetch/setTimeout 拿不到；ctx.params／ctx.game 与 helpers 是真的', () => {
    const result = runCustomScript('return { durationMs: 500, steps: [{ delayMs: 0, markup: `${typeof window}${typeof document}${typeof globalThis}${typeof fetch}${typeof setTimeout}|${ctx.params.join(",")}|${ctx.game.players.length}` }] };', ctx({ params: ['a', 'b'] }), 1);
    expect(result.steps![0].markup).toBe(`${'undefined'.repeat(5)}|a,b|2`);
  });

  it('helpers：seatColor／point／name 走注入的世界；color(tone) 查七档表；rand 走种子流', () => {
    const result = runCustomScript('return { durationMs: 500, steps: [{ delayMs: 0, markup: String(helpers.seatColor("u0")) + JSON.stringify(helpers.point("p1")) + String(helpers.name("u0")) + helpers.color("gold") }] };', ctx(), 1, world);
    expect(result.steps![0].markup).toContain('#d9a13a');
    expect(result.steps![0].markup).toContain('{"x":120,"y":340}');
    expect(result.steps![0].markup).toContain('玩家0');
    expect(result.error).toBeUndefined();
    const script = 'return { durationMs: 500, steps: [{ delayMs: 0, markup: String([helpers.round(1.23456), helpers.clamp(9, 0, 5), helpers.lerp(0, 10, 0.5), helpers.pick(["a","b","c"])]) }] };';
    const first = runCustomScript(script, ctx(), 7), second = runCustomScript(script, ctx(), 7);
    expect(first.steps![0].markup).toBe(second.steps![0].markup);
    expect(first.steps![0].markup).toContain('1.23');
    expect(first.steps![0].markup).toContain('5'); // clamp(9,0,5)＝5
    expect(first.steps![0].markup).toContain('5'); // lerp(0,10,0.5)＝5
  });

  it('rand 走种子流：同种子同序列、值落 [0,1)', () => {
    const script = 'const out = []; for (let i = 0; i < 8; i++) out.push(helpers.rand()); return { durationMs: 500, steps: [{ delayMs: 0, markup: out.join(",") }] };';
    const a = runCustomScript(script, ctx(), 42), b = runCustomScript(script, ctx(), 42), c = runCustomScript(script, ctx(), 43);
    expect(a.steps![0].markup).toBe(b.steps![0].markup);
    expect(a.steps![0].markup).not.toBe(c.steps![0].markup);
    for (const value of a.steps![0].markup!.split(',').map(Number)) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThan(1); }
  });

  it('scopeCss：选择器加根类前缀、@keyframes 改名连引用一起改、@media 递归、关键帧选择器不动', () => {
    const scoped = scopeCss('.spark { fill: red; } .a, .b { opacity: 1; } @keyframes spin { from { transform: scale(0); } 50% { opacity: .5; } to { transform: scale(1); } } .spin { animation: spin 1s linear; } @media (max-width: 680px) { .spark { fill: blue; } }', 'fx-12');
    expect(scoped).toContain('.fx-12 .spark { fill: red; }');
    expect(scoped).toContain('.fx-12 .a');
    expect(scoped).toContain('.fx-12 .b');
    expect(scoped).toContain('@keyframes fx-12-spin');
    expect(scoped).toContain('animation: fx-12-spin 1s linear');
    expect(scoped).not.toContain('animation: spin 1s');
    expect(scoped).toContain('from { transform: scale(0); }');
    expect(scoped).toContain('to { transform: scale(1); }');
    expect(scoped).toContain('@media (max-width: 680px)');
    expect(scoped).toContain('.fx-12 .spark { fill: blue; }');
    expect(scopeCss('', 'fx-1')).toBe('');
    // 多 keyframes：合并正则把每条引用都改到（旧写法逐名循环是 O(keyframes × 声明数) 平方——
    // cssMax 提到 400000 后一段几千条 keyframes 会超时，这条钉住修复）。
    const multi = scopeCss('@keyframes spin { to { opacity: 0; } } @keyframes fly { to { transform: translate(1px); } } .a { animation: spin 1s; } .b { animation: fly 2s; }', 'fx-9');
    expect(multi).toContain('@keyframes fx-9-spin');
    expect(multi).toContain('@keyframes fx-9-fly');
    expect(multi).toContain('animation: fx-9-spin 1s');
    expect(multi).toContain('animation: fx-9-fly 2s');
    expect(multi).not.toContain('animation: spin');
    expect(multi).not.toContain('animation: fly');
  });

  it('sanitizeSvgMarkup：剔 script/style/foreignObject、on* 属性与外链 href，留 data: 与 #', () => {
    const cleaned = sanitizeSvgMarkup('<g><script>bad()</script><style>.x{}</style><foreignObject><div/></foreignObject><circle r="2" onclick="go()"/><image href="https://x/y.png"/><image href="data:image/png;base64,AA"/><use href="#sym"/></g>');
    expect(cleaned).not.toContain('<script');
    expect(cleaned).not.toContain('<style');
    expect(cleaned).not.toContain('foreignObject');
    expect(cleaned).not.toContain('onclick');
    expect(cleaned).not.toContain('https://x/y.png');
    expect(cleaned).toContain('data:image/png');
    expect(cleaned).toContain('href="#sym"');
    expect(cleaned).toContain('<circle r="2"');
    // DEV-235：作者内嵌 `<svg preserveAspectRatio="none">` 是全屏拉伸的头号来源——清洗改成 slice（罩满、不拉伸）。
    expect(sanitizeSvgMarkup('<svg width="100%" height="100%" viewBox="0 0 1000 600" preserveAspectRatio="none"><circle cx="500" cy="300" r="100"/></svg>'))
      .toContain('preserveAspectRatio="xMidYMid slice"');
    expect(sanitizeSvgMarkup("<svg preserveAspectRatio='none'><circle/></svg>")).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(sanitizeSvgMarkup('<svg preserveAspectRatio="xMidYMid meet"><circle/></svg>')).toContain('preserveAspectRatio="xMidYMid meet"');
  });
});

describe('DEV-228 重设计 自定义特效：AI 编写（需求文档＋回复 JSON 直接填入）', () => {
  it('文档带需求、当前配置与契约关键词（参数／时间线／席位色／对局），并写明回复一个 JSON 对象', () => {
    const document = buildCustomEffectAiDocument({ requirement: '落点炸开一圈金色光环', paramCount: 2, css: '.a{}', markup: '<g/>', script: 'return {};' });
    expect(document).toContain('落点炸开一圈金色光环');
    expect(document).toContain('自定义特效');
    expect(document).toContain('ctx');
    expect(document).toContain('helpers');
    expect(document).toContain('durationMs');
    expect(document).toContain('steps');
    expect(document).toContain('delayMs');
    expect(document).toContain('seatColor'); // 席位色信息（真人追记）
    expect(document).toContain('ctx.game'); // 对局输入（真人追记）
    expect(document).toContain('CSS 代码框现状');
    expect(document).toContain('.a{}');
    expect(document).toContain('只返回一个 JSON 对象');
    expect(document).toContain('直接填入节点的全部字段');
    expect(document).toContain('每个特效体都能控动画'); // 动画能力（真人 2026-12-22「每个特效体都要能控制动画：颜色/透明度/位置/大小/角度、非简单直线」）
    expect(document).toContain('offset-path'); // 非简单直线（曲线位移）的出口
    expect(document).toContain('transform-box: fill-box'); // 形状绕自己的中心走、不绕整盘
    expect(document).toContain('落点（生成点）'); // 默认静置态＝落点（「生成点残留」的根）
    expect(document).toContain('animation-fill-mode'); // 收尾：停在末态要 forwards／both
    expect(document).toContain('forwards');
    expect(document).toContain(`最多 ${CUSTOM_EFFECT_LIMITS.stepMax} 段`); // 段数上限
    expect(document).toContain('解析优先级'); // at 落点的解析次序
    expect(document).toContain('长度上限'); // 段 css／markup 超上限被截断（「AI 生成特效动效缺失」的根）
    expect(document).toContain('共享的 `@keyframes`'); // 形状多时的省字符写法
    expect(document).toContain('--fx-dx'); // 共享 keyframes 读形状自带的内联变量
    expect(document).toContain('高恒 1000'); // DEV-235：全屏段设计空间高恒 1000、宽随比例、绝不随比例拉伸
    expect(document).toContain('xMidYMid slice'); // 内嵌 svg 罩满不拉伸（`none` 会被清洗改掉）
    for (const field of ['paramCount', 'css', 'markup', 'script']) expect(document).toContain(`\`${field}\``);
    // 需求留空也出文档（给一版完整可用的兜底）。
    expect(buildCustomEffectAiDocument({ requirement: '', paramCount: 0 })).toContain('参数数量：0');
  });

  it('回复 JSON：四个字段全收、缺省落档、围栏包着也收；取值／长度／脚本语法错都当场点名', () => {
    const full = parseCustomEffectResponse('{"paramCount":2,"css":".a{}","markup":"<g/>","script":"return { durationMs: 500 };"}');
    expect(full.error).toBeUndefined();
    expect(full.config).toEqual({ paramCount: 2, css: '.a{}', markup: '<g/>', script: 'return { durationMs: 500 };' });
    const minimal = parseCustomEffectResponse('{"css":".a{}"}');
    expect(minimal.config).toMatchObject({ paramCount: 0, markup: '', script: '' });
    expect(parseCustomEffectResponse('```json\n{"paramCount":1}\n```').config?.paramCount).toBe(1);
    expect(parseCustomEffectResponse('{"paramCount":99}').error).toBeTruthy();
    expect(parseCustomEffectResponse('{"script":"return { durationMs: 500"}').error).toContain('JS 脚本无效');
    expect(parseCustomEffectResponse('不是 JSON').error).toContain('JSON 解析失败');
    expect(parseCustomEffectResponse(`{"markup":"${'x'.repeat(CUSTOM_EFFECT_LIMITS.markupMax + 1)}"}`).error).toBeTruthy();
  });
});

describe('DEV-228 重设计 自定义特效：引擎跑一条', () => {
  it('脚本跑完才下发：cue 带解析好的 steps，进队列并压住待选择', () => {
    const s = game();
    const before = structuredClone(s.players);
    const activation = card(s, [{ op: 'customEffect', paramCount: 0, css: '.spark { fill: var(--fx-color); }', markup: '<g class="spark"/>', script: 'return { durationMs: 900, steps: [{ delayMs: 0, scope: "board", markup: \'<g class="spark" r="4"/>\', css: \'.spark { fill: var(--fx-color); }\' }] };' }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players).toEqual(before);
    const event = result.state.events.at(-1);
    expect(event?.logHidden).toBe(true);
    expect(isPresentationEvent(event!)).toBe(true);
    expect(blocksChoice(event!)).toBe(true);
    const presentation = event!.presentation!;
    expect(presentation.type).toBe('customEffect');
    expect(presentation).toMatchObject({ actor: 'u0', durationMs: 900 });
    expect(presentation.type === 'customEffect' && presentation.steps[0].markup).toContain('r="4"');
    expect(presentation.type === 'customEffect' && presentation.steps[0].css).toContain('.spark');
  });

  it('一段都没给：兜底铺一层棋盘段（节点静态代码照画）、缺省时长', () => {
    const s = game();
    const activation = card(s, [{ op: 'customEffect', paramCount: 0, css: '.a{}', markup: '<g class="a"/>', script: 'return { durationMs: 500 };' }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    const presentation = result.state.events.at(-1)!.presentation!;
    expect(presentation.type === 'customEffect' && presentation.steps).toHaveLength(1);
    expect(presentation.type === 'customEffect' && presentation.steps[0]).toMatchObject({ delayMs: 0, scope: 'board', markup: '<g class="a"/>', css: '.a{}' });
  });

  it('脚本抛错退让：兜底段照画静态代码、缺省时长、留一条错误日志，不打断这条效果', () => {
    const s = game();
    const activation = card(s, [{ op: 'customEffect', paramCount: 0, css: '.a{}', markup: '<g class="a"/>', script: 'throw new Error("boom");' }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    const presentation = result.state.events.at(-1)!.presentation!;
    expect(presentation.type === 'customEffect' && presentation.steps[0].markup).toBe('<g class="a"/>');
    expect(presentation.type === 'customEffect' && presentation.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
  });

  it('镜头段带夹好的镜头指令；复数段（棋盘＋全屏）原样下发', () => {
    const s = game();
    const camera = executeEffect(s, card(s, [{ op: 'customEffect', paramCount: 0, css: '', markup: '', script: 'return { durationMs: 800, steps: [{ delayMs: 0, camera: { shake: { amplitude: 8, cycles: 4 } } }] };' }]));
    expect(camera.trace.error).toBeUndefined();
    const cameraPresentation = camera.state.events.at(-1)!.presentation!;
    expect(cameraPresentation.type === 'customEffect' && cameraPresentation.steps[0].camera).toEqual({ shake: { amplitude: 8, cycles: 4 } });
    const mixed = executeEffect(s, card(s, [{ op: 'customEffect', paramCount: 0, css: '', markup: '', script: 'return { durationMs: 900, steps: [{ delayMs: 0, scope: "board", markup: "<g/>" }, { delayMs: 300, scope: "fullscreen", markup: "<rect/>" }] };' }]));
    const mixedPresentation = mixed.state.events.at(-1)!.presentation!;
    expect(mixedPresentation.type === 'customEffect' && mixedPresentation.steps).toHaveLength(2);
    expect(mixedPresentation.type === 'customEffect' && mixedPresentation.steps.map(step => step.scope)).toEqual(['board', 'fullscreen']);
    // exitOverview 透传进 cue 段（Board 据此退全图）。
    const exiting = executeEffect(s, card(s, [{ op: 'customEffect', paramCount: 0, css: '', markup: '', script: 'return { durationMs: 800, steps: [{ delayMs: 0, exitOverview: true, camera: { glide: { zoom: 2, holdShare: 0.3 } } }] };' }]));
    const exitingPresentation = exiting.state.events.at(-1)!.presentation!;
    expect(exitingPresentation.type === 'customEffect' && exitingPresentation.steps[0].exitOverview).toBe(true);
  });

  it('只读记录图里也放行（与 showEffect／notice 同档）', () => {
    const s = game();
    const result = executeEffect(s, card(s, [{ op: 'customEffect', paramCount: 0, css: '', markup: '', script: '' }], true));
    expect(result.trace.error).toBeUndefined();
    expect(result.state.events.at(-1)!.presentation?.type).toBe('customEffect');
  });

  it('走效果图那条路：参数端口的值经 operation 通道落成 ctx.params，脚本按位置取', () => {
    const s = game();
    const definition = { ...s.catalog.cards['seed-pocket'], id: 'fx-graph-card', effectGraph: undefined, scripts: [] };
    const graph = createGraph('event', '特效图', 'onPlay');
    const node = createNode('action:customEffect');
    node.config = { paramCount: 1, css: '', markup: '', script: "return { durationMs: 600, steps: [{ delayMs: 0, scope: 'board', markup: '<g data-p=' + ctx.params[0] + ' />' }] };" };
    node.values.param0 = 'X';
    graph.nodes.push(node);
    graph.edges.push({ id: 'fx-exec', source: graph.nodes[0].id, sourcePort: 'next', target: node.id, targetPort: 'in', kind: 'exec' });
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const compiled = requireCompiledGraph(document, definition);
    s.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts };
    const run = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0') }, [], true);
    expect(run.trace.error).toBeUndefined();
    const presentation = run.state.events.at(-1)!.presentation!;
    expect(presentation.type === 'customEffect' && presentation.steps[0].markup).toContain('data-p=X');
  });
});

describe('DEV-228 重设计 自定义特效：节点登记与内容包', () => {
  it('端口随参数数量变：0 颗只有 in、N 颗出 param0…、越界当场点名', () => {
    const graph = createGraph('event', '图', 'onPlay');
    const document = { version: 2, graphs: [graph], variables: [], records: [] } as EffectGraphDocument;
    const ports = (config: Record<string, unknown>) => nodeDefinition({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config, values: {} }, graph, document).inputs.map(port => port.id);
    expect(ports({ paramCount: 0 })).toEqual(['in']);
    expect(ports({ paramCount: 3 })).toEqual(['in', 'param0', 'param1', 'param2']);
    expect(ports({ paramCount: CUSTOM_EFFECT_LIMITS.paramMax })).toEqual(['in', ...Array.from({ length: CUSTOM_EFFECT_LIMITS.paramMax }, (_, i) => `param${i}`)]);
    expect(() => ports({ paramCount: CUSTOM_EFFECT_LIMITS.paramMax + 1 })).toThrow();
    expect(() => ports({ paramCount: 1.5 })).toThrow();
  });

  it('只往外发布那一档：记录白名单放行、常驻图拒收、属性页只剩参数数量与三段代码', () => {
    expect(recordNodeProblem('action:customEffect')).toBeUndefined();
    const graph = createGraph('passive', '常驻');
    const document = { version: 2, graphs: [graph], variables: [], records: [] } as EffectGraphDocument;
    const spec = nodeDefinition({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { paramCount: 0 }, values: {} }, graph, document);
    expect(spec.passive).toBe(false); // 常驻图每被读一次就闪一下——一次性特效由执行图诱发（showEffect 同档）。
    const { options, config } = nodeConfigFields({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { paramCount: 2, css: '', markup: '', script: '' }, values: {} }, graph, document);
    expect(Object.keys(config).sort()).toEqual(['css', 'markup', 'paramCount', 'script']);
    expect(config.paramCount).toBe(2);
    // 旧节点 config 里带着 scope／tone／anchor 那些旧键：滤掉不显示（视为需重配）。
    const legacy = nodeConfigFields({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { paramCount: 1, css: '', markup: '', script: '', scope: 'board', tone: 'seat', anchor: 'unit', text: '', target: '', panel: '' }, values: {} }, graph, document);
    expect(Object.keys(legacy.config).sort()).toEqual(['css', 'markup', 'paramCount', 'script']);
    expect(options.scope).toEqual([]);
  });

  it('内容包往返：customEffect 语句存得进、读得出，版本回写为当前 CONTENT_VERSION', () => {
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: '自定义特效探针', definitions: [
      { ...samplePack().definitions.find(d => d.kind === 'card')!, id: 'fx-pack-probe', name: '特效探针', effectGraph: undefined,
        scripts: [{ event: 'onPlay' as const, body: [{ op: 'customEffect', paramCount: 1, css: '.a{}', markup: '<g class="a"/>', script: 'return { durationMs: 900 };' }] }] as CardDefinition['scripts'],
      } as CardDefinition,
    ] };
    const validated = validatePack(pack);
    expect(validated.version).toBe(CONTENT_VERSION);
    // 只有 scripts 的老作品导出时会现搬成图（upgradePackGraphs）：那颗 legacy:customEffect 必须搬得过去。
    const lifted = decodePack(encodePack(validated)).definitions[0];
    expect(JSON.stringify(lifted.effectGraph?.graphs ?? [])).toContain('customEffect');
    // 参数数量那颗是取值闸门（与节点属性页数字框、customEffectRuntime 那份清单同源）。
    const broken: CardDefinition = { ...pack.definitions[0], scripts: [{ event: 'onPlay', body: [{ op: 'customEffect', paramCount: 99, css: '', markup: '', script: '' }] }] };
    expect(() => validatePack({ ...pack, definitions: [broken] })).toThrow();
  });
});
