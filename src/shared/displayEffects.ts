import type { Definition, WorkDisplay, WorkDisplayCarrier, WorkDisplayMotion, WorkDisplaySource } from './types';

/**
 * FB-120（真人 2026-11-30，`DEV-136`）：**持有期间的常驻展示**——某位玩家带着某份储备效果、
 * 或手上持有 GIFT 卡期间，在他棋子旁边「一直在场」的那几颗小徽标，以及玩家面板里那条条目上的小徽。
 *
 * 这一族**只画不判**，与区域叠加层那一族同一条分工（判定在 `shared/regions.ts`，`RegionOverlay` 只画）：
 * 引擎一字未改，读的就是视图里现成的 `PlayerView.reserves`（已剥 `memory`、全员下发）与
 * `players[].gifts`（`{ definitionId, count }`），再加上 `game.catalog` 里那件作品的 `image`。
 * 所以没有新的状态字段、协议消息或存档形状要动，四个内部版本号也不动（口径见 `shared/types.ts` 的 `WorkDisplay`）。
 *
 * 与 `shared/tileMarkers.ts`（FB-080 那套格子标记）同一类写法：这份模块只管**数据与几何**——
 * 谁该有徽标、几颗、每颗多宽、排在哪儿、字号缩到多少；画法在 `components/Board.tsx`，
 * 颜色只在 CSS（`.pawn-display-*`）里写一次，中文名一律走词条 key，这里不写死中文。
 *
 * 2026-11-30 拍板的三条就落在下面三处：
 * ① **缺省＝没有**：作品没配 `display` 就一颗都不画，存量作品一字照旧；
 * ② **不封顶**：不设每席颗数上限、也不收成「＋N」，按各自宽度排满一排再往上叠一排；
 * ③ **自定义文本在棋盘上全画**：不裁字，字号在上下限之间自动缩，缩到下限还装不下就让胶囊继续加宽。
 * 生效范围只有两类作品：储备效果（独立储备＋卡内储备）与卡片类型＝GIFT；别的种类带着这条也不画。
 */

/** 圆徽的半径（比 FB-080 那颗格子标记的 5 略小一档：徽标挂在棋子旁，不该盖过格子自己的标记）。 */
export const DISPLAY_BED_RADIUS = 5.2;
/** 光环那一档（`style === 'aura'`）从本体外沿再往外让出的距离（含那圈描边）。 */
export const DISPLAY_AURA_RING = 2.6;
/** 一颗徽标所在那一排最宽多少＝与一格同宽（格子面是 x −17…17，见 `shared/tileMarkers.ts` 那段注释）。 */
export const DISPLAY_ROW_MAX_WIDTH = 34;
/** 同一排里两颗徽标之间的横向缝隙（与 FB-080 那排标记同一条口径：留一条缝、不糊）。 */
export const DISPLAY_ROW_GAP = 0.6;
/** 往上叠一排时两排之间的纵向缝隙。 */
export const DISPLAY_ROW_STEP_GAP = 1.6;
/** 贴近棋子那一排的行中心（棋子局部坐标：本体圆 r=12、`pawn-halo` r=18，−24 这一排正好压在光环外沿之上）。 */
export const DISPLAY_ANCHOR_Y = -24;
/** 文本胶囊的字号上下限与最宽：超过最宽就不再缩字号、让胶囊往外长（③「全画、不裁字」那条）。 */
export const DISPLAY_TEXT_FONT_MAX = 6.8, DISPLAY_TEXT_FONT_MIN = 3, DISPLAY_TEXT_PILL_MAX_WIDTH = 56;
/** 文本胶囊的左右内边距与行高倍数。 */
export const DISPLAY_PILL_PADDING_X = 2.4, DISPLAY_PILL_LINE = 1.5;
/**
 * 数量「×N」那截的尺寸（真人 2026-12-01 反馈「数字离得远还爆框」之后，这几个数是在真浏览器里对着
 * `.pawn-display-count` 的 `getBBox()` 量出来的，不是估的）：
 * - 整个「×2」墨迹 **6.6** 宽、「×10」9.3、「×100」12.1 → 乘号 3.9、每一位数字 2.8；
 *   以前那把尺只数数字（每位 3.2）**连乘号都没算**，于是「×2」实际比预留宽 0.55，正好顶出边框；
 * - 数字与内容之间留 1.2 条窄缝就够读（原来 2 嫌松，加上内容区那道右内边距就更远）；
 * - 数字右边到边框还要留 1.0——那 0.55 的爆框就是从这一格漏出去的。
 */
export const DISPLAY_COUNT_FONT = 4.6, DISPLAY_COUNT_TIMES_WIDTH = 3.9, DISPLAY_COUNT_DIGIT_WIDTH = 2.8, DISPLAY_COUNT_GAP = 1.2, DISPLAY_COUNT_PAD_RIGHT = 1;

/**
 * —— 第二轮（真人 2026-11-30 14:0x，`DEV-137`）：载体 × 动作两层 ——
 * 环绕（`orbit`）那几颗**图标粒子**的分布半径：棋子本体那张正圆是 r=12、`pawn-halo` 是 r=18（见上面
 * `DISPLAY_ANCHOR_Y` 那条注释），15 正好压在两者中间——贴着角色外沿转，就是真人说的那句「当作光环一样」。
 */
export const DISPLAY_ORBIT_RADIUS = 15;
/** 环绕等分几颗、每颗多大（比徽标本体 10.4 小一档，绕着棋子才不会糊成一团）。 */
export const DISPLAY_ORBIT_COUNT = 3, DISPLAY_ORBIT_PARTICLE = 4.6;
/** 同一席位上第二、第三份环绕各把半径外让一档（不然两圈完全重叠，看不出是两份效果）。 */
export const DISPLAY_ORBIT_STEP = 3;
/** 席位之间的角度错开：两人挤同一格时，两圈粒子不会叠成同一朵（360 ÷ 3 等分是 120°，错 40° 就完全分开）。 */
export const DISPLAY_SEAT_ANGLE_OFFSET = 40;
/** 飘落（`drift`）：三颗粒子分布在角色图标**上方与两侧**（半径 13，就是环绕那一圈的位置），各自往下落 26 单位并淡出，一圈 1.9 秒、彼此错相位。 */
export const DISPLAY_DRIFT_COUNT = 3, DISPLAY_DRIFT_RADIUS = 13, DISPLAY_DRIFT_FALL = 26, DISPLAY_DRIFT_CYCLE = 1.9;
/** 飘落那三颗的起始角度（度，−90 是正上方）：取上、左上、右上三处，落下来才像从角色四周散开、而不是排成一横条。 */
export const DISPLAY_DRIFT_ANGLES = [-150, -90, -30];
/** 擦除高光那一条扫光的带宽（占本体宽的比例；带子比本体窄，扫过去才像一道光而不是一次闪）。 */
export const DISPLAY_WIPE_RATIO = 0.35;
/**
 * 文本当粒子时的字号与最宽：粒子沿半径 15 的圆等分，一格最多约 26 单位（周长的三分之一），
 * 所以一行字先按 4.6 那个字号画，挤不下就缩到 2 为止（2026-12-01 从 2.4 降下来：那一档尺子改宽之后，11 个汉字的长句按 2.4 已经放不下这一格）——**仍然全画、不裁字**（③那条一视同仁，
 * 粒子档也不例外），只是小。真人 14:1x 明确「文本照样能用这些动作，不用替它考虑可读性」。
 */
export const DISPLAY_PARTICLE_TEXT_MAX_WIDTH = 26, DISPLAY_PARTICLE_TEXT_FONT_MIN = 2;

/** 粒子那颗的字号与占宽：图像与首字用固定尺寸，作者那行文本按上面那把尺缩。 */
function displayParticleShape(content: DisplayContent, size: number): { font: number; width: number } {
  if (!content.text) return { font: 0, width: size };
  const units = displayCodePoints(content.text).reduce((total, ch) => total + charUnits(ch), 0);
  const font = Math.max(DISPLAY_PARTICLE_TEXT_FONT_MIN, Math.min(size, DISPLAY_PARTICLE_TEXT_MAX_WIDTH / Math.max(units, 0.01)));
  return { font: round(font), width: round(displayTextWidth(content.text, font)) };
}

/** 按码点切一行文本：emoji 是一对代理，`split('')` 会把它们劈成两半。 */
export const displayCodePoints = (text: string) => Array.from(text);

/** 坐标一律留两位小数（棋盘用的是 SVG 用户单位，留全精度只会把 DOM 属性拉长），并且把 −0 归成 0——
 *  排布里那种「−16.2 ＋ 5.2 ＋ 5.2」的抵消会算出 −0，而走查里 −0 与 0 不是同一个值（`Object.is`）。 */
const round = (value: number) => Number(value.toFixed(2)) || 0;

/**
 * 一个码点占多少个「字号宽」：CJK 与 emoji 这类方块字算一整格，拉丁字母与数字这类窄字算 0.58 格。
 * 组合用 emoji 序列（家庭 emoji 那种 ZWJ 串）会被切成几段、估宽偏大——宁可胶囊画宽一点，
 * 也不在棋盘上把字挤叠。这份估算只用来定字号与胶囊宽，不参与任何判定。
 */
/**
 * 一个码点占多宽（单位是字号的倍数）。这几个倍数同样是 2026-12-01 对着 `.pawn-display-glyph` 量出来的：
 * 「蓄力中」在 7.8 号下墨迹 24.88 → 每个汉字约 **1.06**（就取 1.06，不多留：留到 1.1 那半份富余会摊到两侧，数字又被推远），「🔥」单独是 10.7 ÷ 7.8 ≈ **1.37**（emoji 各家字形差得多，取 1.4 兜一下）。
 * emoji 以前掉在「其余 0.58」那一支，那行文本只要有一个 emoji，胶囊就算窄了大半个字号——
 * 这正是真人看见的「数字又远又爆框」的另一半成因。宁可算宽一点：「不封顶、全画、不裁字」是拍板过的口径（③）。
 * 乘号除号这类符号实测约 0.85，仍留在 0.58 那一支、靠那点余量兜住，不为一个符号再开一档。
 */
function charUnits(ch: string) {
  const code = ch.codePointAt(0) ?? 0;
  // emoji 必须先判：它们码位比中日韩高，排在后面就会被全角那一支吃掉。
  if (code >= 0x1f000 || (code >= 0x2600 && code <= 0x27bf)) return 1.4;
  if (code >= 0x2e80 || (code >= 0x1100 && code <= 0x115f)) return 1.06;
  return 0.58;
}

/** 这行文本在给定字号下大约多宽（不含内边距）。 */
export function displayTextWidth(text: string, fontSize: number) {
  return displayCodePoints(text).reduce((total, ch) => total + charUnits(ch), 0) * fontSize;
}

/** 徽标的内容：作品图／作者文本／作品名首字三选一。图像与文本**不许混**（工坊里那是单选，`source` 必填）。 */
export interface DisplayContent {
  source: WorkDisplaySource;
  image?: string;
  /** 作者那行文本（只有 `source === 'text'` 时才有内容）。 */
  text?: string;
  /** 兜底字形：选了作品图像但这件作品没有图（或文本档留空又没图）时，用作品名第一个码点顶上。 */
  glyph?: string;
}

/**
 * 读一件作品该显示什么内容，三条退让都在这一处：
 * ① `source === 'text'` 而文本为空（工坊里选了「自定义文本」却没填）→ 照作品图像走；
 * ② 图像档但作品没有图 → 用作品名第一个码点当字形；
 * ③ 文本档有文本就原样用（**去掉首尾空白**，光留几个空格等于没填），**不裁字**（棋盘上靠缩字号与加宽胶囊容纳）。
 */
export function resolveDisplayContent(definition: Pick<Definition, 'name' | 'image' | 'display'>): DisplayContent | undefined {
  const display = definition.display;
  if (!display) return undefined;
  // 「自定义文本」那格留空（或只填了空白）不当成一次填写：按上面的作品图像走，界面上工坊那句提示会说明。
  const text = display.text?.trim() ?? '';
  if (display.source === 'text' && displayCodePoints(text).length) return { source: 'text', text };
  if (definition.image) return { source: 'image', image: definition.image };
  const name = displayCodePoints(definition.name ?? '');
  return { source: 'image', glyph: name[0] ?? '' };
}

/** 一颗徽标的全部渲染数据：内容、合并数量、外框、字号、装饰与最终位置。 */
/**
 * 载体与动作的归一（真人 2026-11-30 14:0x 拆成两层；同日 14:5x 又摘掉「星点」那一档）。
 * 两个旧值都在这一处、也只在这一处处理：
 * - `float`：第一轮把它当一种形态（「漂浮」），第二轮它属于**动作层**，读成「徽标＋上下漂浮」；
 * - `sparkle`：第一轮的「星点」＝徽标外围三颗同色小点，正是真人说的那种「在图标旁边添加粒子」，
 *   14:5x 明确要求去掉这一档，于是旧作品读成**普通徽标**（那颗还在，只是不再往外围点三颗点）。
 * 两者都**不回写、不迁移**——作者哪天重新存这张作品，才自然落成新的两层形状；旧包也不会因为
 * 枚举里少了一个值而被判死（`shared/content.ts` 那条 zod 仍收着这两个旧值）。
 * 工坊那两栏的回显也走这份，所以不会出现「旧作品在工坊里显示成一个已经不存在的选项」。
 */
export function displayCarrierOf(display: WorkDisplay): { carrier: WorkDisplayCarrier; motion?: WorkDisplayMotion } {
  if (display.style === 'float') return { carrier: 'badge', motion: display.motion ?? 'float' };
  if (display.style === 'sparkle') return { carrier: 'badge', motion: display.motion };
  return { carrier: display.style, motion: display.motion };
}

export interface DisplayMarker {
  definitionId: string;
  /** 名字不进棋盘（棋子旁边那颗放不下字），但侧栏小徽与走查要拿它认人。 */
  name: string;
  /**
   * 载体：这一颗摆成什么样（`badge`／`aura`／`sparkle`／`orbit` 环绕／`drift` 飘落）。
   * 旧值 `float` 已由 `displayCarrierOf` 归一成 `badge`＋漂浮动作，所以这里永远是五种载体之一。
   */
  carrier: WorkDisplayCarrier;
  /** 作者选的动作（CSS 类名就是 `.pawn-display-m-<action>`）；不写＝静止。 */
  action?: WorkDisplayMotion;
  /** 走查断言用：这一颗上有没有循环动画——载体自带的（环绕自转、飘落、光环呼吸）或作者选的动作给的。 */
  loop: boolean;
  /** 环绕与飘落两档中央都**不放本体**（粒子本身就是那颗特效），所以两档都不占那一排的槽位，排布时跳过。 */
  anchored: boolean;
  /** 环绕／飘落的**图标粒子**：位置（相对棋子本体中心）、尺寸、文本粒子的字号与占宽、飘落那一档的相位延迟秒数；不画粒子时是空数组。 */
  particles: { x: number; y: number; size: number; font: number; width: number; delay: number }[];
  /** 环绕那一档这一圈的实际半径（同一席位第二份往外让 `DISPLAY_ORBIT_STEP`，两圈才分得开）。 */
  orbitRadius: number;
  /** 圆徽（作品图／名字首字，没有数量时）还是胶囊（作者文本，或图像带「×N」时让出数字那一截）。 */
  shape: 'circle' | 'pill';
  /**
   * 要不要垫那层底板（白底＋深色描边）。**作品图本身就是那颗图标，不垫**——真人 2026-11-30 13:4x：
   * 「目前图标显示会固定加上一个圆，把它去掉」；只有两种情况留底板：没有作品图、用名字第一个字顶上
   * （一个字直接摆在棋盘上读不出来），以及作者文本那档（那是胶囊托底，本来就不是圆）。
   */
  plate: boolean;
  image?: string;
  text?: string;
  glyph?: string;
  /** 合并后的数量（叠加型层数之和／交叉型实例数／GIFT 手牌张数）；只有一份时不标。 */
  count?: number;
  /** 数字那截的中心 x 与内容的中心 x（带数量时内容往左让，图像与数字并排）。 */
  contentX: number;
  countX?: number;
  /** 本体外框（不含光环那一圈的附加装饰）。 */
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  fontSize: number;
  /** `aura` 那一档的外扩距离；不画光环时为 0。 */
  ring: number;
  /** 含装饰的外沿半宽／半高：往一排里塞看 `halfWidth`，往上叠一排看 `halfHeight`（长文本胶囊宽但不高）。 */
  halfWidth: number;
  halfHeight: number;
}

/**
 * 含装饰的外沿：光环往外让一圈描边，环绕按那一圈粒子的分布半径算。
 * 宽与高**分开算**——一行长文本胶囊可以很宽（甚至超过一格），但它不该把上下两排顶开那么多，
 * 排布时横向用 `halfWidth`、排距用 `halfHeight`。
 */
function displayExtents(carrier: WorkDisplayCarrier, bodyWidth: number, bodyHeight: number, orbitRadius: number) {
  const halfWidth = bodyWidth / 2, halfHeight = bodyHeight / 2;
  if (carrier === 'aura') return { halfWidth: halfWidth + DISPLAY_AURA_RING, halfHeight: halfHeight + DISPLAY_AURA_RING };
  // 环绕那一档的外沿就是那一圈粒子（它不参与排布，这个数只是给走查与「别把棋子糊住」的判断用）。
  if (carrier === 'orbit') {
    const reach = orbitRadius + DISPLAY_ORBIT_PARTICLE / 2;
    return { halfWidth: reach, halfHeight: reach };
  }
  return { halfWidth, halfHeight };
}

/**
 * 环绕（`orbit`）那几颗**图标粒子**的落点：以棋子本体中心为圆心等分排布，起点在正上方。
 * 席位之间错 `DISPLAY_SEAT_ANGLE_OFFSET` 度——360 ÷ 3 等分是 120°，错 40° 就把两人同格时
 * 那两圈完全分开，不会叠成一朵看不出几份效果（同一席位多份则由半径一档一档外让，见 `displayMarkerOf`）。
 */
function displayOrbitParticles(radius: number, seat: number, content: DisplayContent) {
  const shape = displayParticleShape(content, DISPLAY_ORBIT_PARTICLE);
  const offset = seat * DISPLAY_SEAT_ANGLE_OFFSET;
  return Array.from({ length: DISPLAY_ORBIT_COUNT }, (_, index) => {
    const rad = ((-90 + offset + index * (360 / DISPLAY_ORBIT_COUNT)) * Math.PI) / 180;
    return { x: round(Math.cos(rad) * radius), y: round(Math.sin(rad) * radius), size: DISPLAY_ORBIT_PARTICLE, font: shape.font, width: shape.width, delay: 0 };
  });
}

/**
 * 飘落（`drift`）那三颗粒子的落点与相位（真人 2026-11-30 14:5x：「改为在玩家图标周围飘落，而不是
 * 再产生一个角标」）。起点分布在角色图标**上方与两侧**——半径 13（就是环绕那一圈所在的位置），
 * 角度取 −150／−90／−30，各自往下落 `DISPLAY_DRIFT_FALL` 个单位并淡出（那一程由 CSS 的位移画，
 * 这里只给起点）；一圈 1.9 秒按三等分错相位，看上去才是连续散落的一串而不是三颗一起掉。
 * 席位之间同样按 `DISPLAY_SEAT_ANGLE_OFFSET` 错开，两人挤同一格时两组不会叠在同一列上。
 */
function displayDriftParticles(content: DisplayContent, seat: number) {
  const shape = displayParticleShape(content, DISPLAY_ORBIT_PARTICLE);
  const offset = seat * DISPLAY_SEAT_ANGLE_OFFSET;
  return DISPLAY_DRIFT_ANGLES.map((angle, index) => {
    const rad = ((angle + offset) * Math.PI) / 180;
    return {
      x: round(Math.cos(rad) * DISPLAY_DRIFT_RADIUS),
      y: round(Math.sin(rad) * DISPLAY_DRIFT_RADIUS),
      size: DISPLAY_ORBIT_PARTICLE,
      font: shape.font,
      width: shape.width,
      delay: round((index * DISPLAY_DRIFT_CYCLE) / DISPLAY_DRIFT_COUNT),
    };
  });
}




/**
 * 文本胶囊的尺寸：先把字号压到胶囊不超过最宽，压到下限还超就维持下限、让胶囊往外长（③那条：全画、不裁字）。
 * 短文本不会放大到比圆徽还小，所以最少也是与圆徽同宽同高。
 */
export function displayPillGeometry(text: string) {
  const units = displayCodePoints(text).reduce((total, ch) => total + charUnits(ch), 0);
  const fitFont = (DISPLAY_TEXT_PILL_MAX_WIDTH - DISPLAY_PILL_PADDING_X * 2) / Math.max(units, 0.01);
  const fontSize = Math.min(DISPLAY_TEXT_FONT_MAX, Math.max(DISPLAY_TEXT_FONT_MIN, fitFont));
  const width = Math.max(DISPLAY_BED_RADIUS * 2, displayTextWidth(text, fontSize) + DISPLAY_PILL_PADDING_X * 2);
  const height = Math.max(DISPLAY_BED_RADIUS * 2, fontSize * DISPLAY_PILL_LINE);
  return { fontSize, width, height };
}

/** 「×N」整截占多大（含与内容之间那条缝与右边距），以及里面那些墨迹多宽——只用于排布，不参与判定。 */
const displayCountInk = (count: number) => DISPLAY_COUNT_TIMES_WIDTH + String(count).length * DISPLAY_COUNT_DIGIT_WIDTH;
const displayCountWidth = (count: number) => DISPLAY_COUNT_GAP + displayCountInk(count) + DISPLAY_COUNT_PAD_RIGHT;

/**
 * 单颗徽标的内容与尺寸（还没排位置）。作品没配 `display` 时返回 undefined——
 * 「配了才有」那条就是从这一行起生效的，引擎与视图那边什么都不用改。
 * `seat` 用来把两人同格时的两圈环绕错开，`orbitIndex` 用来让同一席位的第二、第三份环绕一档一档往外让。
 */
export function displayMarkerOf(
  entry: { definitionId: string; count: number },
  definition: Definition,
  context: { seat?: number; orbitIndex?: number } = {},
): DisplayMarker | undefined {
  const display = definition.display;
  if (!display) return undefined;
  const content = resolveDisplayContent(definition);
  if (!content) return undefined;
  // 载体与动作分开算：旧值 `float` 在这一处归一成「徽标＋上下漂浮」（见 `displayCarrierOf`）。
  const { carrier, motion: action } = displayCarrierOf(display);
  const seat = context.seat ?? 0;
  const orbitRadius = carrier === 'orbit' ? DISPLAY_ORBIT_RADIUS + (context.orbitIndex ?? 0) * DISPLAY_ORBIT_STEP : 0;
  const count = entry.count > 1 ? entry.count : undefined;
  const tail = count !== undefined ? displayCountWidth(count) : 0;
  const pill = content.source === 'text' && content.text ? displayPillGeometry(content.text) : undefined;
  // 带层数时把内容区**右半边那道内边距省掉**，换成与数字之间的一条窄缝（`DISPLAY_COUNT_GAP`）——
  // 不然「文字 + 2.4 内边距 + 缝 + 数字」三段堆起来，看着就是真人 2026-12-01 说的「离得比较远」。
  const trim = pill && count !== undefined ? DISPLAY_PILL_PADDING_X : 0;
  const base = pill
    ? { fontSize: pill.fontSize, width: round(pill.width - trim), height: pill.height, shape: 'pill' as const }
    : { fontSize: DISPLAY_BED_RADIUS * 1.5, width: DISPLAY_BED_RADIUS * 2, height: DISPLAY_BED_RADIUS * 2, shape: 'circle' as const };
  const width = round(base.width + tail);
  const height = base.height;
  const half = displayExtents(carrier, width, height, orbitRadius);
  return {
    definitionId: entry.definitionId, name: definition.name, carrier, action, orbitRadius,
    // 环绕那一档中央不放本体（三颗图标粒子本身就是特效），所以它不占那一排的槽位；
    // 飘落那一档本体照旧在场，粒子只是从角色身上往下散。
    // 环绕与飘落都不放本体：粒子就是那颗特效，也不再额外挂一颗角标（真人 14:5x）。
    anchored: carrier !== 'orbit' && carrier !== 'drift',
    particles: carrier === 'orbit' ? displayOrbitParticles(orbitRadius, seat, content)
      : carrier === 'drift' ? displayDriftParticles(content, seat) : [],
    // 光环那一圈会呼吸、环绕会转、飘落会掉；徽标不带动作时是静止的一颗。
    loop: action !== undefined || carrier === 'aura' || carrier === 'orbit' || carrier === 'drift',
    // 圆徽只有「图像或首字、并且没有数量」时才成立；一旦要标 ×N 就得让出右边那一截，跟着改成圆角胶囊。
    shape: tail ? 'pill' : base.shape,
    plate: !content.image,
    image: content.image, text: content.text, glyph: content.glyph, count,
    // 内容区贴着左边铺开、数字贴着右边铺开（各自留出该有的边距），中间剩下的那一截就是那条窄缝：
    // 以前两者都按「整体居中再让位」算，尺子差一点，富余就全落在中间，看着又远又顶框。
    // 文本档还要把内容中心再往左挪**半道内边距**：胶囊本来是左右对称的，右边那道被让给了数字区，
    // 中心不跟着往左挪，文本就会在让出来的那段里靠右站，凭空多出 1.2 的空（实测过，就是这么来的）。
    contentX: round(-width / 2 + base.width / 2 + trim / 2),
    countX: count !== undefined ? round(width / 2 - DISPLAY_COUNT_PAD_RIGHT - displayCountInk(count) / 2) : undefined,
    x: 0, y: 0, width, height, rx: height / 2, fontSize: base.fontSize,
    ring: carrier === 'aura' ? DISPLAY_AURA_RING : 0,
    halfWidth: round(half.halfWidth), halfHeight: round(half.halfHeight),
  };
}

/** 视图里的输入：这位玩家名下的储备实例与手上的 GIFT，加一个反查作品定义的口子。
 *  卡内储备不在 `catalog.reserves` 里，所以调用处要传 `findReserve`（`engine/reserves.ts`）那份查法。 */
export interface SeatDisplayInput {
  reserves?: { definitionId: string; layers: number }[];
  gifts?: { definitionId: string; count: number }[];
  lookup: (definitionId: string) => Definition | undefined;
  /** 席位号：两人挤同一格时，两圈环绕按席位角度错开（`DISPLAY_SEAT_ANGLE_OFFSET`）。 */
  seat?: number;
}

/** 作品 ID 的直接比较（收的是 Map 的条目 `[定义 ID, 数量]`；不走 `localeCompare`，
 *  免得换语言环境时同一局的徽标顺序也跟着变）。 */
const byDefinitionId = (one: [string, number], two: [string, number]) => (one[0] < two[0] ? -1 : one[0] > two[0] ? 1 : 0);

/**
 * 某一席位在棋盘上该画哪几颗徽标、排在什么位置。
 * **合并**：同一定义的叠加型储备并一颗、数量＝各实例层数之和；交叉型并一颗、数量＝实例数；
 * GIFT 数量＝手牌张数（视图里那份 `gifts` 已经按定义并过一遍）。只有一份时不标数字。
 * **排序**：储备在前、GIFT 在后，同一组里按作品 ID 升序——不随视图重排或演出时机抖动，
 * 这样同一局里同一位玩家的徽标不会打着打着跳位置。
 */
export function seatDisplayMarkers(input: SeatDisplayInput): DisplayMarker[] {
  const reserves = new Map<string, number>();
  for (const effect of input.reserves ?? []) {
    const definition = input.lookup(effect.definitionId);
    if (!definition?.display || (definition.kind !== 'reserve' && definition.kind !== 'global')) continue;
    // 叠加型是一份实例带层数、交叉型是每份实例各自独立起算，两边都并成「这个作品在这位玩家身上一共几层／几份」。
    reserves.set(effect.definitionId, (reserves.get(effect.definitionId) ?? 0) + (definition.stacking === 'stack' ? effect.layers : 1));
  }
  const gifts = new Map<string, number>();
  for (const gift of input.gifts ?? []) {
    const definition = input.lookup(gift.definitionId);
    // GIFT 卡的「持有期间」＝在手牌里（视图那份 `gifts` 就是从手牌统计的），打出去或丢弃就没了。
    if (!definition?.display || definition.kind !== 'card' || definition.cardType !== 'gift') continue;
    gifts.set(gift.definitionId, (gifts.get(gift.definitionId) ?? 0) + gift.count);
  }
  const markers: DisplayMarker[] = [];
  const seat = input.seat ?? 0;
  // 同一席位上第二、第三份环绕一档一档往外让半径（按序数递增），否则两圈完全重叠、看不出是几份效果。
  let orbitIndex = 0;
  const make = (definitionId: string, count: number) => {
    const definition = input.lookup(definitionId);
    if (!definition) return undefined;
    const marker = displayMarkerOf({ definitionId, count }, definition, { seat, orbitIndex });
    if (marker?.carrier === 'orbit') orbitIndex++;
    return marker;
  };
  for (const [definitionId, count] of [...reserves].sort(byDefinitionId)) {
    const marker = make(definitionId, count);
    if (marker) markers.push(marker);
  }
  for (const [definitionId, count] of [...gifts].sort(byDefinitionId)) {
    const marker = make(definitionId, count);
    if (marker) markers.push(marker);
  }
  return layoutDisplayMarkers(markers);
}

/**
 * 排布（②那条：**不封顶**）：按优先级顺序往一排里填，装得下就并排、装不下就另起一排往上叠；
 * 单颗本身就超过一排最宽的（长文本胶囊）自己占一整排。每排在行内居中，
 * 排距按那一排最高的那颗算，所以贴近棋子那一排永远是序上最靠前的几颗。
 * 环绕与飘落两档（`anchored === false`）绕着棋子本体画、中央没有本体，所以**不参与排布**，
 * 位置就是棋子中心（x/y 保持 0），只按原顺序回给调用处。
 */
export function layoutDisplayMarkers(markers: DisplayMarker[]): DisplayMarker[] {
  const rows: DisplayMarker[][] = [];
  const orbiting: DisplayMarker[] = [];
  for (const marker of markers) {
    if (!marker.anchored) { orbiting.push(marker); continue; }
    const width = marker.halfWidth * 2;
    const row = rows[rows.length - 1];
    if (!row) rows.push([marker]);
    else {
      const used = row.reduce((total, item) => total + item.halfWidth * 2, 0) + DISPLAY_ROW_GAP * row.length + width;
      if (used > DISPLAY_ROW_MAX_WIDTH) rows.push([marker]);
      else row.push(marker);
    }
  }
  let centerY = DISPLAY_ANCHOR_Y;
  const placed: DisplayMarker[] = [...orbiting];
  for (const row of rows) {
    const rowHeight = Math.max(...row.map(marker => marker.halfHeight * 2));
    const rowWidth = row.reduce((total, marker) => total + marker.halfWidth * 2, 0) + DISPLAY_ROW_GAP * (row.length - 1);
    let cursor = -rowWidth / 2;
    for (const marker of row) {
      const width = marker.halfWidth * 2;
      placed.push({ ...marker, x: round(cursor + marker.halfWidth), y: round(centerY) });
      cursor += width + DISPLAY_ROW_GAP;
    }
    centerY -= rowHeight + DISPLAY_ROW_STEP_GAP;
  }
  return placed;
}

/** 玩家面板里那枚小徽的内容：与棋盘共用同一份解析，但**不缩字号也不裁**（宽窄交给 CSS 的 max-width 管）。 */
export function displayChipContent(definition: Definition | undefined): DisplayContent | undefined {
  if (!definition?.display) return undefined;
  return resolveDisplayContent(definition);
}

/**
 * 哪些作品种类能配「持有期间的展示」：只有**储备效果**与**卡片类型＝GIFT**（2026-11-30 拍板）。
 * 工坊那两处控件的显示与界面读取都走这一条，两边同源，不会出现「工坊放得进去、对局里不显示」。
 * 别的种类带着这一条也不生效——工坊不给它这一节，也不报错（跨种类复制作品时不必为一条展示字段判死存量包）。
 *
 * FB-137（DEV-192）起**全局效果不在这一族里**：它那一节被场地特效替换（`shared/fieldFx.ts` 的
 * `fieldFx` ＋ 工坊 `FieldFxEditor`）——全局实例的持有者是 `__global` 占位符，棋盘徽标那一族
 * 本来就挂不上去，侧栏小徽也随替换一并消失（行内名称／层数／剩余时间照旧）。存量全局作品那条
 * `display` 数据不迁移、不判死，只是不再可编辑也不再绘制。
 */
export function supportsDisplayEffect(definition: Definition | undefined): boolean {
  if (!definition) return false;
  return definition.kind === 'reserve' || (definition.kind === 'card' && definition.cardType === 'gift');
}

/**
 * 只读这份模块用到的那两样目录字段（卡片与角色，各自带 `image` 与名下的 `inlineReserves`）。
 * 写成这么窄是故意的：`Board.tsx`／`Play.tsx` 传整份 `Catalog` 进来照样合型，而单测可以直接拿
 * 一份字面量当目录用，不必为了凑齐 `maps`／`rules` 那些字段做一层假数据转型。
 */
export interface DisplayOwnerCatalog {
  cards?: Record<string, { image?: string; inlineReserves?: { id: string }[] }>;
  characters?: Record<string, { image?: string; inlineReserves?: { id: string }[] }>;
}

/**
 * 找出这条储备是不是**卡内储备**（挂在某张卡或某个角色名下），是就带回主作品那张图。
 * 独立储备（`catalog.reserves`）不在这里查——它自己那一层本来就允许带图。
 */
export function displayOwnerImage(catalog: DisplayOwnerCatalog, definitionId: string): string | undefined {
  for (const owner of [...Object.values(catalog.cards ?? {}), ...Object.values(catalog.characters ?? {})]) {
    if (owner.inlineReserves?.some(reserve => reserve.id === definitionId)) return owner.image;
  }
  return undefined;
}

/**
 * FB-120 第三轮（真人 2026-11-30 16:2x：「作品内储备没有单独图片，在这个功能内让作品内储备套用主作品的图片」）。
 *
 * **卡内储备（`inlineReserves[]`）从头到尾没有自己那张图**——工坊里「导入图片」那一块只在卡片与角色那一层，
 * 储备效果那一页没有上传入口，所以这一族「内容来源＝作品图像」那一档以前只能退到「作品名第一个字顶上」。
 * 这一处把**主作品（那张卡／那个角色）的图**按视角合成进定义里：只补 `image`，其余字段原样，
 * **不写回作品数据**——与 `shared/blankHyper.ts` 那份按视角合成的定义同一类做法，同样只画不判，
 * 引擎、协议与四个版本号一概不动。
 *
 * 三条边界：主作品自己也没图时仍退到首字（那条退让照旧）；卡内储备**哪天真的带上了** `image`
 * （存量包或别处写进来的）就以它自己那张为准、不覆盖；独立储备不走这条路。
 */
export function withDisplayOwnerImage<D extends Definition>(
  lookup: (definitionId: string) => D | undefined,
  catalog: DisplayOwnerCatalog,
): (definitionId: string) => D | undefined {
  return definitionId => {
    const found = lookup(definitionId);
    if (!found || (found.kind !== 'reserve' && found.kind !== 'global') || found.image) return found;
    const image = displayOwnerImage(catalog, definitionId);
    // 泛型参数保留调用处的窄类型（`findReserve` 那边回来的是 `ReserveDefinition`，侧栏还要读它的 `unit`），
    // 所以这里只补一个 `image` 再断言回去——运行时确实只多这一个键。
    return image ? { ...found, image } as D : found;
  };
}
