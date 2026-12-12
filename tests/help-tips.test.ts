import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { texts } from '../src/shared/text';

/**
 * FB-123（真人 2026-11-30，`DEV-140`）：「游戏内的小字长段说明收进标题后的问号，只在悬停时显示」。
 *
 * 这一份钉的是**接线**，不是样式：
 * ① 表里那些句子从此只许出现在「问号」的悬停文本里（`<HelpTip text=… />`／`helpText(…)`／`hint=…`／`title=…`），
 *    谁把它们搬回页面正文，这条就红；
 * ② 反过来，谁把一颗问号删了，那条词条就成了死 key，`npm.cmd run check:text` 那一层拦住；
 * ③ 退役的正文载体（类名与样式）不许留成死代码；
 * ④ 问号一律带 `title`＋可聚焦，且**不带** `aria-label`／`role`——多数落点在 `<label>` 里面，
 *    多写一份可访问名会把那颗控件的名字一起改掉（读屏与 `getByLabel` 都会被带偏）。
 */

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

it('联机帮助保留异地直连条件且不包含云服务入口', () => {
  expect(texts['roomm.5290']).toContain('异地联机需要房主自行配置 TCP 24567 转发或支持 WebSocket 的内网穿透');
  expect(texts['roomm.5290']).not.toMatch(/Photon|公网|云联机/i);
});

/** 悬停文本的四种写法（问号自己、折叠标题的 helpText、字段组件的 hint、既有按钮的 title）。 */
const TIP_CONTEXT = /<HelpTip[^>]*text=|helpText\(|hint=\{|tip=\{|\stitle=/;

/** 每一句原本摊在页面上的说明，以及它现在的落点所在文件（同一句在多个文件出现都要查）。 */
const MOVED_SENTENCES: Record<string, string> = {
  'music.help': 'src/components/Settings.tsx',
  // 页级主标题下面那句 lead 说明同一条口径（真人：不看长短一律收）。
  'room.ui.jsx.53': 'src/components/Settings.tsx',
  'room.ui.jsx.55': 'src/components/Settings.tsx',
  'room.ui.jsx.58': 'src/components/Settings.tsx',
  'room.ui.jsx.63': 'src/components/Settings.tsx',
  'workshop.author_name.hint': 'src/components/Settings.tsx',
  'workshop.author_name.note': 'src/components/Settings.tsx',
  'room.ui.settings_hint': 'src/components/Play.tsx',
  'room.ui.settings_field_events_hint': 'src/components/Play.tsx',
  'room.ui.deck_presets_hint': 'src/components/Play.tsx',
  'room.ui.settings_deck_size_hint': 'src/components/Play.tsx',
  'room.ui.settings_tempo_hint': 'src/components/Play.tsx',
  'room.ui.legend_move_arrow': 'src/components/Play.tsx',
  'room.ui.legend_home_seat': 'src/components/Play.tsx',
  'room.ui.value_4.3': 'src/components/RoomSharing.tsx',
  'room.ui.value_5.3': 'src/components/RoomSharing.tsx',
  'room.ui.text_1.3': 'src/components/RoomSharing.tsx',
  'room.ui.jsx.65': 'src/components/WebInvite.tsx',
  'room.ui.jsx.76': 'src/components/WebInvite.tsx',
  'workshop.name_ruby_hint': 'src/workshop/Workshop.tsx',
  'workshop.jsx.196': 'src/workshop/Workshop.tsx',
  'workshop.battle_usable_hint': 'src/workshop/Workshop.tsx',
  'workshop.cost.dynamic_hint': 'src/workshop/Workshop.tsx',
  'workshop.cost.off_hint': 'src/workshop/Workshop.tsx',
  'workshop.cost.hidden_hint': 'src/workshop/Workshop.tsx',
  'workshop.cost.base_hint': 'src/workshop/Workshop.tsx',
  'workshop.jsxp.15': 'src/workshop/Workshop.tsx',
  'workshop.inline_reserve_hint_character': 'src/workshop/Workshop.tsx',
  'workshop.text_28': 'src/workshop/Workshop.tsx',
  'workshop.jsx.148': 'src/workshop/Workshop.tsx',
  // DEV-188：引用清单与导入勾选面板并进了通用作品选择窗口，这三颗问号的落点跟着搬进 Workshop.tsx
  // （「查找作品 ID」按钮旁那颗、导入窗口标题后那句清单说明）。
  'workshop.jsx.113': 'src/workshop/Workshop.tsx',
  'workshop.jsx.3': 'src/workshop/AiComposer.tsx',
  'workshop.jsx.12': 'src/workshop/AiComposer.tsx',
  'workshop.display.hint': 'src/workshop/DisplayEffectEditor.tsx',
  'workshop.display.motion_hint': 'src/workshop/DisplayEffectEditor.tsx',
  'workshop.display.text_hint': 'src/workshop/DisplayEffectEditor.tsx',
  'workshop.display.inline_image_hint': 'src/workshop/DisplayEffectEditor.tsx',
  'workshop.display.inline_image_missing': 'src/workshop/DisplayEffectEditor.tsx',
  'graph.hint.list_item_type': 'src/workshop/GraphFields.tsx',
  'graph.hint.card_can_only_empty': 'src/workshop/GraphFields.tsx',
  'graph.hint.card_cannot_empty': 'src/workshop/GraphFields.tsx',
  'graph.hint.card_cost_merge': 'src/workshop/GraphFields.tsx',
  'graph.hint.stat_fix_rule': 'src/workshop/GraphFields.tsx',
  'workshop.cost.delete_locked': 'src/workshop/GraphFields.tsx',
  'region.origin_hint': 'src/workshop/RegionConfig.tsx',
  'region.shape_hint': 'src/workshop/ShapeEditor.tsx',
  'region.reference_unit_hint': 'src/workshop/RegionReferenceField.tsx',
  'region.help': 'src/components/RegionSelection.tsx',
  'region.preview_hint': 'src/components/RegionSelection.tsx',
  'workshop.deck_presets_intro': 'src/components/DeckPresets.tsx',
  'room.ui.text_1.5': 'src/workshop/Workshop.tsx',
  'workshopx.9313': 'src/workshop/Workshop.tsx',
  'workshop.sandbox.pile_deck_hint': 'src/workshop/GameSandbox.tsx',
  'workshop.sandbox.pile_discard_hint': 'src/workshop/GameSandbox.tsx',
};

function tsxFiles(dir = 'src', out: string[] = []): string[] {
  for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
    const path = `${dir}/${name}`;
    const stat = statSync(new URL(`../${path}`, import.meta.url));
    if (stat.isDirectory()) tsxFiles(path, out);
    else if (name.endsWith('.tsx') && !path.startsWith('src/shared/text')) out.push(path);
  }
  return out;
}

describe('FB-123：标题后的问号是这些说明唯一的落点', () => {
  const files = tsxFiles();
  for (const [key, file] of Object.entries(MOVED_SENTENCES)) {
    it(`「${key}」只在悬停文本里，不摊回页面正文（${file}）`, () => {
      expect(texts[key], `词条还在（删了就该同步删这条判据）：${key}`).toBeTruthy();
      const offenders: string[] = [];
      let wiredHere = 0;
      for (const path of files) {
        readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').split(/\r?\n/).forEach((line, index) => {
          if (!line.includes(`'${key}'`)) return;
          if (TIP_CONTEXT.test(line)) { if (path === file) wiredHere++; return; }
          offenders.push(`${path}:${index + 1} ${line.trim().slice(0, 120)}`);
        });
      }
      expect(offenders, `${key} 被摊在问号之外（原本收进问号的那段小字又回来了）`).toEqual([]);
      // 这颗问号确实还在，而且就在登记的那个落点文件里（挪去别处要先改这张表）。
      expect(wiredHere, `${key} 在 ${file} 里已经没有问号了`).toBeGreaterThan(0);
    });
  }

  // 真人 2026-11-30 复验追加：「有的问号在同一行有的问号会换行，应该统一成前者」。
  // 换行只发生在列向 flex 的 <label> 里，那些落点必须走 HelpLabel（把字段名与问号包成一行）；
  // 同一行这件事本身只有浏览器量得出，判据在 tests/e2e/app-shell.spec.ts 那条走查。
  it('列向 label 那几处问号与字段名包成同一行（HelpLabel）', () => {
    const anchored: [string, string][] = [
      ['src/workshop/Workshop.tsx', 'workshop.name_ruby'],
      ['src/workshop/Workshop.tsx', 'workshop.text_17'],
      ['src/workshop/Workshop.tsx', 'workshop.inline_reserve_hint_character'],
      ['src/workshop/DisplayEffectEditor.tsx', 'workshop.display.motion'],
      ['src/workshop/DisplayEffectEditor.tsx', 'workshop.display.text'],
    ];
    for (const [path, key] of anchored) {
      const lines = source(path).split(/\r?\n/).filter(line => line.includes(`'${key}'`));
      expect(lines.length, `${path} 里找不到 ${key}`).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line, `${path} 的 ${key} 又回到裸文本＋兄弟问号的写法（会被列向 flex 拆成两行）`).toMatch(/<HelpLabel label=\{[^}]*\} tip=\{/,);
      }
    }
    // 字段类控件的 hint 通道同样要包一行（NumberField 是费用、角色属性那三项、沙盘种子那几格的唯一出口）
    expect(source('src/workshop/Workshop.tsx')).toMatch(/return <label><HelpLabel label=\{label\} tip=\{hint\} \/><input/);
    expect(source('src/styles.css')).toContain('.help-label{display:inline-flex');
  });

  it('问号不会没有话说，也不会多写一份可访问名（HelpTip.tsx）', () => {
    const tip = source('src/components/HelpTip.tsx');
    expect(tip).toContain('title={text}');
    expect(tip).toContain('tabIndex={0}');
    // 落在 <label> 里的那一半靠这个保持控件名字不变。
    expect(tip).not.toMatch(/aria-label=\{text\}/);
    expect(tip).not.toMatch(/role="note"/);
    for (const path of files) {
      const text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
      expect(text, `${path} 里有一颗没带 text 的问号`).not.toMatch(/<HelpTip\s*\/>/);
    }
  });

  it('全量落点数没被裁掉（问号确实铺开了）', () => {
    // HelpLabel 内部就是一颗问号，所以两种写法都算一处落点。
    const tipOf = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    let wired = 0;
    for (const path of files) wired += (tipOf(path).match(/<HelpTip\b/g) || []).length + (tipOf(path).match(/<HelpLabel\b/g) || []).length;
    // Photon 设置的整块面板退役，随之只减少那一颗设置说明问号。
    expect(wired, '问号落点总数（HelpTip ＋ HelpLabel 两种写法）不该被裁').toBeGreaterThanOrEqual(43);
  });

  it('退役的正文载体不留死代码（类名与样式一起撤干净）', () => {
    expect(source('src/components/Settings.tsx')).not.toMatch(/<p className="(subtle|lead)">/);
    expect(source('src/components/Play.tsx')).not.toMatch(/board-legend-note|match-settings-events-hint/);
    expect(source('src/workshop/Workshop.tsx')).not.toMatch(/effects-tip|inline-reserve-hint/);
    expect(source('src/workshop/AiComposer.tsx')).not.toContain('ai-collapse-hint');
    expect(source('src/workshop/GameSandbox.tsx')).not.toContain('sandbox-pile-hint');
    expect(source('src/workshop/DisplayEffectEditor.tsx')).not.toContain('<small className="subtle">{imageOwner');
    const styles = source('src/styles.css');
    for (const dead of ['.effects-tip', '.settings-section .subtle', '.match-settings-events-hint']) {
      expect(styles, `样式里还留着 ${dead}`).not.toContain(dead);
    }
    expect(styles).toContain('.help-tip{');
    expect(source('src/theme-dark.css')).toContain('.help-tip{');
    expect(source('src/theme-dark.css')).not.toMatch(/\.effects-tip|\.ai-collapse-hint|\.settings-section \.subtle/);
    expect(source('src/components/ai.css')).not.toContain('.ai-collapse-hint');
    expect(source('src/components/ai.css')).toContain('.ai-collapse-tip{');
    const minimal = source('src/minimal.css');
    expect(minimal).not.toMatch(/\.sandbox-pile-hint|\.inline-reserve-hint/);
  });

  it('拼一颗问号的两句之间用换行，不留空行（helpText 口径）', async () => {
    const { helpText } = await import('../src/components/HelpTip');
    expect(helpText('甲', false && '乙', undefined)).toBe('甲');
    expect(helpText('甲', '乙')).toBe('甲\n乙');
    expect(helpText()).toBe('');
  });
});
