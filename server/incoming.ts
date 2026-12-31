import { z } from 'zod';
import { COMMAND_VALUE_LIMIT } from '../src/shared/types';
const text = z.string().max(160);
export const incoming = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol: z.number().int(), rules: text, build: text, name: z.string().max(24), token: text.optional(), hostKey: text.optional() }),
  z.object({ type: z.literal('create'), name: z.string().max(40) }),
  z.object({ type: z.literal('join'), roomId: text }),
  z.object({ type: z.literal('watch'), roomId: text }),
  z.object({ type: z.literal('kick'), playerId: text }),
  z.object({ type: z.literal('timer'), seconds: z.number().int().min(0).max(120) }),
  // FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」。这里只管形状——数字给宽一点，
  // 越界由 `shared/matchSettings.ts` 的 normalizeMatchSettings 夹到边界（0–20 星、0–10 张），
  // 认不出的场地事件名由 rooms.ts 那侧报「这张游戏不认的项目」，不在传输层判死客户端。
  // FB-089 / FB-091（真人 2026-11-23）：再添两条可选面（卡组数量 10 或 20、游戏节奏 normal 或 fast）；
  // 旧客户端不带这两条 → normalize 退回 10 张 / 正常，也就是改之前的行为，所以 `PROTOCOL_VERSION` 不动。
  // DEV-205（真人 2026-12-15）：「允许使用起步卡」一颗开关；旧客户端不带 → normalize 退回「允许」。
  // 极速（真人 2026-12-30）：游戏节奏再加一档 turbo——旧客户端与旧存档不带或认不出 → normalize 退回正常，
  // 同样是「可选面加值」，协议版本照旧不动。
  z.object({ type: z.literal('matchSettings'), settings: z.object({ musicAllowed: z.boolean().optional(), startStars: z.number().finite(), startHand: z.number().finite(), fieldEvents: z.union([z.array(text).max(18), z.null()]), deckSize: z.union([z.literal(10), z.literal(20)]).optional(), tempo: z.enum(['normal', 'fast', 'turbo']).optional(), starterAllowed: z.boolean().optional() }) }),
  // FB-089：牌位从 10 抬到 20（形状上界；实际要凑满几档由服务端按房主的「卡组数量」硬校验）。
  // DEV-205：starter 是起步槽那一张（卡片定义 ID，可选；与卡组相独立，不占牌位）。
  z.object({ type: z.literal('configure'), characterId: text, deck: z.array(text).max(20), ready: z.boolean(), starter: text.optional() }),
  z.object({ type: z.literal('map'), mapId: text }),
  // FB-047：等待室里的按作品分享。提交侧带整包快照 + 勾选的作品 ID（服务端只留勾选的那些），
  // pack 本身仍由 validatePack 负责校验，这里只管形状与数量上限。
  z.object({ type: z.literal('propose'), pack: z.unknown(), ids: z.array(text).min(1).max(512) }),
  z.object({
    type: z.literal('proposeRespond'), proposalId: text, accept: z.boolean(),
    target: z.enum(['room', 'workshop']).optional(),
    items: z.array(text).max(512).optional(),
    adopt: z.record(z.string().max(80), z.string().max(80)).optional(),
    keepBothCopies: z.array(text).max(512).optional(),
    adoptRoomAsCopies: z.array(text).max(512).optional(),
  }),
  z.object({ type: z.literal('roomToWorkshop'), ids: z.array(text).min(1).max(512) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('command'), command: z.object({ id: text, choiceId: text, value: z.string().max(COMMAND_VALUE_LIMIT), values: z.array(z.string().max(COMMAND_VALUE_LIMIT)).max(2048).optional() }) }),
  // FB-015：presented 是客户端每步演出的回报消息，早前漏加进白名单，
  // 每次回报都被 zod 拒成「消息格式无效」，演出门控也形同虚设。
  z.object({ type: z.literal('presented'), gameId: text, revision: z.number().int(), seq: z.number().int(), watching: z.boolean() }),
  // FB-029：局内文字聊天。服务端还会再清洗一次（折行、掐长度、限流）。
  z.object({ type: z.literal('chat'), text: z.string().max(300) }),
  z.object({ type: z.literal('catalog'), hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(2048) }),
  z.object({ type: z.literal('leave') }), z.object({ type: z.literal('ping') }),
]);
