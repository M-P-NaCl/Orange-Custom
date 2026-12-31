import { t } from './text';
// FB-076（真人 2026-11-13 22:13）：等待室那份「对局设置」的类型（开局星星、开局手牌、场地事件覆盖）。
// 只有类型引用，运行时无环：matchSettings.ts 那边也只 import type 这份里的 FieldEvent。
import type { MatchSettings } from './matchSettings';
// FB-131：常驻「伤害调整」那颗节点的取值类型（判定与措辞在 shared/damageRules.ts，这里只借类型）。
import type { DamageDirection, DamageOperator, DamageScope } from './damageRules';
// 2026-12-09：常驻「属性修正」的运算类型（判定与措辞在 shared/statRules.ts，这里只借类型）。
import type { StatOperator } from './statRules';
/**
 * DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
 * 一条特效含数个段按偏移排先后」）：「自定义特效」改形（参数化＋脚本决定时间线）——cue 形状变了，
 * 旧客户端读到会画错，PROTOCOL_VERSION 升 5；CONTENT_VERSION 升 10 并继续读 1～9（旧那颗节点按新形状读、
 * 缺参数＝无端口，视为需重配，不迁移）。RULE/APP 不动。
 */
export const PROTOCOL_VERSION = 5;
export const CONTENT_VERSION = 11;
export const RULE_VERSION = 'oj-normal-3.30.1-forge-1';
export const APP_VERSION = '0.1.0';
declare const __BUILD_ID__: string;
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'development';
/**
 * DEV-296（真人 2026-12-31「游戏左下角有个版本号，一直都没有改过，将其与现在的最新包体同步，
 * 之后每次打包的时候也需要同步更新」）：侧栏左下角显示的那颗**发行版本号**——`vite.config.ts`
 * 构建时从 `package.json` 注入（与 `__BUILD_ID__` 同一套机制），每次构建／打包自动与包体同步。
 * 不经过 vite 注入时（如 vitest 直跑单测）退回 `development`。
 * 与 `APP_VERSION` 的分工：那一个是**存档格式版本**（`rooms.json` 与备份的认据），不跟包体走
 * ——口径见 ARCHITECTURE.md FB-077 一节（升它会把他机器上正存着的对局直接判掉）。
 */
declare const __PACKAGE_VERSION__: string;
export const PACKAGE_VERSION = typeof __PACKAGE_VERSION__ === 'string' ? __PACKAGE_VERSION__ : 'development';
export const EFFECT_LIMIT = 10_000;
export const COMMAND_VALUE_LIMIT = 160;
/** 角色手牌上限的默认值：回合结束时可保留的手牌数，不是同时持有的容量（容量只受 256 张安全上限约束）。旧作品与旧存档缺字段时按此结算。 */
export const DEFAULT_HAND_KEEP = 3;
/** FB-020：角色每回合移动前可使用卡片的次数默认值。旧作品缺字段时按此结算；战斗内每窗口仍限一张，不受该属性影响。 */
export const DEFAULT_CARD_USES = 1;

export const GLOBAL_EFFECT_OWNER = '__global';
export type ContentKind = 'card' | 'character' | 'map' | 'reserve' | 'global' | 'subgraph' | 'active';
export type CardType = 'boost' | 'battle' | 'trap' | 'event' | 'gift' | 'banner' | 'field';
export type PanelType = 'neutral' | 'bonus' | 'drop' | 'draw' | 'warp' | 'encounter' | 'home' | 'boss' | 'move' | 'moveBonus' | 'moveDrop' | 'slide' | 'ice' | 'warpMove' | 'warpNode' | 'goo' | 'heal' | 'damage';
// DEV-75（真人 11-19 02:18）：`onAcquire`「获得此卡时」是**只属于这一张卡片实例**的入口，
// 与 `onTake`「有玩家获得卡片后」同时登记、共用同一份事件参数；能不能用、按不按只读记录，
// 判定集中在 `shared/effectRoots.ts` 的 acceptsEffectHook / isRecordOnlyEvent。
// DEV-133（真人 2026-11-30）：`onReserveGain`「获得此效果时」是**只属于这一份储备效果实例**的入口，
// 排在 `onPlay` 之后（储备效果的「新建图…」下拉里它就是第一条）。每一次「授予储备」登记一条，
// 叠层刷新那次也算获得——两者用新增的事件参数 `eventStacked` 区分（0 新获得一份实例／1 在已有实例上叠层）。
// 能不能订阅判在 `shared/effectRoots.ts` 的 acceptsEffectHook（只认 `kind === 'reserve'`，含卡内储备）。
// DEV-290（真人 2026-12-30）：`onStarsChange`「玩家星星变化时」是**资源变化**那一条——星星真正变了
//（delta ≠ 0）才登记，登记点只有 `helpers.changeStars` 一个漏斗；玩家与野怪／Boss 都算（随从没有星星）。
// 事件参数用新增的 `eventStars`（变化后的星星数）与既有的「事件操作者」「数量」（带符号的变化量）。
export type Hook = 'onPlay' | 'onReserveGain' | 'chapterStart' | 'chapterEnd' | 'turnStart' | 'turnEnd' | 'onDraw' | 'onAcquire' | 'onTake' | 'onDiscard' | 'beforeMove' | 'afterMove' | 'onLand' | 'beforeBattle' | 'afterBattle' | 'onDamage' | 'onKO' | 'onRecover' | 'onNorma' | 'onCardPlayed' | 'onTrap' | 'onEffectRoll' | 'onStarsChange';
export type TurnScope = 'all' | 'others' | 'self';
export type DurationUnit = 'turn' | 'chapter' | 'battle' | 'eachTurn';
export type PassiveStat = 'atk' | 'def' | 'evd' | 'rec' | 'move' | 'handKeep' | 'cardUses' | 'diceCount' | 'diceMultiply' | 'diceFaces';
/** FB-058：「属性固定」能钉住的属性＝常驻属性修正实际作用到的那七项（骰子三项另有 FB-021 的口径，不在这里）。 */
export type FixableStat = 'atk' | 'def' | 'evd' | 'rec' | 'move' | 'handKeep' | 'cardUses';
export type PassiveTarget = { kind: 'self' } | { kind: 'all' } | { kind: 'seat'; seat: number };
export type Stat = 'hp' | 'maxHp' | 'stars' | 'wins' | 'atk' | 'def' | 'evd' | 'rec' | 'handKeep' | 'cardUses' | 'level' | 'position' | 'handSize' | 'move';
export type InfiniteValue = { infinity: 1 | -1 };
export type EffectNumber = number | InfiniteValue;
export type Value = import('./music').MusicValue | number | string | boolean | InfiniteValue | Value[] | null | import('./graph/types').ObjectReference | import('./graph/types').RecordValue;
export type Expr =
  | { op: 'literal'; value: Value; id?: string }
  | { op: 'variable'; name: string; id?: string }
  | { op: 'memory'; name: string; scope?: 'card'; id?: string }
  | { op: 'read'; target: Expr; stat: Stat; id?: string }
  | { op: 'context'; key: 'self' | 'amount' | 'chapter' | 'players' | 'opponents' | 'panel' | 'panels' | 'hand' | 'battleOpponent' | 'layers' | 'cardInstance' | EventField; id?: string }
  // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：拼接不另开一档模式，就是现有算法表里多一个 'concat'——
  // 两个操作数按 displayValue 那套现成读法转成文本再首尾相连（对象引用取它的 ID），输出一段文本。
  | { op: 'binary'; operator: '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or' | 'contains' | 'concat'; left: Expr; right: Expr; id?: string }
  | { op: 'not'; value: Expr; id?: string }
  | { op: 'random'; min: Expr; max: Expr; id?: string }
  | { op: 'rollDie'; target: Expr; id?: string }
  | { op: 'reserveLayers'; target: Expr; reserveId: string; id?: string }
  | { op: 'list'; items: Expr[]; id?: string }
  | { op: 'length'; list: Expr; id?: string }
  | { op: 'at'; list: Expr; index: Expr; id?: string };
export type Statement =
  | { op: 'graph'; graphId: string; id?: string }
  // 2026-12-09：「常驻属性修正」带「运算」（+ − × ÷ % 下限 上限，缺省按属性推断：diceMultiply＝×、其余＝＋）；
  // 合并顺序与「能力固定最后」在 shared/statRules.ts，语句只带这份收集用的记录。
  | { op: 'passiveModifier'; stat: PassiveStat; operator?: StatOperator; amount: Expr; target?: Expr | 'all'; id?: string; purposes?: string[]; faces?: string[] }
  // FB-021（复验改进）：限制骰子点数的独立常驻节点——不再挤在「常驻属性修正」的数值输入里。
  | { op: 'restrictDiceFaces'; target?: Expr | 'all'; faces?: string[]; purposes?: string[]; id?: string }
  // FB-056：两个「使用卡片」相关的常驻节点。都只在常驻图里出现，条件写死在 config（没有表达式端口），
  // 判定与措辞都在 src/shared/cardUseRules.ts，引擎与界面共用一份。
  | { op: 'restrictCardUse'; target?: Expr | 'all'; mode: 'cannot' | 'canOnly'; cardType?: 'all' | CardType; hyper?: 'all' | 'yes' | 'no'; costMin?: number; costMax?: number; levelMin?: number; levelMax?: number; tags?: string; tagMode?: 'any' | 'all'; conditionGraphId?: string; id?: string }
  | { op: 'adjustCardCost'; target?: Expr | 'all'; mode: 'add' | 'multiply'; amount: Expr; conditionGraphId?: string; id?: string }
  // FB-131（真人 2026-12-05）：常驻「伤害调整」——调这个单位造成 / 受到的伤害（二选一，direction 下拉）。
  // 运算与数值端口在节点上，范围勾选（attack＝战斗结算、effect＝其余非战斗伤害，空数组＝两类通用）与
  // 上下限（-1 不限）都写在 config；判定、合并顺序与措辞在 src/shared/damageRules.ts，引擎与界面共用一份。
  | { op: 'adjustDamage'; target?: Expr | 'all'; direction: DamageDirection; operator: DamageOperator; amount: Expr; scopes?: DamageScope[]; min?: number; max?: number; id?: string }
  // FB-058：常驻「属性固定」。与常驻属性修正同一条收集通道、同一种收件人口径（默认挂作者自己），
  // 但结算排在那笔合计之后：有固定值就直接顶掉「角色基础 + 状态修正 + 常驻修正」的结果（见 shared/statFixes.ts）。
  | { op: 'fixStat'; stat: FixableStat; amount: Expr; target?: Expr | 'all'; id?: string }
  // FB-066（真人 11-13 01:19）：泛用的限时属性调整。内部授予一份引擎自带的储备（shared/statTuning.ts），
  // 层数＝调整幅度的绝对值、方向由增减决定，所以现成的常驻收集通道直接把它算进读数；到期与结束走现成储备规则。
  | { op: 'adjustStatTimed'; target: Expr; stat: FixableStat; amount: Expr; duration: Expr; unit: DurationUnit; id?: string }
  | { op: 'grantReserve'; target: Expr; reserveId: string; duration: Expr; layers: Expr; id?: string }
  | { op: 'endReserve'; target: Expr; reserveId: string; id?: string }
  | { op: 'consumeReserve'; target: Expr; reserveId: string; mode: 'layers' | 'duration'; amount: Expr; id?: string }
  | { op: 'set'; name: string; value: Expr; id?: string }
  | { op: 'remember'; name: string; value: Expr; scope?: 'card'; id?: string }
  // FB-020：在手触发记录与手牌标记；标记写入卡片实例的 __marker 文本。
  | { op: 'setMarker'; value: Expr; id?: string }
  | { op: 'revive'; target: Expr; hp: Expr; id?: string }
  | { op: 'knockOut'; target: Expr; id?: string }
  | { op: 'battle'; target: Expr; id?: string }
  // DEV-295（真人 2026-12-31）：「目标检测/升级」——让指定玩家进行一次 Norma 检测，与停在家园格那次一样；
  // `ignoreGoal`（缺省 false）＝无视目标对照、始终视为达成（星星与胜利数照样不动）。
  | { op: 'normaCheck'; target: Expr; ignoreGoal?: boolean; id?: string }
  | { op: 'transferCard'; target: Expr; card: Expr; id?: string }
  // FB-061：手牌上限已经是角色属性，改它走常驻修正 / 属性固定 / 限时属性调整，不再走这颗「调整属性」。
  | { op: 'change'; target: Expr; stat: 'hp' | 'stars' | 'wins' | 'maxHp'; amount: Expr; id?: string }
  | { op: 'heal'; target: Expr; amount: Expr; id?: string }
  | { op: 'damage'; target: Expr; amount: Expr; id?: string }
  | { op: 'draw'; target: Expr; count: Expr; mode: 'draw' | 'take'; id?: string }
  | { op: 'giveCard'; target: Expr; cardId: string; id?: string }
  | { op: 'discard'; target: Expr; count: Expr; id?: string }
  // FB-018 卡组操作：查看/移动公共牌堆顶部的卡片实例、把实例或定义放回牌堆顶/底、整堆洗切。
  | { op: 'deckToHand'; target: Expr; cards: Expr; id?: string }
  | { op: 'deckToDiscard'; target: Expr; cards: Expr; id?: string }
  | { op: 'addToDeck'; cards?: Expr; cardId?: string; position?: 'top' | 'bottom'; id?: string }
  | { op: 'shuffleDeck'; id?: string }
  | { op: 'move'; target: Expr; panel: Expr; id?: string }
  | { op: 'panel'; panel: Expr; panelType: PanelType; id?: string }
  | { op: 'if'; condition: Expr; then: Statement[]; else: Statement[]; id?: string }
  | { op: 'repeat'; count: Expr; body: Statement[]; id?: string }
  | { op: 'while'; condition: Expr; body: Statement[]; id?: string }
  | { op: 'forEach'; list: Expr; name: string; body: Statement[]; id?: string }
  /**
   * 「玩家选择」。`optional`（缺省 false）＝这颗节点可以「不选」：设为 true 后玩家能在不选择任何选项的
   * 状态下完成这次选择（节点图上多出「已选择 / 未选择 / 然后」三个执行出口，见 graphRuntime 与 compiler），
   * 不选时变量拿到 CHOICE_SKIP_VALUE（节点图在「结果」端口处归一成空值）。旧语句没有这个字段，
   * 读出来就是 false＝必须选一项（与从前一致）。
   * `operator`（真人 2026-12-15，缺省＝效果拥有者）＝「操作者」：由这位玩家来进行选择——pending 挂在
   * 他身上、选项只下发给他（效果拥有者与其他席位看不到选项，只看到「某人正在选择」）。没接这个端口
   * （或接出来是空值）就照旧由效果拥有者选择，旧语句与旧作品都没有这个字段，行为与从前一致。
   */
  | { op: 'choose'; options: Expr; name: string; label: string; optional?: boolean; operator?: Expr; id?: string }
  // FB-149：「玩家选择（多选）」——choose 的多选版：value 是被选项组成的**列表**；min / max（下限 / 上限，
  // 缺省 1 / 256）决定挑几项，运行期夹到选项数。min=0 时界面给「不选择」（结果＝空列表）——这就是旧
  // optional 那颗的替代品，所以本语句没有 optional、也没有 chosen / skipped 分支（只有一个 next）。
  // operator（操作者）与 choose 同一条口径。
  | { op: 'chooseMany'; options: Expr; name: string; label: string; min?: Expr; max?: Expr; operator?: Expr; id?: string }
  // FB-057：「公开列表」——列表对全部席位可见，其中由 target 指定的那个人选（不接＝没人能选、纯展示不阻塞）。
  // 选择者那条路径与 choose 完全一致（卡片选项照样走卡片专用弹窗），别人那份只能看不能选。
  | { op: 'choosePublic'; options: Expr; target?: Expr; name: string; label: string; id?: string }
  // FB-149：「公开列表（多选）」——choosePublic 的多选版（min / max 与「结果是列表」同上）；target（选择者）同口径。
  | { op: 'choosePublicMany'; options: Expr; target?: Expr; name: string; label: string; min?: Expr; max?: Expr; id?: string }
  /**
   * 「展示列表」（真人 2026-12-12）：像「公开列表」，但这份列表**只展示给 target 指定的那一个人**，
   * 而且只是展示——对方不从中挑选项，界面只留一枚「确认」，按下（提交 CHOICE_SKIP_VALUE）才继续后续效果。
   * 没有变量可写（没有结果）。
   * `target`（DEV-212，真人 2026-12-16，缺省＝效果拥有者）＝「玩家」：接了由那位玩家来看并按「确认」；
   * 没接（或接出来是空值）默认由效果拥有者来看，与「玩家选择」的「操作者」统一。旧语句都带着这个字段。
   */
  | { op: 'displayList'; options: Expr; target?: Expr; label: string; id?: string }
  // FB-138（真人 2026-12-14）：「随从」三颗动作节点。获得时把节点上的配置复制进随从实例；
  // 交换与失去只认实例上的标记（交换没勾「可交换」时报错点名）。
  | { op: 'grantFollower'; target: Expr; characterId: string; battleMode?: FollowerBattleMode; scopeDef?: boolean; scopeAtk?: boolean; share?: boolean; swap?: boolean; revive?: boolean; id?: string }
  | { op: 'swapFollower'; target: Expr; id?: string }
  | { op: 'loseFollower'; target: Expr; id?: string }
  | { op: 'log'; text: string; id?: string }
  /** FB-032：「弹窗提示」——与 log 同样不改游戏状态，只是除了留一条日志外还在画面中央弹一次文字。 */
  | { op: 'playMusic'; music: Expr; id?: string }
  | { op: 'notice'; text: string; id?: string }
  /**
   * FB-121（真人 2026-11-30，`DEV-141`）：「展示特效」——在棋盘上播**一次**简单特效，
   * 与「弹窗提示」同一档：不动数值、不改流程、也不产生等待（连演出队列都不进，见下面 `EffectFlash` 那段）。
   * 五个字段都是**节点属性里的代码**（不是表达式），三个端口才是表达式：`target`＝挂在谁身上、
   * `panel`＝落在哪一格、`text`＝文字档那行短文本。全部可选：留空就走「挂在触发者身上」那条退让。
   */
  | { op: 'showEffect'; effect: EffectFlashKind; power?: EffectFlashPower; tone?: EffectFlashTone; anchor?: EffectFlashAnchor; text?: Expr; target?: Expr; panel?: Expr; id?: string }
  /**
   * DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
   * 一条特效含数个段按偏移排先后」）：「自定义特效」——自足节点，不借展示特效的档位与退让梯子。
   * `paramCount`（0–8）驱动任意值输入端口；脚本是受限 JS 函数体（拿 ctx 与 helpers，返回
   * `{durationMs, steps?}`，口径全在 `shared/customEffectRuntime.ts`）——**一条特效＝一条时间线**：
   * `steps` 是复数段（棋盘／全屏绘制段或镜头段），按各自 `delayMs` 排先后、窗口重叠即组合。
   * 引擎执行到它时把脚本跑完、把解析好的 steps／durationMs 挂进 customEffect 演出下发（客户端只画不跑）。
   * `params` 仅运行期由端口喂入、不落盘。
   */
  | { op: 'customEffect'; paramCount?: number; css: string; markup: string; script: string; params?: Record<string, Value>; id?: string };
export interface Script { event: Hook; body: Statement[]; turnScope?: TurnScope; id?: string }
export interface PassiveEffect { target?: PassiveTarget; body: Statement[]; id?: string }
/**
 * FB-120（真人 2026-11-30，`DEV-136`；同日 14:0x 第二轮拆层，`DEV-137`）：「持有期间」挂在玩家身上的
 * **常驻展示**，形态拆成**载体 × 动作**两层，效果数是乘出来的（载体 5 种 × 动作 7 种），加新动作只多一条
 * keyframes 与一条减动效豁免，不必再往一个枚举里穷举。
 *
 * **载体 `style`**（这一颗摆成什么样，都只画不判）：
 * - `badge` 徽标＝一枚图标贴在棋子上方（图像档不垫底板，画不画底板见 `displayEffects.ts` 的 `plate`）；
 * - `aura` 光环＝徽标外再套一圈席位色实线环（那一圈是「挂在谁身上」唯一的颜色出口）；
 * - `orbit` 环绕＝**三颗图标粒子**沿棋子正圆外沿等分、整圈极缓自转，**中央不再放徽标**——
 *   按真人澄清「把图标本身作为粒子特效使用（在角色图标旁边当作光环一样）」，粒子用的就是作品图／那行短文本／名字首字；
 * - `drift` 飘落＝**同样不放徽标**（真人 2026-11-30 14:5x：「改为在玩家图标周围飘落，而不是再产生一个角标」），
 *   三颗图标粒子分布在角色图标上方与两侧、各自缓缓落下并淡出、彼此错相位；
 * - `sparkle` 与 `float` 是**旧值**，都从第二轮起不再作为选项出现在工坊里：
 *   `float`（第一轮的「漂浮」）读成「徽标＋上下漂浮」动作，`sparkle`（第一轮的「星点」，也就是真人说那种
 *   「在图标旁边添加粒子」）读成普通徽标——**旧包照样读得出、不判死，也不迁移、不回写存量数据**。
 *
 * **动作 `motion`**（这一颗怎么动；**不写＝静止**）：`float` 上下漂浮／`sway` 以顶为轴左右摆／
 * `breathe` 整体呼吸缩放／`blink` 明暗呼吸／`tremble` 极小幅度高频颤动／`wipe` 一道斜向高光横扫／
 * `spin` 整颗绕自身中心自转。真人 14:1x 明确**文本档照样适用自转，不用替它考虑可读性**，所以没有「文本退成摇摆」那种特化。
 *
 * 内容来源**二选一不许混**：`image`＝复用这件作品自己的图，`text`＝作者那行短文本（粒子档也一样，一行字就是粒子）。
 * 动画口径照旧：**不挂任何闸门**——不受顶部「游戏节奏」三档影响，也不受系统减少动效压制（真人原话「该功能不影响游戏节奏，暂不加开关」）。
 * **只有两类作品读它**：储备效果（独立储备与卡片／角色名下的卡内储备）与卡片类型＝GIFT；其它种类带着这条不报错、不生效、工坊也不显示控件。
 * **规则上没有任何意义**——不参与判定与结算、不进节点语言的「获取属性」、AI 编写效果也读不到；与 `nameRuby`／`flavorText`
 * 同一类可选字段：旧作品与旧内容包没有这一条照常通过校验，四个内部版本号与 `CONTENT_VERSION` 一律不动，
 * 旧版读到整条会被 zod 静默剥掉（只是不显示，不会判死）。
 */
export type WorkDisplayCarrier = 'badge' | 'aura' | 'orbit' | 'drift';
/** 留在数据里但不再作为选项的两个旧值：`float` 归进动作层、`sparkle` 读成普通徽标（见上面那段）。 */
export type WorkDisplayLegacyCarrier = 'float' | 'sparkle';
export type WorkDisplayStyle = WorkDisplayCarrier | WorkDisplayLegacyCarrier;
export type WorkDisplayMotion = 'float' | 'sway' | 'breathe' | 'blink' | 'tremble' | 'wipe' | 'spin';
export type WorkDisplaySource = 'image' | 'text';
export interface WorkDisplay { style: WorkDisplayStyle; motion?: WorkDisplayMotion; source: WorkDisplaySource; text?: string }
/**
 * FB-137（真人 2026-12-14「给全局效果增加场地特效」，`DEV-192`）：**场地特效**——全局效果
 * （`kind:'global'`）与 FB-143 场地卡（`cardType:'field'`）共用的一版全新展示系统：不再复用储备效果那节「持有期间的展示」（那节的粒子
 * 都挂在玩家棋子上，而全局实例的持有者是 `__global` 占位符、棋盘上一颗也画不出来），而是
 * **作用整张地图**、突出「环境／氛围」感的常驻特效（天气那一族）。真人两轮拍板的口径：
 * - **八种**：雨／雪／雾／星夜／萤火五件矢量 ＋ 图文三件「图标飘落」「图标上浮」「横幅文本」
 *   （图文三件的内容来源与退让梯子照 FB-120 那套：文本档留空→作品图像→作品名首字）；
 * - 追记拍板 2026-12-14（同日看完实机视图）：**删「落叶」**那一种；图标飘落／图标上浮两件把
 *   图标／文本放大到约两倍（边长 9–12 → 18–24）；横幅文本那一帧**层级调低**——画在格子下方、
 *   地图背景图片上方（单独一组，不再压棋子）；
 * - **配色七档全留**（`EffectFlashTone`）：席位色那一档解析为**当前回合玩家**的席位色（全局没有持有者），
 *   颜色随回合切换——真人明确选的就是这一档；
 * - **不设强度档**：密度每类固定调好；**同种多份合并成一帧**、密度随总层数增强、封顶三档
 *   （1×／1.5×／2×）；**异种上限三类**——只画最新获得的三类，超出当场不画；
 * - **罩住整块显示区域**（svg 视口，含棋盘外留白、随镜头走，DEV-153 那把尺）、画在**棋子上方**（半透明）；
 * - **节奏闸门不压**：与 FB-120 徽标三条循环动画同一口径，CSS 里点名豁免（节奏「无」／系统减动效／
 *   验证夹具都压不住），照画且循环照转。
 * 层序按种类固定（与获得顺序无关）：雾（氛围蒙版）在最底 → 雨／雪／图标飘落／图标上浮 →
 * 萤火／星夜最上；横幅文本例外（追记拍板见上）单独一组画在**格子下方、地图背景图片上方**。
 * 数据与几何在 `shared/fieldFx.ts`，画法在 `components/Board.tsx`。
 * **只对 `kind:'global'` 与 `cardType:'field'` 生效**：储备作品带着这一条不画（与卡片带 display 的惰性口径一致，不报错不迁移）。
 * FB-143：场地卡展开后作为最新一份来源参与合并/封顶，席位色解析为展开这张场地卡的使用者席位色。
 * 可选字段：旧作品与旧内容包没有照常通过校验，四个版本号不动（FB-143 因新增 cardType 升 CONTENT_VERSION 8）。
 */
export type FieldFxKind = 'rain' | 'snow' | 'fog' | 'stars' | 'firefly' | 'iconFall' | 'iconRise' | 'iconBanner';
export type FieldFxSource = 'image' | 'text';
export interface FieldFx { kind: FieldFxKind; tone: EffectFlashTone; source: FieldFxSource; text?: string }
export interface ContentBase {
  effectGraph?: import('./graph/types').EffectGraphDocument;
  id: string; kind: ContentKind; name: string; description: string; author: string; revision: number;
  flavorText?: string;
  /**
   * 作品名「注音」：排在作品名上方的一行小字（日文中常见的读法标注样子）。
   * **规则上没有任何意义**——不参与结算、不进节点语言的「获取属性」、AI 编写效果也提不到它，
   * 只在明细标题与完整卡面（工坊实时预览、对局手牌「展开」档、等待室角色卡、首页随机作品）显示，
   * 缩略卡面（手牌「紧凑」档、卡片选择弹窗）与作品库列表都不显示。
   * 与 flavorText 同类：可选，旧作品与旧内容包没有这一条照常通过校验，四个版本号一律不动。
   */
  nameRuby?: string;
  image?: string; scripts: Script[]; workspace?: Record<string, unknown>;
  /** FB-019：作品标签。规则上没有额外含义，只供判断节点（属性包含）与列表筛选使用；旧作品缺省即无标签。 */
  tags?: string[];
  /**
   * FB-120：这件作品**被持有期间**的常驻展示（详见上面 `WorkDisplay` 那段口径）。
   * **缺省＝没有**：棋盘与侧栏都不多东西，正是「作者配了才有」那条拍板；所以这一族**没有** `'none'` 那个取值，
   * 工坊里的「不显示」就是把整条清掉。只有储备效果与 GIFT 卡读它，其余种类带着也不生效。
   */
  display?: WorkDisplay;
  /**
   * FB-040 原作者保护：只读导入标记。带这个标记的作品不能编辑、复制或再导出，
   * 但可以删除，也会被相同 ID 的新版本覆盖；旧作品与旧内容包都没有这个字段。
   */
  locked?: boolean;
  passiveEffect?: PassiveEffect;
  passive?: Partial<Record<PassiveStat, number>>;
  passiveTarget?: PassiveTarget;
}
export interface CardDefinition extends ContentBase {
  /**
   * 卡片自带的音乐属性（本波把这一条从角色／地图放开到全部作品）。
   * 触发时机按卡片类型分流：普通卡（含旗帜）＝**使用时**，礼物（GIFT）＝**获得时**，
   * 陷阱＝**触发时**（不是布防那一刻）。FB-143：场地卡展开时按
   * 卡片音乐 → 使用者角色音乐 → 地图音乐 → 停止 的回退链切换（即使卡片没配音乐也走这条链）。
   * 其余卡片没有配置就完全不改动当前音乐——不套用地图音乐、也不停止。
   * 可选，旧作品没有即「没有音乐」，四个版本号与 CONTENT_VERSION 一律不动。
   */
  music?: import('./music').Music;
  kind: 'card'; cardType: CardType; cost: number; level: number; maxCopies: number; hyper: boolean;
  /**
   * DEV-205（真人 2026-12-15）：「起步卡」——与 Hyper 同类的特殊卡片（**互斥**：勾上起步卡就不再是 Hyper 卡）。
   * 它不占卡组牌位：每副卡组只能投入 **1 张**，放在与卡组相独立的起步槽里（卡组规定 10 还是 20 张都一样）；
   * 投入的起步卡开局**必进对应玩家的起手手牌**，占 1 个起始手卡位（房间设置「开局手卡数量」为 0 时不能投，
   * 「允许使用起步卡」关闭时同理）。进入弃牌堆时**从游戏中移除**：不进弃牌堆、不计弃牌堆张数、不洗回卡组。
   * 可选字段：旧作品与旧内容包没有 ＝ 不是起步卡，四个版本号与 CONTENT_VERSION 一律不动。
   */
  starter?: boolean;
  /**
   * 「可以在战斗中使用」：勾上的**非战斗卡**会进战斗那张秘密选卡窗口的候选，在战斗里当战斗卡打出去。
   * 它只是多开一个使用场合，**不会因此变成战斗卡**——卡片类型、明细里的类型标签、陷阱与旗帜的落点、
   * 「使用卡片限制」按类型的判定、「使用卡片」节点那句「战斗卡只能在战斗中使用」全都照原类型走；
   * 反过来，战斗卡不看这一条（它的类型本来就要求在战斗里用）。
   * 可选，旧作品与旧内容包没有这个字段即「没这个能力」，所以四个版本号一律不动（旧版读到也只是把这一条剥掉）。
   */
  battleUsable?: boolean;
  /**
   * 「动态费用」的开关（真人 2026-11-19 提的这条，复验时改成「始终可以勾选」）。
   * 勾上之后这张卡的费用不读 `cost` 那格，而由本作品那张**专属**的「费用计算」子图（`costGraphId`）现算：
   * 引擎按固定端口 ID 喂三个参数（使用者 / 这张卡 / 卡面费用，见 `shared/cardCost.ts`），
   * 取它的**第一个输出**作为基础费用（向下取整、不足 0 按 0），之后才轮到常驻的「使用费用修正」。
   * 关掉这一条只把那张图**藏起来**：图本体与 `costGraphId` 都留在作品里，再勾上用的还是同一张。
   * 极端状态（图没了、跑出错、返回非数字、递归回到这张卡自己的费用）一律按 **0** 结算，不报错也不禁用作品。
   * `cost` 那格仍然有用：它是喂给那张图的「卡面费用」参数，也是没勾上这条时的费用；
   * 作品库里按星星筛选与排序照它比（局外没有对局状态，卡面改显示「不定」）。
   * 两个字段都是可选的：旧作品与旧内容包没有 ＝ 固定费用，四个版本号与 `CONTENT_VERSION` 一律不动。
   */
  dynamicCost?: boolean;
  /**
   * 那张专属「费用计算」子图的 ID（`effectGraph.graphs[].id`，`kind === 'function'`）。
   * 第一次勾上 `dynamicCost` 时由工坊**自动生成**：三个入参端口与那个数值输出都预先备好，
   * 默认还把「卡面费用」接到了输出上（所以刚勾上时费用与从前一模一样）。
   * 作者不能挑别的图当费用来源、也删不掉它（工坊「图设置」里那颗删除对它是禁的）；
   * 生成过就一直留着，关掉勾选只是隐藏。判定与生成的那张图都在 `shared/cardCost.ts`。
   */
  costGraphId?: string;
  /**
   * FB-148（真人 2026-12-21）：「显示数字」——动态费用的显示子设置（默认关闭）。
   * 勾上之后，读不到现算费用的卡面（工坊实时预览、卡片明细、分享清单、卡片选择弹窗、等待室构筑行）
   * 不再写「不定」，改显示这张卡「费用」那格的数字后面加一个问号（如「3？」），仍然排斜体；
   * 对局手牌照旧显示引擎现算的数字、不加问号。只在「费用来自动态计算」勾上时才读；
   * 关掉那一条后工坊里这颗勾选框收起，但勾的值留在作品里（不生效，再勾上动态费用还在）。
   * 可选字段：旧作品与旧内容包没有它 ＝ 关闭，四个版本号与 `CONTENT_VERSION` 一律不动。
   */
  costShowNumber?: boolean;
  /**
   * FB-143：场地卡展开后给整张地图施加的场地特效（与全局效果的 fieldFx 共用同一份数据/合并/封顶/层序口径）。
   * 只有 `cardType === 'field'` 读它；可选字段，旧作品与旧内容包没有照常通过校验。
   */
  fieldFx?: FieldFx;
  /**
   * FB-143：场地卡展开后的背景图片（口径见上面 `FieldBackground`）。可选字段，旧作品与旧内容包没有照常通过校验。
   */
  background?: FieldBackground;
  inlineReserves?: ReserveDefinition[];
  /** DEV-241：附加的独立主动效果（仅礼物卡可带，角色见 CharacterDefinition）。 */
  activeIds?: string[];
}
export interface CharacterDefinition extends ContentBase {
  /**
   * FB-077（真人 2026-11-13 22:14）：这条现在是**野怪与 Boss 的「起始持有星星」**——玩家角色不再接受它，
   * 载入时那一份会被丢掉（`shared/content.ts` 的 validatePack），真人席位开局几颗星改由等待室那份
   * 「对局设置」统一给（`shared/matchSettings.ts`，FB-076）。所以它改成可选：旧包与旧作品库里野怪 / Boss
   * 那份照常读，玩家角色那份被丢掉之后也不留一个「 undefined 但其实曾经有」的坑。
   */
  music?: import('./music').Music;
  kind: 'character'; role: 'player' | 'wild' | 'boss' | 'follower'; hp: number; handKeep: number; cardUses: number; atk: EffectNumber; def: EffectNumber; evd: EffectNumber; rec: EffectNumber; hyperId?: string; stars?: number;
  /**
   * FB-054：角色也能拥有卡内储备，字段名、16 项上限与「ID 全局唯一」判定与卡片一字不差。
   * 只有该角色那一圈能授予它——本体与它名下每一份内置储备共用这一圈，互相都能授予（别的作品只能查询 / 消耗 / 结束），随角色本体存储与导出，
   * 不在作品库单独成项。旧角色作品缺省即没有，四个版本号一律不动。
   */
  inlineReserves?: ReserveDefinition[];
  /** DEV-241：附加的独立主动效果（≤3）。 */
  activeIds?: string[];
}
export interface ActiveDefinition extends ContentBase {
  kind: 'active';
  /** DEV-241：通常＝待机阶段使用；战斗＝战斗选卡窗口使用。 */
  activeType: 'normal' | 'battle';
  /** DEV-241：小图标字符（单字符/emoji，含代理对），不使用作品图片；缺省＝✦。 */
  icon?: string;
  level: number;
  cost: number;
  /** DEV-241：使用次数上限；'infinite'＝∞。 */
  maxUses: number | 'infinite';
  /** DEV-241：冷却时间；'infinite'＝∞（永不自动恢复）。 */
  cooldownAmount: number | 'infinite';
  cooldownUnit: 'turn' | 'round';
}
export interface Panel { id: string; x: number; y: number; type: PanelType; exits: string[]; label?: string; warpGroup?: number; multiplier?: number }
export type FieldEvent = 'regeneration' | 'charity' | 'randomWarp' | 'miracle' | 'airRaid' | 'battlefield' | 'mineLayer' | 'sprint' | 'homeRoulette' | 'freeze' | 'goo' | 'amplify' | 'backtrack' | 'bomber' | 'confusion' | 'mystery' | 'treasure' | 'spores';
export interface MapPoint { x: number; y: number }
export interface MapPlacementBounds { left: number; top: number; right: number; bottom: number }
/**
 * DEV-173（真人 2026-12-09）：地图的「背景图片」。作品文件**不保存图片本身**，只存这条配置——
 * 图片是一条网络连接（`url`），对局与编辑器各自在运行时按这条链接加载，再按缩放／平铺／位置摆成背景。
 * 摆放的几何全部在 `shared/mapBackground.ts` 一处算、`components/MapBackground.tsx` 一处画，
 * 对局棋盘（`Board.tsx`）与地图编辑器画布（`MapCanvas.tsx`）渲染的是同一份，所以两处显示相同。
 *
 * - `scale`：相对图片**原始尺寸**的等比缩放（0.01–10）。平铺＝平铺格尺寸按它放大缩小；单张＝图片尺寸按它放大缩小。
 * - `tile`：`true`＝把图片平铺满整块棋盘矩形；`false`＝只摆一张。
 * - `offsetX`／`offsetY`：位置。单张＝图片左上角相对棋盘矩形左上角的偏移（可为负、可摆到棋盘外）；
 *   平铺＝平铺格的相位偏移（整格周期内任意相移）。
 *
 * DEV-174（真人 2026-12-09 第二轮：「纯文本控制位置大小太难操作……添加简单的调整功能（例如说颜色蒙版）」）
 * 再加两项**可选**的简单调整（都缺省＝不动，旧数据没有照常）：
 * - `opacity`：整层背景的不透明度 0–1（缺省 1＝不透明）。对局与编辑器同一份。
 * - `tint`：颜色蒙版——`{ color, opacity }`（缺省强度 0.5）；**在＝开蒙版**，普通覆盖叠在图片上
 *   （平铺时蒙版矩形盖满棋盘矩形，与图片同进退）。
 * （同一波还加过 `brightness` 亮度——真人复验后说「没有反应……必要性不大可以直接去掉」，DEV-175 整条移除，
 * 数据面、渲染、界面与判据一起删干净；没提交过，存量作品里也没有。）
 *
 * 位置与大小在编辑器里还能直接在画布上操作（`MapCanvas.tsx` 的虚线框＝拖＝移动、四角手柄＝拖＝等比缩放，
 * 与文本框同一份字段），所以「太难操作」那一条不再只靠数字框。
 *
 * 与 `nameRuby`／`music` 同类：纯展示、不参与规则结算、AI 编写效果读不到；可选，旧作品与旧内容包
 * 没有这一条照常通过校验，四个版本号与 `CONTENT_VERSION` 一律不动（旧客户端读到整条会被 zod 剥掉，
 * 只是没有背景，不会判死）。图片加载失败或离线时两处都静默不画（编辑器状态行写明）。
 */
export interface MapBackgroundTint { color: string; opacity: number }
export interface MapBackground {
  url: string;
  scale: number;
  tile: boolean;
  offsetX: number;
  offsetY: number;
  /** DEV-174：整层背景的不透明度 0–1；缺省 1＝不透明。 */
  opacity?: number;
  /** DEV-174：颜色蒙版；缺省（没有这一条）＝不蒙版。 */
  tint?: MapBackgroundTint;
}
/**
 * FB-143：场地卡的「场地背景图片」——只存一条网络/绝对路径链接与可选的颜色蒙版（复用地图背景的校验口径），
 * 展开场地后按显示区域等比放大铺满（长边贴合、居中裁切），不随地图拖动；层级高于地图背景、
 * 低于棋盘内容。可选字段，旧作品与旧内容包没有照常通过校验。
 */
export interface FieldBackground {
  url: string;
  /** 与地图背景同一口径：缺省＝不蒙版，强度缺省 0.5。 */
  tint?: MapBackgroundTint;
}
export interface MapDefinition extends ContentBase {
  music?: import('./music').Music;
  kind: 'map'; panels: Panel[]; spawns: Record<string, string[]>; wildIds: string[]; bossId: string; events: FieldEvent[]; mineCardId?: string; sporeCardIds?: string[];
  titlePosition?: MapPoint;
  placementBounds?: MapPlacementBounds;
  background?: MapBackground;
}
export interface ReserveDefinition extends ContentBase {
  /**
   * 储备效果自带的音乐属性（本波放开到全部作品）。
   * 触发时机＝**获得时**：每次「授予储备」（含叠层刷新那一次再授予）都会换成这份音乐；
   * 没有配置就完全不改动当前音乐——不套用地图音乐、也不停止。
   * 可选，旧作品没有即「没有音乐」，四个版本号与 CONTENT_VERSION 一律不动。
   */
  music?: import('./music').Music;
  /**
   * FB-137（DEV-192）：这件作品生效期间给**整张地图**施加的场地特效（口径见上面 `FieldFx` 那段）。
   * **只有 `kind:'global'` 读它**：独立全局与卡内全局（`inlineReserves` 里 kind 为 global 的那份）都算；
   * 储备作品带着这一条不画、不报错、工坊也不给控件。缺省＝没有，棋盘上一颗不画——「作者配了才有」。
   * 实例生效的判定照旧是引擎那条：`owner:'__global'` 的储备实例存在即生效（到期／结束／消耗即撤），
   * 这一族只画不判，引擎、协议与存档一字不动。
   */
  fieldFx?: FieldFx;
  kind: 'reserve' | 'global'; stacking: 'cross' | 'stack'; unit: DurationUnit;
}
export interface SubgraphDefinition extends ContentBase {
  /**
   * 子图也带音乐属性（本波把这一条放开到全部作品），但子图没有「获得／使用」这类触发时刻，
   * 所以它**不会自动播放**——只是让五类作品的属性页长着同一份「音乐」设置区；
   * 真正要切歌仍走「播放音乐」节点或别类作品自带的时机。
   * 可选，旧作品没有即「没有音乐」，四个版本号与 CONTENT_VERSION 一律不动。
   */
  music?: import('./music').Music;
  kind: 'subgraph'; entryGraphId: string; effectGraph: import('./graph/types').EffectGraphDocument;
}
export type Definition = CardDefinition | CharacterDefinition | MapDefinition | ReserveDefinition | SubgraphDefinition | ActiveDefinition;
/**
 * FB-040 原作者保护：加密导出时挂在内容包上的口令校验值。
 * 不是加密——包里的作品数据仍是明文 JSON，任何人都能读、能只读导入；
 * 这里只存 salt 与 SHA-256(salt:密码) 的十六进制，密码本身不进文件，也无法从校验值反推。
 */
export interface PackLock { salt: string; hash: string }
export interface ContentPack { format: 'orange-forge'; version: number; name: string; definitions: Definition[]; lock?: PackLock; migrationIssues?: { id: string; message: string }[] }
export interface Catalog { cards: Record<string, CardDefinition>; characters: Record<string, CharacterDefinition>; maps: Record<string, MapDefinition>; reserves?: Record<string, ReserveDefinition>; subgraphs?: Record<string, SubgraphDefinition>; actives?: Record<string, ActiveDefinition> }
export interface CardInstance { uid: string; definitionId: string; blank?: boolean; generated?: boolean; originId?: string; /** FB-020 触发系统：卡片实例随牌堆流转的内部记录（含 __marker 手牌标记），仅宿主与拥有者可见。 */ memory?: Record<string, Value> }
export interface Status { id: string; sourceId: string; sourcePlayer: string; stat: string; amount: number; remaining: number; unit: 'turn' | 'chapter' | 'battle' }
/**
 * FB-138（真人 2026-12-14「引入随从功能」，DEV-191）：**代替玩家进入战斗、与玩家角色交换**的那一种单位。
 * - 挂在玩家身上（`Player.follower`，每人最多一份）；重复获得时弹选择「保留谁」，落选那份丢弃。
 * - 实例只有角色信息＋生命＋四属性＋状态＋ko/恢复字段——没有手牌、星星、等级、位置（跟随主人）。
 * - 五个配置标记（`battleMode`／`scopeDef`／`scopeAtk`／`share`／`swap`／`revive`）在「获得随从」那一刻
 *   从节点 config 复制进来，**交换不改变它们**（换的是角色身体，不是这份随从的配置）。
 * - `share`＝与主人共用一套手牌、储备与状态修正：随从参战时从主人手牌选战斗卡（星／等级／用卡限制按主人判），
 *   主人的储备效果与状态修正都作用在随从身上；不共用＝随从只有自己的状态与明确指向它的修正。
 * - `revive` 没勾时随从倒下＝移除：置 `removed` 后界面不再显示、查询不返回它；实例本体留到章节结束或
 *   下一次获得时再清（战斗收尾与日志里可能还按它的 ID 查名字，当场删掉会把那些读点打空）。
 */
export type FollowerBattleMode = 'none' | 'optional' | 'forced';
export interface FollowerInstance {
  id: string; characterId: string; hp: EffectNumber; statuses: Status[]; ko: boolean; recovery: EffectNumber;
  battleMode: FollowerBattleMode; scopeDef: boolean; scopeAtk: boolean; share: boolean; swap: boolean; revive: boolean;
  removed?: boolean;
}
export interface Player {
  id: string; name: string; characterId: string; seat: number; cpu: boolean; disconnected: boolean;
  hp: EffectNumber; stars: EffectNumber; wins: number; level: number; norma: 'stars' | 'wins'; position: string; home: string;
  hand: CardInstance[]; statuses: Status[]; ko: boolean; recovery: EffectNumber; cardsPlayed: number; turns: number;
  /** FB-138：这份随从（可选字段——旧存档与旧包没有＝没有，「获取随从」查不到它）。 */ follower?: FollowerInstance;
}
export interface Npc { id: string; characterId: string; hp: EffectNumber; stars: EffectNumber; statuses: Status[]; boss: boolean; defeats: number }
export interface Trap { card: CardInstance; owner: string; panel: string; hidden: boolean }
export interface ReserveInstance { id: string; definitionId: string; owner: string; remaining: number | 'permanent'; layers: number; chapterTick?: { chapter: number; player: string }; memory?: Record<string, Value> }
/**
 * FB-143：场上唯一生效的场地槽。新场地展开时旧场地失效（旧卡走 discardCard，不触发 onDiscard 钩子）；
 * 场地卡在手未展开时按旗帜同口径只响应 onPlay/onAcquire（onAcquire 只读记录），展开后全功率响应全部事件。
 * 可选字段：旧存档没有＝场上无场地，行为照旧。
 */
export interface FieldSlot { card: CardInstance; owner: string }
/**
 * 随视图下发的当前属性。实时视图由服务端按角色基础值、状态修正与常驻修正结算；
 * 演出快照只按角色基础值加状态修正近似（与 handKeep 同一做法），旧快照缺省时界面回退到卡面数值。
 */
export interface UnitCombat { maxHp: number; atk: EffectNumber; def: EffectNumber; evd: EffectNumber; rec: EffectNumber }

/**
 * FB-121（真人 2026-11-30 提的「由节点诱发的一次性特效」，`DEV-141`）：「展示特效」节点在棋盘上播的那一次特效。
 *
 * **首批四件**（真人 20:4x 圈的「四件套」，全部用现成的 SVG＋CSS 画，不引外部资源）：
 * `burst` 闪光爆芯／`ring` 扩散环／`rise` 光点上浮／`text` 文字飘升（最后一档读作者那行短文本）。
 * DEV-152（真人 2026-12-05「增加更多颜色与特效种类」）扩到**十件**：追加 `doubleRing` 双环反转／
 * `tileGlow` 格子亮起／`starRain` 落星雨／`starBurst` 星芒爆闪／`vortex` 漩涡／`beam` 光柱；
 * 配色同步从三档扩到七档（追加焰红／冰蓝／翠绿／幻紫）。
 *
 * **三种范围**（DEV-153，真人 2026-12-05「加一些不同性质的特效，如全屏范围的特效或是镜头特效」，结构 A2）：
 * 种类按 `EFFECT_FLASH_KINDS_BY_SCOPE` 分进**棋盘特效**（上面那十件，锚在单位／格子／画面中央）、
 * **全屏特效**（八件，罩住整块显示区域——svg 视口，宽屏下连棋盘边界外的留白一起罩住：`screenFlash` 全屏色闪／`shockwave` 整盘冲击波／`sweep` 斜向扫光／
 * `starStorm` 全屏星雨／`edgeGlow` 边缘流光／`vignette` 暗角聚焦／`impactLines` 放射冲击线／
 * `banner` 大字横幅——锚点钉死画面中央，属性页不出落点下拉）与
 * **镜头特效**（四件，动镜头本身、什么都不画：`shake` 震屏／`punchIn` 推近特写／`zoomOut` 拉远全图／
 * `panTo` 平移聚焦；其中震屏与拉远全图也不要落点）。范围由种类派生（`flashScopeOf`），**不另存一个字段**：
 * 属性页那颗「特效范围」下拉是虚拟的——换范围＝把种类换成该范围的第一件（`GraphEditor` 的 setConfig 那一处）。
 * 镜头通道同屏只有**一颗**（`admitCameraFlashes`：新来的替换旧的，旧的当场归位），不挤棋盘通道的六颗。
 *
 * **只画不判、也不产生等待**：这条不进 `PresentationData`——演出队列里每一项都要占一段停留、还会被
 * `blocksChoice` 按住玩家的待选择（真人原话「也不产生等待」，所以那条路整个绕开）。引擎落一条 `logHidden`
 * 的隐藏日志（照 `action:playMusic` 那条写法），特效数据挂在 `GameEvent.fx` 上随视图下发，
 * 界面按「播放头走到这一刻」画在棋盘层。判定、结算、流程与存档一律没碰，四个内部版本号也不动。
 *
 * 三条退让（⑨：解析不到就就地退让，**不抛错**，免得一颗装饰把作者这条效果剩下的节点全打断）：
 * 挂在单位但那个人不在棋盘上（野怪、已离场、引用为空）→ 退到触发者；触发者也不是玩家 → 退到画面中央。
 * 落在格子但那格不存在 → 退到触发者所在格；再退一步 → 画面中央。文字档留空 → 退成闪光爆芯。
 * 数据几何与档位全在 `shared/effectFlashes.ts`，画法在 `components/Board.tsx`，两边都不参与判定。
 */
export type EffectFlashKind =
  | 'burst' | 'ring' | 'rise' | 'text' | 'doubleRing' | 'tileGlow' | 'starRain' | 'starBurst' | 'vortex' | 'beam'
  // DEV-153：全屏特效八件（罩住整块显示区域，锚点钉死画面中央）。
  | 'screenFlash' | 'shockwave' | 'sweep' | 'starStorm' | 'edgeGlow' | 'vignette' | 'impactLines' | 'banner'
  // DEV-153：镜头特效四件（动镜头本身，画面上什么都不出现）。
  | 'shake' | 'punchIn' | 'zoomOut' | 'panTo';
/** 三种范围（DEV-153）：棋盘特效／全屏特效／镜头特效。由种类派生（`flashScopeOf`），节点上不另存这个字段。 */
export type EffectFlashScope = 'board' | 'fullscreen' | 'camera';
/** 强度三档（真人 20:4x：「时长或强度给两三个档位」）——同时改尺寸与时长，见 `FLASH_DURATIONS`／`FLASH_SCALES`。 */
export type EffectFlashPower = 'small' | 'normal' | 'large';
/** 配色七档：席位色（默认，跟挂在谁身上走）／暖金／冷白／焰红／冰蓝／翠绿／幻紫（DEV-152 追加后四种）。席位色之外不开放自由调色。 */
export type EffectFlashTone = 'seat' | 'gold' | 'white' | 'red' | 'blue' | 'green' | 'purple';
/** 落点三档：挂在单位／落在格子／画面中央（后两档与「弹窗」同位置，但仍不产生等待）。 */
export type EffectFlashAnchor = 'unit' | 'panel' | 'center';
/**
 * 引擎在节点执行那一刻**解析好**的特效数据（客户端不重跑表达式）：
 * `unit`／`panel` 是按上面的退让梯子落定的最终落点，两者都空＝画面中央；
 * `actor` 是触发者，只用来给 `tone: 'seat'` 找席位色（`unit` 那一档优先读被挂者的席位）。
 */
export interface EffectFlash { kind: EffectFlashKind; power: EffectFlashPower; tone: EffectFlashTone; anchor: EffectFlashAnchor; unit?: string; panel?: string; actor?: string; text?: string }
/**
 * DEV-228：「自定义特效」镜头指令——JS 脚本返回、引擎夹好（`customEffectRuntime.ts` 的
 * `clampCamera`）、`useCustomCameraFx` 驱动镜头。震屏＝整盘抖动按次数线性衰减；
 * glide＝镜头滑向给定坐标／缩放乘数／停留占比（x/y 缺省滑向落点、zoom 缺省不变）。
 */
export interface CustomCamera {
  shake?: { amplitude: number; cycles: number };
  glide?: { x?: number; y?: number; zoom?: number; holdShare: number };
}

/** DEV-228 重设计：「自定义特效」绘制段的范围——棋盘（锚在落点）／全屏（罩住显示区域）。镜头段走 `camera` 字段、不是绘制段。 */
export type CustomEffectStepScope = 'board' | 'fullscreen';
/**
 * DEV-228 重设计：「自定义特效」时间线里的一段——一个子特效。`delayMs`＝相对特效起点的开始偏移
 * （排先后），段窗口重叠即组合；`durationMs` 缺省＝到特效结束。`scope` 给绘制段（board／fullscreen）、
 * `camera` 给镜头段（shake／glide）。`at`／`color` 全由脚本给（落点／颜色不再走节点档位）。
 * `exitOverview`＝这一段要求镜头退出「全图」模式（解锁回玩家镜头）——全图锁着时镜头段本来不播，
 * 标上它就先退全图再播（真人 2026-12-22「该节点能控制镜头退出全图模式吗」）。
 */
export interface CustomEffectStep {
  delayMs: number;
  durationMs?: number;
  scope?: CustomEffectStepScope;
  markup?: string;
  css?: string;
  color?: string;
  at?: { unit?: string; panel?: string; x?: number; y?: number };
  camera?: CustomCamera;
  exitOverview?: boolean;
}
/** 引擎解析好下发的一条段（客户端只画不跑）：at→x／y、color 缺省落定、段时长补齐到整条内。 */
export interface CustomEffectCueStep {
  delayMs: number;
  durationMs: number;
  scope?: CustomEffectStepScope;
  markup: string;
  css: string;
  color: string;
  x?: number;
  y?: number;
  camera?: CustomCamera;
  exitOverview?: boolean;
}


export type PresentationData =
  | { type: 'move'; actor: string; path: string[]; method: 'walk' | 'warp' }
  | { type: 'roll'; actor: string; target?: string; purpose: string; raw: number; total: EffectNumber; dice: number }
  | { type: 'card'; actor: string; cardId: string; cost?: number }
  | { type: 'battle' | 'battleEnd' | 'attack' | 'defend' | 'evade'; damage?: { target: string; amount: number }; actor: string; target: string; battle?: { attacker: string; defender: string }; raw?: number; total?: EffectNumber }
  | { type: 'resource'; actor: string; resource: 'hp' | 'stars'; delta: number; source?: string }
  | { type: 'draw'; actor: string; count: number; source?: string }
  /** 弃牌与抽牌同为暗牌：只显示张数，不公开是哪张卡（视图里也只有弃牌堆张数，没有堆内容）。 */
  | { type: 'discard'; actor: string; count: number; source?: string }
  /** FB-144：移交卡片弹窗——actor＝收到卡片的那一席，from＝卡片原来的持有者。判别联合的新变体：旧客户端读到不认识的类型只是不弹这个窗（与 discard 那次同口径），四个版本号一律不动。 */
  | { type: 'cardTransfer'; actor: string; from: string; source?: string }
  /** FB-144：生成卡片弹窗——actor＝收到卡片的那一席，count＝这次生成的张数（「生成卡片」节点每次生成 1 张）。 */
  | { type: 'cardGenerated'; actor: string; count: number; source?: string }
  /** FB-138：随从的获得／失去／交换／复活弹窗。name 为结算时快照的随从角色名；actor 是随从实例 ID（界面按主人解析位置）。旧客户端读到不认识的类型只是不弹这个窗（同 FB-032／FB-053 口径）。 */
  | { type: 'follower'; actor: string; action: 'gain' | 'lose' | 'swap' | 'revive'; name?: string; source?: string }
  /** FB-022：储备效果的获得 / 结束 / 消耗 / 到期弹窗；name 为结算时快照的展示名。 */
  | { type: 'reserve'; actor: string; reserveId: string; name: string; action: 'gain' | 'end' | 'consume' | 'expire'; amount?: number; detail?: string; source?: string }
  /** DEV-244：主动效果使用弹窗（横幅格式）。actor＝使用那一席，name＝结算时快照的主动效果名（作品改名不影响旧记录）。 */
  | { type: 'activeUse'; actor: string; name: string; source?: string }
  /** FB-032：「弹窗提示」节点的演出——作者指定的文字原样显示一次，不影响任何规则结算。
   *  判别联合的新变体：旧客户端读到不认识的类型只是不弹这个窗（与 discard 那次同口径），四个版本号一律不动。 */
  | { type: 'area'; actor: string; region: import('./regions').Region }
  | { type: 'notice'; actor: string; text: string; source?: string }
  /**
   * DEV-228 重设计：「自定义特效」的演出 cue——引擎执行时已把脚本跑完，`steps` 是**解析好的最终值**
   * （at→x／y、color 缺省落定、段时长补齐；客户端只画不跑、CSS 按 `--fx-step-delay`／`--fx-step-duration`
   * 排先后与重叠，镜头段由 `useCustomCameraFx` 按偏移驱动）。进队列并等待：停留整条 durationMs（不乘节奏倍数）、
   * `blocksChoice` 压住待选择。旧客户端读到不认识的类型只是不弹（与 discard 同口径）。
   */
  | { type: 'customEffect'; actor: string; durationMs: number; steps: CustomEffectCueStep[]; source?: string }
  | { type: 'trapPlaced'; actor: string; text: string }
  /** FB-053：场地事件发动的弹窗。event 是 `FieldEvent` 代码，name 为发动时快照的中文名（作品改名也不影响旧记录）。 */
  | { type: 'fieldEvent'; actor: string; event: string; name: string; text: string; source?: string }
  /** FB-057：「公开列表」在**没指定选择者**时的全员展示（真人 2026-11-12 05:1x 第三条：窗口照样全员弹出、
   *  但没人能选、流程直接走「然后」）。items 复用选项那套字段（含 cardId / cardZone），
   *  所以观众看到的窗口与「其他人那份只能看的窗口」长得一样。判别联合的新变体：旧客户端读到不认识的
   *  类型只是不弹这个窗（与 FB-032 / FB-053 同口径），四个版本号一律不动。 */
  | { type: 'publicList'; actor: string; title: string; description?: string; descriptionKind?: ContentKind; items: { value: string; label: string; cardId?: string; cardZone?: CardZone }[] }
  | { type: 'turn' | 'ko' | 'revive' | 'norma' | 'victory' | 'boss'; actor: string; level?: number };
export interface GameEvent { snapshot?: import('./presentationState').PresentationSnapshot; presentation?: PresentationData; seq: number; chapter: number; text: string; kind: 'info' | 'roll' | 'card' | 'battle' | 'hp' | 'error' | 'norma'; player?: string; blockId?: string; sourceId?: string; graphDefinitionId?: string; card?: { id: string; name: string }; visual?: 'attack' | 'defend' | 'evade'; die?: number; /** FB-078（真人 2026-11-13 22:15）：这条事件照旧随快照下发（棋盘演出、轨迹、镜头都要按步走），但不进对局日志——移动每一步一条太碎，整段只在走完时写一条。 */ logHidden?: boolean; /** FB-121（真人 2026-11-30，`DEV-141`）：「展示特效」节点要播的那一次特效（口径见上面 `EffectFlash` 那段）。可选字段：旧存档与旧包没有＝没有特效，四个版本号一律不动；旧版客户端读不到这个字段只是不播（不像新节点那样会判死）。 */ fx?: EffectFlash }
export interface Battle { attacker: string; defender: string; choices: Record<string, string | null>; revealed: boolean; strike: number; attackRoll?: EffectNumber; currentAttacker?: string; currentDefender?: string; bonusWin?: boolean; resumeMovement?: number }
/** FB-027：卡片选项的来源区域代码（界面用 `CARD_ZONE_LABELS` 翻成「来源 · 卡组」这类标签）。 */
export type CardZone = 'ownHand' | 'otherHand' | 'deck' | 'discard' | 'trap' | 'banner' | 'field' | 'playing' | 'definition';
export interface PendingChoice { id: string; actor: string; areaPositions?: Record<string,{position:string;ko:boolean}>; area?: import('./regions').Region; kind: 'area' | 'standby' | 'recover' | 'path' | 'warpNode' | 'challenge' | 'home' | 'defense' | 'battleCard' | 'norma' | 'discard' | 'effect' | 'battleSide'; label: string; /** FB-138：「可选代替」那次选择自带的战斗上下文——答完照这份上下文开战斗（side＝当时要定夺的那一边）。 */ battle?: { attacker: string; defender: string; side: 'attacker' | 'defender'; followerId: string }; /** 真人追加（不入库）：触发这次选择的作品说明（卡片 / 储备效果等），没有写说明就没有这个字段，界面不显示。 */ description?: string; descriptionKind?: ContentKind; options: { value: string; label: string; primary?: boolean; /** FB-025：该选项是一张卡片，界面改用卡片专用弹窗（显示卡面、长按查明细），卡片不一定在选择者手牌里。 */ card?: boolean; /** FB-025：卡面对应的卡片定义 ID（界面据此渲染卡面；隐藏信息时不下发）。 */ cardId?: string; /** FB-027：这张卡片的来源区域（隐藏信息时不下发）。 */ cardZone?: CardZone; /** FB-136：同类玩家／格子列表在棋盘上选择，回答仍用 value。 */ boardTarget?: { kind: 'player' | 'panel'; id: string } }[]; /** FB-057：「公开列表」——这份选项除选择者（actor）外对全部席位可见，别人只能看不能提交。旧客户端读不到这个字段，观众仍看不到选项、选择者照旧能提交，行为回落成从前（四个版本号都不动）。 */ publicView?: boolean; /** 「玩家选择」设为「可选」后这一次选择可以不选：界面给出一枚「不选择」，提交的就是 CHOICE_SKIP_VALUE。旧客户端读不到这个字段，没有这枚按钮、照旧必须选一项。 */ optional?: boolean; /** 「展示列表」：这份列表只给 actor 看、只展示不挑选，界面只留一枚「确认」，提交的就是 CHOICE_SKIP_VALUE。旧客户端读不到这个字段，会照「玩家选择」的样子把选项列出来（对方挑了也照样完成，只是没有「确认」那一档）。 */ displayOnly?: boolean; /** FB-149：「玩家选择（多选）」／「公开列表（多选）」这一次选择要挑多项：multi（夹好后的下限 / 上限）决定要挑几项，界面据此给出多选弹窗、个数提示与「不选择」（下限 0 时）。旧客户端读不到这个字段，照单选的样子只挑一项。 */ multi?: { min: number; max: number } }
export const EVENT_FIELD_DEFAULTS = {
  eventActor: '', eventTarget: '', eventCard: '', eventCardUid: '',
  eventFromPanel: '', eventWinner: '', eventMethod: '', eventTrapOwner: '',
  eventHp: 0, eventLevel: 0, eventRollTotal: 0, eventDiceCount: 0,
  // DEV-133（真人 2026-11-30）：「获得此效果时」那条入口用来区分**新获得**与**叠层刷新**的参数，
  // 0＝这一次凭空多出一份实例，1＝在同一个持有者身上已有的那份实例上叠层（叠加型储备再授予一次）。
  // 数值而不是布尔：事件参数这套里可用的标量只有文本与数值两档（`EventData` 按默认值的类型推），
  // 与「结算后生命」「骰子数量」同一种写法，作者可以直接接「条件分支」比较。
  eventStacked: 0,
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」那条入口的事件参数——变化**后**的星星数，
  // 与「结算后生命」同一种写法；变化量本身走既有的「数量」（带符号：增加为正、减少为负）。
  eventStars: 0,
} as const;
export type EventField = keyof typeof EVENT_FIELD_DEFAULTS;
export type EventData = Partial<{
  [K in EventField]: typeof EVENT_FIELD_DEFAULTS[K] extends number ? EffectNumber : string;
}>;
export interface EffectContext { self: string; target: string; eventPlayer: string; amount: EffectNumber; panel: string; event?: EventData; reserveInstanceId?: string; battleParticipants?: [string, string]; /** FB-020：本次激活绑定的卡片实例（读取卡片记录 / 设置手牌标记时使用）；triggerRecord 表示正在执行在手触发记录（只允许记录类操作）。 */ cardInstanceId?: string; triggerRecord?: boolean; activeInstanceId?: string }
export interface Activation { sourceId: string; context: EffectContext; hook: Hook; cardUid?: string; triggeredTrap?: CardInstance; cost?: number; discard?: boolean; place?: 'trap' | 'banner' | 'field'; activeInstanceId?: string }
export interface ActiveInstance { id: string; definitionId: string; owner: string; source: { kind: 'character' | 'gift'; sourceId: string; sourceUid?: string }; uses: number; cooldownRemaining: number; usable: boolean; usesInfinite?: boolean }
export interface EffectSession {
  activation: Activation; answers: string[];
  /** FB-128: replay from the original private state, publishing only the newly executed segment.
   * Catalog/events are shared with the live game, and sessions never nest. Missing in old saves. */
  checkpoint?: { state: Omit<GameState, 'catalog' | 'events' | 'effect' | 'pending'>; nextId: number };
}
export type Task = { type: string; player?: string; target?: string; amount?: number; hookAmount?: EffectNumber; hookContext?: EffectContext; panel?: string; hook?: Hook; sourceId?: string; cardUid?: string; triggeredTrap?: CardInstance; /** FB-118（真人 2026-11-28 04:05：停在多人同格那一格时「应当可以对同格的每一个玩家都选择一次挑战」）：`challengeRound` 带着这份「同格还没交手过的人」名单排在这场战斗的流程之后，一场打完就照这份名单再问一轮，名单里的人各被问一次。旧存档读不到这个字段＝没有待复问的挑战，行为照旧（新增可选字段不升版本，同 DEV-126 那条口径）。 */ pool?: string[] };
export interface GameState {
  areaDisplay?: import('./regions').Region;
  capturePresentation?: boolean;
  music?: import('./music').Music | null;
  /**
   * FB-095（真人 2026-11-23 14:01：「现在游戏开始时玩家顺序与房间中的顺序一致，应当进行打乱」）：本局的
   * **出手次序**（席位 ID 表，长度等于席位数），开局那一刻抽一次，随存档与房间快照一起走。
   * 下面那个 `turn` 照旧是 `players` 的下标（服务端、界面、存档读它的地方一字未改），只是走位按这份表排；
   * 旧存档读不到这个字段就退回按席位顺序，也就是打乱之前的行为。不是作品数据、不进 `.ojpack`，四个版本号都不动。
   */
  turnOrder?: string[];
  /** 待执行的额外回合；旧存档缺省为空。 */
  extraTurns?: Record<string, number>;
  /** 额外回合期间保存最近一个正常回合的玩家。 */
  extraTurn?: boolean;
  normalTurnPlayer?: string;
  id: string; rules: string; catalog: Catalog; mapId: string; rng: number; chapter: number; turn: number; players: Player[];
  deck: CardInstance[]; discard: CardInstance[]; traps: Trap[]; banners: Trap[]; npcs: Npc[]; disabled: string[]; memory: Record<string, Record<string, Value>>;
  reserves?: ReserveInstance[];
  /** FB-143：场上唯一生效的场地（可选字段；旧存档没有＝无场地）。 */
  field?: FieldSlot;
  events: GameEvent[]; nextId: number; revision: number; tasks: Task[]; pending?: PendingChoice; effect?: EffectSession;
  /**
   * FB-076（真人 2026-11-13 22:13）：本局用的那份「对局设置」（开局星星、开局手牌、场地事件覆盖）。
   * 可选字段：旧 `rooms.json` 与旧对局存档里没有，读回 undefined 就按 `DEFAULT_MATCH_SETTINGS` 走
   * （0 星 / 3 张 / 照地图），正是它们当时的实际行为，所以续局不会因为这条改变局面。
   * 场地事件覆盖的实现是把清单写进**这份状态自己那一份地图副本**的 `events`（`createGame` 里做），
   * `engine/fields.ts` 照旧从 `catalog.maps[mapId].events` 读，一行判定都不用改。
   */
  settings?: MatchSettings;
  /** DEV-241：主动效果实例（角色开局生成，礼物卡跟随卡片实例）。 */
  actives?: ActiveInstance[];
  battle?: Battle; movement: number; movementSteps: number; movementOrigin?: string;
  /** FB-078（真人 2026-11-13 22:15）：这一次移动（从掷骰到走完）实际走了几步，只在走完时写一条日志用。
   *  与 `movementSteps` 分开——那个是全回合累计的 256 步防死循环计数，一轮不清零，直接用会多数。
   *  可选字段：旧 `rooms.json` 存档没有它，读回来当作 0（开局第一动之前本来也没走过格子）。 */
  movementRunSteps?: number; panelOverrides: Record<string, PanelType>; chapterOverrides: Record<string, PanelType>;
  activeFieldEvents: FieldEvent[]; bombs: { panel: string; chapter: number }[]; pickups: { panel: string; kind: 'stars' | 'hyper' | 'spore'; cardId?: string }[];
  chainSteps: number;
  bossActive: boolean; bossDefeated: boolean; bossScheduled: boolean; winner?: string; ended: boolean;
}
export interface PlayerSetup { id: string; name: string; characterId: string; deck: string[]; cpu?: boolean; /** DEV-205：这一席投入的起步卡（卡片定义 ID，可选；缺省＝不投）。 */ starter?: string }
export interface PlayerCommand { id: string; choiceId: string; value: string; /** FB-149：多选提交时带上的那组选项值（空数组＝「不选择」）。旧客户端没有这个字段；单选提交照旧只写 value。 */ values?: string[] }
/**
 * 「玩家选择」设为「可选」后，玩家点「不选择」时提交的答案值。它同时是引擎内部「这次没选」的标记：
 * 选择语句收到它就给变量写这个哨兵，节点图那侧据此走「未选择」出口、并在「结果」端口处归一成空值。
 * 选项的 id 由显示文本派生，`effectChoices` 会避开这个值，所以不会与真实选项相撞；
 * 旧客户端不认识它，永远提交真实选项。
 */
export const CHOICE_SKIP_VALUE = '__choice_skip__';
export interface PlayerView extends Omit<GameState, 'capturePresentation' | 'rng' | 'deck' | 'discard' | 'players' | 'tasks' | 'effect' | 'nextId' | 'traps' | 'battle' | 'memory' | 'chainSteps' | 'reserves'> {
  reserves?: Omit<ReserveInstance, 'memory'>[];
  players: (Omit<Player, 'hand' | 'follower'> & { hand: CardInstance[]; handCount: number; handKeep: number; cardUses: number; gifts: { definitionId: string; count: number }[]; combat?: UnitCombat; /** FB-138：这份随从的实时战斗显示（与玩家、野怪同一条通道）；被移除的不下发。 */ follower?: FollowerInstance & { combat?: UnitCombat }; /**
   * 手牌卡面那一枚星星与悬停说明的数据（FB-056）。`cost` 是**修正之后**的实付费用。
   * `dynamic` ＝ 这张卡的费用由它自己的计算子图现算（动态费用，真人 2026-11-19），界面据此换一句悬停说明；
   * `adjusted` ＝ 这份费用另外被常驻的「使用费用修正」改过，`from` 才是改动来源。
   */ cardCosts?: Record<string, { cost: number; from: string; dynamic?: boolean; adjusted?: boolean }>; cardBlocked?: Record<string, string>; actives?: ActiveInstance[] })[];
  npcs: (Npc & { combat?: UnitCombat })[];
  deckCount: number; discardCount: number; traps: { panel: string; owner?: string; card?: CardInstance }[];
  battle?: Omit<Battle, 'choices'> & { choices: Record<string, string | null> };
  you: string;
}
export interface LobbySeat { id: string; name: string; characterId: string; deck: string[]; connected: boolean; ready: boolean; /** DEV-205：这一席投入的起步卡（卡片定义 ID，可选；与卡组一样只对本人下发）。 */ starter?: string }
/** 被房主踢出或被清空房间时下发给当事人的提示，客户端据此退出房间界面。 */
export const KICKED_MESSAGE = t('engine.s98');
export const ROOM_CLEARED_MESSAGE = t('engine.s99');
/**
 * FB-029：局内文字聊天。随房间快照下发（不进对局事件、不进演出队列），
 * 真人席位与观战都能看到与发送。房间存档里保留最近 60 条，重启服务后接着看。
 */
export interface ChatMessage { id: string; from: string; name: string; text: string; at: number }
/**
 * FB-047：等待室里的作品分享改成「按作品挑」。
 * 一份提案＝某个席位提交给房间的一批作品（pack 是提交那一刻的快照），
 * 房主可以挑其中任意数量，落到两个不同结果：加入本局房间 / 加入自己的工坊。
 * status 记下这份提案最后被谁收走，仅供界面与流水提示；退回就是直接删掉。
 */
export interface ProposalItem { definition: Definition; hash: string }
export interface ContentProposal {
  id: string;
  /** 提交者会话 ID 与昵称（房主本轮没有提交入口，所以只会是别的席位）。 */
  authorId: string; authorName: string;
  pack: ContentPack;
  items: ProposalItem[];
  submittedAt: number;
  status?: 'room' | 'workshop';
}
export interface RoomView {
  id: string; name: string; hostId: string; seats: LobbySeat[]; mapId: string; catalog: Catalog; unavailableCards?: string[];
  /**
   * FB-047：待处理的分享提案（每项带完整定义与内容哈希，房主据此做版本冲突选择；
   * 与房内其它内容同级——房内作品本来就要明文下发给每个客户端，所以不额外泄密）。
   */
  proposals: { id: string; authorId: string; authorName: string; submittedAt: number; count: number; status?: 'room' | 'workshop'; items: ProposalItem[] }[];
  game?: PlayerView; running: boolean;
  /** 当前连接是观战席位（无游戏席位，只读跟随对局）。 */
  spectator?: boolean;
  /** 观战名单，供房间与对局界面提示「N 位观众」，房主可据此移出观众。 */
  spectators?: { id: string; name: string }[];
  /** FB-029：最近 60 条局内聊天（按时间先后）。 */
  chat?: ChatMessage[];
  /** 房主设置的思考限时（秒），0 / 缺省为不限时。 */
  turnTimer?: number;
  /**
   * FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」里的三项（开局星星数量、开局手牌数量、
   * 场地事件覆盖）。只有房主能改、开局之后锁死，所以只出现在等待室快照里；缺省 ＝ 默认那份
   * （0 星 / 3 张 / 照地图作品的 events），与这条之前一直的行为一致。
   */
  settings?: MatchSettings;
  /** 当前待操作的思考截止时间（服务器毫秒时间戳），仅在限时开启且有真人待操作时下发。 */
  pendingTimer?: { deadline: number };
}
export type ClientMessage =
  | { type: 'hello'; protocol: number; rules: string; build: string; name: string; token?: string; hostKey?: string }
  | { type: 'create'; name: string }
  | { type: 'join'; roomId: string }
  | { type: 'watch'; roomId: string }
  | { type: 'configure'; characterId: string; deck: string[]; ready: boolean; starter?: string }
  | { type: 'map'; mapId: string }
  /**
   * FB-076（真人 2026-11-13 22:13）：房主在等待室那块「对局设置」里改开局星星数量、开局手牌数量与
   * 场地事件覆盖。服务端只认这份里的合法取值（越界夹到边界、认不出退回默认），且只在**开局之前**收；
   * 开局之后与内容提案一样锁死（FB-047 那条「本局内容已经固定」同一口径），要改就重开一局。
   * 思考限时不在这条里——它仍走现成的 timer 消息，只是界面上搬进同一块面板。
   */
  | { type: 'matchSettings'; settings: MatchSettings }
  /** FB-047：席位把挑出来的作品提交给房间（整包快照 + 勾选项 ID，服务端只留勾选的那些）。 */
  | { type: 'propose'; pack: ContentPack; ids: string[] }
  /**
   * FB-047：房主处理一份提案。items = 本次勾选的作品 ID；adopt = 冲突作品要用哪一版
   * （'room' 表示用房间里现有那版）；keepBothCopies = 把本次未采用的冲突版本另存副本加入房间。
   * target 二选一：room = 只改房间内容，workshop = 写房主本机工坊（一律标成只读）。
   */
  | { type: 'proposeRespond'; proposalId: string; accept: boolean; target?: 'room' | 'workshop'; items?: string[]; adopt?: Record<string, string>; keepBothCopies?: string[]; adoptRoomAsCopies?: string[] }
  /** FB-047：房主从房间整体作品里挑一批加入自己工坊（与提案相互独立）。 */
  | { type: 'roomToWorkshop'; ids: string[] }
  | { type: 'start' }
  | { type: 'command'; command: PlayerCommand }
  /** FB-029：局内文字聊天（服务端清洗后随房间快照广播，最长 200 字）。 */
  | { type: 'chat'; text: string }
  | { type: 'catalog'; hashes: string[] }
  | { type: 'kick'; playerId: string }
  | { type: 'timer'; seconds: number }
  | { type: 'leave' }
  | { type: 'presented'; gameId: string; revision: number; seq: number; watching: boolean }
  | { type: 'ping' };
export type ServerMessage =
  | { type: 'welcome'; token: string; playerId: string; roomId?: string; rooms: { id: string; name: string; count: number; running: boolean }[] }
  | { type: 'room'; room: RoomView; catalogHashes: string[] }
  | { type: 'content'; entries: { hash: string; definition: Definition }[] }
  | { type: 'error'; message: string }
  /** FB-047：只发给当事连接的一句结果提示（提案已提交 / 已加入房间 / 已加入工坊并标成只读），不算错误。 */
  | { type: 'notice'; message: string }
  | { type: 'pong' };
