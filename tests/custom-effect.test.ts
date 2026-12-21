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
import { CUSTOM_EFFECT_LIMITS, runCustomScript, sanitizeSvgMarkup, scopeCss, validateCustomScript, type CustomScriptContext } from '../src/shared/customEffectRuntime';
import { buildCustomEffectAiDocument, parseCustomEffectResponse } from '../src/shared/customEffectAi';
import { CONTENT_VERSION, type CardDefinition, type GameState, type PlayerSetup, type Statement } from '../src/shared/types';

/**
 * DEV-228（真人 2026-12-21「使用脚本或代码（例如说 css）进行精细设计的特效用节点」）：
 * 「自定义特效」节点（action:customEffect）的判据——这份钉的就是它「三段代码＋受限沙箱＋
 * 进队列并等待」的那几条：脚本夹取与退让不抛错、CSS 作用域与 markup 清洗、引擎把脚本跑完
 * 再下发解析好的 cue、端口随范围变、只读记录图放行、内容包往返。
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
const ctx = (over: Partial<CustomScriptContext> = {}): CustomScriptContext => ({ seq: 1, self: 'u0', text: '', color: '#d9a13a', scope: 'board', ...over });

describe('DEV-228 自定义特效：受限运行时', () => {
  it('脚本校验：空脚本合法、语法错当场点名', () => {
    expect(validateCustomScript('')).toBeUndefined();
    expect(validateCustomScript('   ')).toBeUndefined();
    expect(validateCustomScript('return { durationMs: 900 };')).toBeUndefined();
    expect(validateCustomScript('return { durationMs: 900')).toBeTruthy();
  });

  it('duration 夹 [200, 5000]、缺省 1200；markup/css 超长截断', () => {
    expect(runCustomScript('', ctx(), 1)).toEqual({ durationMs: CUSTOM_EFFECT_LIMITS.durationDefault });
    expect(runCustomScript('return { durationMs: 900 };', ctx(), 1).durationMs).toBe(900);
    expect(runCustomScript('return { durationMs: 5 };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationMin);
    expect(runCustomScript('return { durationMs: 99999 };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationMax);
    expect(runCustomScript('return { durationMs: "x" };', ctx(), 1).durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    const long = runCustomScript(`return { markup: '<g>' + 'x'.repeat(${CUSTOM_EFFECT_LIMITS.markupMax + 100}) + '</g>' };`, ctx(), 1);
    expect(long.markup).toHaveLength(CUSTOM_EFFECT_LIMITS.markupMax);
  });

  it('镜头指令逐项夹取：振幅≤40、次数 1–8、缩放≤4、停留占比≤0.6；非法 camera 不带', () => {
    const result = runCustomScript('return { camera: { shake: { amplitude: 100, cycles: 99 }, glide: { zoom: 10, holdShare: 0.9 } } };', ctx(), 1);
    expect(result.camera?.shake).toEqual({ amplitude: CUSTOM_EFFECT_LIMITS.shakeMax, cycles: CUSTOM_EFFECT_LIMITS.cyclesMax });
    expect(result.camera?.glide).toMatchObject({ zoom: CUSTOM_EFFECT_LIMITS.zoomMax, holdShare: CUSTOM_EFFECT_LIMITS.holdMax });
    expect(runCustomScript('return { camera: { nope: 1 } };', ctx(), 1).camera).toBeUndefined();
    expect(runCustomScript('return { camera: "shake" };', ctx(), 1).camera).toBeUndefined();
  });

  it('抛错／返回非对象退让成缺省时长＋error，不打断这条效果', () => {
    const thrown = runCustomScript('throw new Error("boom");', ctx(), 1);
    expect(thrown.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    expect(thrown.error).toContain('boom');
    const notObject = runCustomScript('return 42;', ctx(), 1);
    expect(notObject.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
    expect(notObject.error).toBeTruthy();
  });

  it('沙箱：window/document/globalThis/fetch/setTimeout 拿不到；ctx 与 helpers 是真的', () => {
    const result = runCustomScript('return { markup: `${typeof window}${typeof document}${typeof globalThis}${typeof fetch}${typeof setTimeout}${ctx.color}` };', ctx({ color: '#5aa7d9' }), 1);
    expect(result.markup).toBe(`undefined${'undefined'.repeat(4)}#5aa7d9`);
    // helpers 全套可用且确定性：同一种子两次执行结果相同。
    const script = 'return { markup: String([helpers.round(1.23456), helpers.clamp(9, 0, 5), helpers.lerp(0, 10, 0.5), helpers.pick(["a","b","c"]), helpers.color("gold")]) };';
    const first = runCustomScript(script, ctx(), 7), second = runCustomScript(script, ctx(), 7);
    expect(first.markup).toBe(second.markup);
    expect(first.markup).toContain('1.23');
    expect(first.markup).toContain('5'); // clamp(9,0,5)＝5
    expect(first.markup).toContain('5'); // lerp(0,10,0.5)＝5
    expect(first.markup).toContain('#d9a13a'); // color("gold")
    expect(first.error).toBeUndefined();
  });

  it('rand 走种子流：同种子同序列、值落 [0,1)', () => {
    const script = 'const out = []; for (let i = 0; i < 8; i++) out.push(helpers.rand()); return { markup: out.join(",") };';
    const a = runCustomScript(script, ctx(), 42), b = runCustomScript(script, ctx(), 42), c = runCustomScript(script, ctx(), 43);
    expect(a.markup).toBe(b.markup);
    expect(a.markup).not.toBe(c.markup);
    for (const value of a.markup!.split(',').map(Number)) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThan(1); }
  });

  it('scopeCss：选择器加根类前缀、@keyframes 改名连引用一起改、@media 递归、关键帧选择器不动', () => {
    const scoped = scopeCss('.spark { fill: red; } .a, .b { opacity: 1; } @keyframes spin { from { transform: scale(0); } 50% { opacity: .5; } to { transform: scale(1); } } .spin { animation: spin 1s linear; } @media (max-width: 680px) { .spark { fill: blue; } }', 'fx-12');
    expect(scoped).toContain('fx-12 .spark { fill: red; }');
    expect(scoped).toContain('fx-12 .a');
    expect(scoped).toContain('fx-12 .b');
    expect(scoped).toContain('@keyframes fx-12-spin');
    expect(scoped).toContain('animation: fx-12-spin 1s linear');
    expect(scoped).not.toContain('animation: spin 1s');
    // 关键帧里的 from／50%／to 不被加前缀。
    expect(scoped).toContain('from { transform: scale(0); }');
    expect(scoped).toContain('50% { opacity: .5; }');
    expect(scoped).toContain('to { transform: scale(1); }');
    // @media 壳保留、内部选择器照加前缀。
    expect(scoped).toContain('@media (max-width: 680px)');
    expect(scoped).toContain('fx-12 .spark { fill: blue; }');
    expect(scopeCss('', 'fx-1')).toBe('');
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
  });
});

describe('DEV-228 自定义特效：AI 编写（需求文档＋回复 JSON 直接填入）', () => {
  it('文档带需求、当前配置与契约关键词，并写明回复一个 JSON 对象（AI 只拿它就能写出能填的 JSON）', () => {
    const document = buildCustomEffectAiDocument({ requirement: '落点炸开一圈金色光环', scope: 'board', tone: 'gold', css: '.a{}', markup: '<g/>', script: 'return {};' });
    expect(document).toContain('落点炸开一圈金色光环');
    expect(document).toContain('自定义特效');
    expect(document).toContain('ctx');
    expect(document).toContain('helpers');
    expect(document).toContain('durationMs');
    expect(document).toContain('board');
    expect(document).toContain('棋盘特效'); // 范围的中文名（FLASH_SCOPE_LABELS 同源）
    expect(document).toContain('CSS 代码框现状');
    expect(document).toContain('.a{}');
    // 真人追加改口径：结果是一个 JSON 文件直接填入所有对应项目——任务说明要写明七个字段。
    expect(document).toContain('只返回一个 JSON 对象');
    expect(document).toContain('直接填入节点的全部字段');
    for (const field of ['scope', 'tone', 'anchor', 'css', 'markup', 'script']) expect(document).toContain(`\`${field}\``);
    // 需求留空也出文档（给一版完整可用的兜底）。
    expect(buildCustomEffectAiDocument({ requirement: '', scope: 'camera', tone: 'seat' })).toContain('镜头');
  });

  it('回复 JSON：七个字段全收、缺省落档、围栏包着也收；取值／长度／脚本语法错都当场点名', () => {
    const full = parseCustomEffectResponse('{"scope":"fullscreen","tone":"gold","anchor":"center","css":".a{}","markup":"<g/>","script":"return { durationMs: 500 };"}');
    expect(full.error).toBeUndefined();
    expect(full.config).toEqual({ scope: 'fullscreen', tone: 'gold', anchor: 'center', css: '.a{}', markup: '<g/>', script: 'return { durationMs: 500 };' });
    // 缺省：只给 css 时其余六个字段落缺省档（board／seat／unit／空串）。
    const minimal = parseCustomEffectResponse('{"css":".a{}"}');
    expect(minimal.config).toMatchObject({ scope: 'board', tone: 'seat', anchor: 'unit', markup: '', script: '' });
    // 代码围栏包着也收（AI 常把 JSON 包进 ```json）。
    expect(parseCustomEffectResponse('```json\n{"scope":"camera"}\n```').config?.scope).toBe('camera');
    // 取值不对／脚本语法错／JSON 坏了都当场点名。
    expect(parseCustomEffectResponse('{"scope":"meteor"}').error).toBeTruthy();
    expect(parseCustomEffectResponse('{"script":"return { durationMs: 500"}').error).toContain('JS 脚本无效');
    expect(parseCustomEffectResponse('不是 JSON').error).toContain('JSON 解析失败');
    // 超长：markup 超过上限当场点名（与节点代码框同一条夹取）。
    expect(parseCustomEffectResponse(`{"markup":"${'x'.repeat(CUSTOM_EFFECT_LIMITS.markupMax + 1)}"}`).error).toBeTruthy();
  });
});

describe('DEV-228 自定义特效：引擎跑一条', () => {
  it('脚本跑完才下发：cue 带解析好的 markup/css/durationMs，进队列并压住待选择', () => {
    const s = game();
    const before = structuredClone(s.players);
    const activation = card(s, [{
      op: 'customEffect', scope: 'board', tone: 'gold', anchor: 'unit',
      css: '.spark { fill: var(--fx-color); }', markup: '<g class="spark"/>',
      script: 'return { durationMs: 900, markup: \'<g class="spark" r="4"/>\' };',
    }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players).toEqual(before);
    const event = result.state.events.at(-1);
    expect(event?.logHidden).toBe(true);
    // 与 showEffect 那档相反：这条**进**演出队列（占额度、压住待选择、产生等待）。
    expect(isPresentationEvent(event!)).toBe(true);
    expect(blocksChoice(event!)).toBe(true);
    const presentation = event!.presentation!;
    expect(presentation.type).toBe('customEffect');
    expect(presentation).toMatchObject({ actor: 'u0', scope: 'board', tone: 'gold', anchor: 'unit', unit: 'u0', durationMs: 900 });
    // 脚本返回的 markup 覆盖静态那段；css 没返回就落静态。
    expect(presentation.type === 'customEffect' && presentation.markup).toContain('r="4"');
    expect(presentation.type === 'customEffect' && presentation.css).toContain('.spark');
  });

  it('脚本抛错退让：静态代码照画、缺省时长、留一条错误日志，不打断这条效果', () => {
    const s = game();
    const activation = card(s, [{ op: 'customEffect', scope: 'board', tone: 'seat', css: '.a{}', markup: '<g class="a"/>', script: 'throw new Error("boom");' }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    const presentation = result.state.events.at(-1)!.presentation!;
    expect(presentation.type === 'customEffect' && presentation.markup).toBe('<g class="a"/>');
    expect(presentation.type === 'customEffect' && presentation.durationMs).toBe(CUSTOM_EFFECT_LIMITS.durationDefault);
  });

  it('全屏档落点钉死画面中央；镜头档带夹好的镜头指令', () => {
    const s = game();
    const full = executeEffect(s, card(s, [{ op: 'customEffect', scope: 'fullscreen', tone: 'seat', css: '', markup: '', script: 'return { durationMs: 500 };' }]));
    expect(full.trace.error).toBeUndefined();
    const fullPresentation = full.state.events.at(-1)!.presentation!;
    expect(fullPresentation.type === 'customEffect' && fullPresentation.anchor).toBe('center');
    const camera = executeEffect(s, card(s, [{ op: 'customEffect', scope: 'camera', tone: 'seat', css: '', markup: '', script: 'return { durationMs: 800, camera: { shake: { amplitude: 8, cycles: 4 } } };' }]));
    const cameraPresentation = camera.state.events.at(-1)!.presentation!;
    expect(cameraPresentation.type === 'customEffect' && cameraPresentation.camera).toEqual({ shake: { amplitude: 8, cycles: 4 } });
  });

  it('只读记录图里也放行（与 showEffect／notice 同档）', () => {
    const s = game();
    const result = executeEffect(s, card(s, [{ op: 'customEffect', scope: 'board', tone: 'seat', css: '', markup: '', script: '' }], true));
    expect(result.trace.error).toBeUndefined();
    expect(result.state.events.at(-1)!.presentation?.type).toBe('customEffect');
  });

  it('走效果图那条路也一样：节点 config 与端口经 operation 通道落成同一条 cue', () => {
    const s = game();
    const definition = { ...s.catalog.cards['seed-pocket'], id: 'fx-graph-card', effectGraph: undefined, scripts: [] };
    const graph = createGraph('event', '特效图', 'onPlay');
    const node = createNode('action:customEffect');
    node.config = { scope: 'board', tone: 'white', anchor: 'panel', css: '.a{}', markup: '<g class="a"/>', script: 'return { durationMs: 600 };' };
    node.values.panel = { $ref: 'panel', id: 'p1' };
    graph.nodes.push(node);
    graph.edges.push({ id: 'fx-exec', source: graph.nodes[0].id, sourcePort: 'next', target: node.id, targetPort: 'in', kind: 'exec' });
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const compiled = requireCompiledGraph(document, definition);
    s.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts };
    const run = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0') }, [], true);
    expect(run.trace.error).toBeUndefined();
    const presentation = run.state.events.at(-1)!.presentation!;
    expect(presentation.type === 'customEffect' && presentation).toMatchObject({ anchor: 'panel', panel: 'p1', durationMs: 600 });
  });
});

describe('DEV-228 自定义特效：节点登记与内容包', () => {
  it('端口随范围变：棋盘三颗全出、全屏只出文本、镜头出落点与格子不出文本', () => {
    const graph = createGraph('event', '图', 'onPlay');
    const document = { version: 2, graphs: [graph], variables: [], records: [] } as EffectGraphDocument;
    const ports = (config: Record<string, unknown>) => nodeDefinition({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config, values: {} }, graph, document).inputs.map(port => port.id);
    expect(ports({ scope: 'board' })).toEqual(['in', 'target', 'panel', 'text']);
    expect(ports({ scope: 'fullscreen' })).toEqual(['in', 'text']);
    expect(ports({ scope: 'camera' })).toEqual(['in', 'target', 'panel']);
    // 取值不对当场点名（与 kit: 那批同一句报错）。
    expect(() => ports({ scope: 'meteor' })).toThrow();
    expect(() => ports({ scope: 'board', tone: 'nope' })).toThrow();
  });

  it('只往外发布那一档：记录白名单放行、常驻图拒收、配置下拉三颗都在', () => {
    expect(recordNodeProblem('action:customEffect')).toBeUndefined();
    const graph = createGraph('passive', '常驻');
    const document = { version: 2, graphs: [graph], variables: [], records: [] } as EffectGraphDocument;
    const spec = nodeDefinition({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { scope: 'board' }, values: {} }, graph, document);
    expect(spec.passive).toBe(false); // 常驻图每被读一次就闪一下——一次性特效由执行图诱发（showEffect 同档）。
    const { options, config } = nodeConfigFields({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { scope: 'board', tone: 'seat', anchor: 'unit', css: '', markup: '', script: '' }, values: {} }, graph, document);
    expect(options.scope).toBeTruthy();
    expect(options.tone).toBeTruthy();
    expect(options.anchor).toBeTruthy();
    expect(config.scope).toBe('board');
    // 全屏档落点钉死画面中央：落点那一行收起（引擎与措辞读同一条规则）。
    const full = nodeConfigFields({ id: 'n', type: 'action:customEffect', position: { x: 0, y: 0 }, config: { scope: 'fullscreen', tone: 'seat', css: '', markup: '', script: '' }, values: {} }, graph, document);
    expect(full.config.anchor).toBeUndefined();
  });

  it('内容包往返：customEffect 语句存得进、读得出，版本回写为当前 CONTENT_VERSION', () => {
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: '自定义特效探针', definitions: [
      { ...samplePack().definitions.find(d => d.kind === 'card')!, id: 'fx-pack-probe', name: '特效探针', effectGraph: undefined,
        scripts: [{ event: 'onPlay' as const, body: [{ op: 'customEffect', scope: 'board', tone: 'gold', anchor: 'unit', css: '.a{}', markup: '<g class="a"/>', script: 'return { durationMs: 900 };' }] }] as CardDefinition['scripts'],
      } as CardDefinition,
    ] };
    const validated = validatePack(pack);
    expect(validated.version).toBe(CONTENT_VERSION);
    // 只有 scripts 的老作品导出时会现搬成图（upgradePackGraphs）：那颗 legacy:customEffect
    // 必须搬得过去（legacyInputs 与白名单漏登记的话这里当场红）。
    const lifted = decodePack(encodePack(validated)).definitions[0];
    expect(JSON.stringify(lifted.effectGraph?.graphs ?? [])).toContain('customEffect');
    // 范围那颗 enum 是取值闸门（与节点属性页下拉、customEffectRuntime 那份清单同源）。
    const broken: CardDefinition = { ...pack.definitions[0], scripts: [{ event: 'onPlay', body: [{ op: 'customEffect', scope: 'meteor' as never, css: '', markup: '', script: '' }] }] };
    expect(() => validatePack({ ...pack, definitions: [broken] })).toThrow(/Invalid enum value/);
  });
});