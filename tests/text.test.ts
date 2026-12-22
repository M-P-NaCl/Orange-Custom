import { describe, expect, it } from 'vitest';
import { t, tp, textPlaceholders, textCount } from '../src/shared/text';
import { texts } from '../src/shared/text/entries';

/**
 * FB-046 第 1 波：词条层自检。
 * 这一轮的铁律是「只改文本从哪来，不改措辞」，所以这里钉的不是我脑子里的句子，
 * 而是词条化之前代码里实际写着的原文——搬错一个字，这条就该红。
 */
describe('词条取词接口', () => {
  it('没有占位符的词条原样返回，多传参数算调用错误', () => {
    expect(t('common.card_type.boost')).toBe('增益');
    expect(() => t('common.card_type.boost', { x: 1 })).toThrow(/没有占位符/);
  });

  it('填占位符：数字与布尔都可以，重复出现的占位符都填同一值', () => {
    expect(t('common.passive_target.seat_numbered', { seat: 2 })).toBe('第 2 席玩家');
    expect(t('common.card_type.hyper_prefix', { label: t('common.card_type.battle') })).toBe('Hyper · 战斗');
  });

  it('缺 key、缺参数、多参数、参数为 null 都当场抛错', () => {
    expect(() => t('common.hook.no_such_hook' as never)).toThrow(/词条缺失或为空/);
    expect(() => t('common.passive_target.seat_numbered')).toThrow(/缺少占位符参数：seat/);
    expect(() => t('common.passive_target.seat_numbered', { seat: 1, extra: 'x' })).toThrow(/多传了用不上的参数：extra/);
    expect(() => t('common.passive_target.seat_numbered', { seat: null })).toThrow(/缺少占位符参数：seat/);
  });

  it('textPlaceholders 按出现顺序去重', () => {
    expect(textPlaceholders('「{a}」和「{b}」，再说一次「{a}」')).toEqual(['a', 'b']);
  });

  it('界面表达式搬成参数走 tp()：null / undefined / 布尔渲染成空，数字与字符串照原样', () => {
    expect(tp(null)).toBe('');
    expect(tp(undefined)).toBe('');
    expect(tp(false)).toBe('');
    expect(tp(true)).toBe('');
    expect(tp(0)).toBe('0');
    expect(tp('只读')).toBe('只读');
    // t() 自己遇到 null / undefined 是抛错（上面钉过），而 JSX 把它们渲染成空。
    // 「最近 {events.length} 条」这类正文搬成带参数词条后一律包一层 tp()，
    // 值恰好没有时照旧显示成空，而不是把整棵子树崩成空白页。
    expect(t('common.passive_target.seat_numbered', { seat: tp(null) })).toBe('第  席玩家');
    expect(t('common.passive_target.seat_numbered', { seat: tp(2) })).toBe('第 2 席玩家');
  });
});

describe('common 域的枚举显示名与词条化之前一字不差', () => {
  it('卡片种类、作品种类、角色阵营、牌区来源', () => {
    expect(['boost', 'battle', 'trap', 'event', 'gift', 'banner', 'field'].map(code => t(`common.card_type.${code}` as never))).toEqual(['增益', '战斗', '陷阱', '事件', '礼物', '旗帜', '场地']);
    expect(['card', 'character', 'map', 'reserve'].map(code => t(`common.content_kind.${code}` as never))).toEqual(['卡片', '角色', '地图', '储备效果']);
    expect(['player', 'wild', 'boss'].map(code => t(`common.character_role.${code}` as never))).toEqual(['玩家角色', '野怪', 'Boss']);
    expect(['ownHand', 'otherHand', 'deck', 'discard', 'trap', 'banner', 'field', 'playing', 'definition']
      .map(code => t(`common.card_zone.${code.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)}` as never)))
      .toEqual(['手牌', '其它玩家手牌', '卡组', '弃牌堆', '陷阱', '旗帜', '场地', '正在使用', '卡片定义']);
  });

  it('触发时机里那句最长的两句没有被截断', () => {
    expect(t('common.hook.on_play')).toBe('使用此卡或踩中此陷阱时');
    expect(t('common.hook.on_norma')).toBe('有玩家达成 Norma 并升级后');
    expect(t('common.hook.on_card_played')).toBe('有玩家用卡或放置陷阱后');
    expect(t('common.event_field.event_level')).toBe('完成 Norma 后的等级');
  });

  it('投骰场合七项齐全（labels.ts 的 DICE_PURPOSES 按这个顺序拼装）', () => {
    expect(['panel', 'move', 'attack', 'defend', 'evade', 'revive', 'card_effect'].map(code => t(`common.dice_purpose.${code}` as never)))
      .toEqual(['格子', '移动', '攻击', '防御', '闪避', '复活', '卡片效果']);
  });
});

describe('server 域的提示与句子与词条化之前一字不差', () => {
  it('联机闸门上的几句关键拒绝语没有被改写', () => {
    expect(t('server.hello.version_mismatch')).toBe('游戏端版本不一致，请所有玩家使用同一份游戏包');
    expect(t('server.room.content_frozen')).toBe('本局内容已经固定，请在下一局修改');
    expect(t('server.session.guest_limited')).toBe('网页访客只可使用房间已有内容构筑和游戏');
    expect(t('server.room.started_rejoin')).toBe('对局已经开始，仅原玩家可重连；也可以改用「观战」跟随本局');
    expect(t('server.library.minimum_content')).toBe('工坊需至少保留一张地图、一个玩家角色，以及能组成 10 张牌的普通卡片');
  });

  it('FB-047 的分享提示：拼装后的整句与原先的模板串一致', () => {
    expect(t('server.share.notice_submitted', { count: 3 })).toBe('已提交 3 项作品，等待房主确认');
    expect(t('server.share.notice_rejected', { author: '张三', count: 2 })).toBe('已退回 张三 的提案（2 项未加入）');
    expect(t('server.share.broken_references', { names: '甲、乙、丙、丁…' })).toBe('这些卡片引用的作品没有一起提交，进房后会成为损坏卡：甲、乙、丙、丁…');
    expect(`${t('server.share.notice_added_room', { count: 5 })}${t('server.share.notice_added_room_copies', { count: 2 })}`)
      .toBe('已加入本局房间 5 项（其中 2 项是「保留双方」的副本）');
    expect(t('server.share.notice_added_workshop', { count: 1 })).toBe('已加入我的工坊 1 项，均为只读');
    expect(t('server.share.notice_room_to_workshop', { count: 4 }))
      .toBe('已把 4 项房间作品加入我的工坊，均为只读（不能编辑 / 复制 / 导出，可以删除，也会被同 ID 的新版本覆盖）');
    expect(t('server.room.cpu_takeover_log', { name: '李四' })).toBe('李四 超过思考时间，本回合剩余操作由 CPU 接管');
  });

  it('会被写进存档的默认名保持原样（房间名、内容包名）', () => {
    expect(t('server.room.default_name')).toBe('一起创造下一局');
    expect(t('server.hello.default_name')).toBe('玩家');
    expect(t('server.library.pack_name')).toBe('我的工坊');
    expect(t('server.share.workshop_pack_name')).toBe('房间分享');
    expect(t('server.share.pack_name', { author: '张三' })).toBe('张三的分享');
  });
});

describe('字典本身', () => {
  it('每条都有非空值，占位符写法规范', () => {
    for (const [key, value] of Object.entries(texts)) {
      expect(value, key).toBeTruthy();
      // 首尾空白是有意的：副本名后缀「 · 他人版本」前面那个空格、notice 分隔符都靠它拼出原句，
      // 所以这里不能一律 trim（那会把措辞改掉）。
      expect(value.trim().length, key).toBeGreaterThan(0);
      // 只允许 {小写蛇形} 这种占位符，避免把中文括号或半截 { 当成参数名
      for (const match of value.matchAll(/[{}]/g)) {
        const rest = value.slice(match.index + 1);
        if (match[0] === '{') expect(rest, `${key} → ${value}`).toMatch(/^[A-Za-z0-9_]+\}/);
      }
    }
  });

  it('key 都带域名前缀且没有大写（换语言时好按域切）', () => {
    for (const key of Object.keys(texts)) {
      expect(key).toMatch(/^[a-z][a-z0-9_]*\.[a-z0-9_.]+$/);
      expect(key.includes('__'), key).toBe(false);
    }
  });

  it('字典不为空（词条层已接上）', () => {
    expect(textCount()).toBeGreaterThan(100);
    expect(textCount()).toBe(Object.keys(texts).length);
  });

  // 浏览器弹窗（confirm / prompt / title）认真实换行：词条里写双反斜杠 `\\n` 时 JS 解析后
  // 仍是反斜杠加字母 n，弹窗里就显示明文「\n」（DEV-233：工坊删除确认 `workshopx.9297` 曾这样写）。
  it('词条里的换行是真实换行，不是双重转义的明文 \\n', () => {
    expect(t('workshopx.9297', { p0: 2, p1: '甲、乙', p2: '' })).toBe('删除选中的 2 项作品？\n甲、乙');
    for (const [key, value] of Object.entries(texts)) {
      expect(value, key).not.toContain('\\n');
      expect(value, key).not.toContain('\\r');
      expect(value, key).not.toContain('\\t');
    }
  });
});
