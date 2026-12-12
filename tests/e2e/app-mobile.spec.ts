import { localURL, roomURL } from './fixtures';
import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';


import { playPage, fillDeck } from './app.helpers';

test('a phone opens a room invite, builds from room content, plays and rejoins', async ({ browser, page: host, request }) => {
  // 同上：这条里面那句「等得到能点的按钮」的轮询上限是 45 秒，而全局测试预算只有 45 秒，等于一撞就顶穿。
  // 实测本条整条 5～22 秒，所以抬到 90 秒只是把天花板挪到判据之外，判据自己仍是那 45 秒（写在注释里）。
  test.setTimeout(90_000);
  await playPage(host);
  await host.getByRole('button', { name: '创建房间', exact: true }).click();
  const publicAddress = roomURL();
  await host.getByLabel('网页访问地址').fill(publicAddress);
  const invite = await host.getByLabel('网页邀请链接').inputValue();
  expect(invite).toMatch(/\/join\?room=[A-F0-9]{6}$/);
  expect((await request.get(`${publicAddress}/api/config`)).status()).toBe(404);
  expect((await request.post(`${publicAddress}/api/library`)).status()).toBe(405);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // HTTP on a LAN address lacks secure-context APIs that loopback normally provides.
  await context.addInitScript(() => {
    for (const key of ['subtle', 'randomUUID']) Object.defineProperty(crypto, key, { value: undefined });
  });
  // 真人 2026-11-23 12:23：「访客不需要准备预设功能」。预设存在这台浏览器的站点数据里，所以就算那台手机
  // 上真躺着两份预设（下面这样塞），等待室里也不渲染那块——不是禁用了事，整块不给访客看。
  await context.addInitScript(() => window.localStorage.setItem('forge-deck-presets', JSON.stringify([
    { id: 'preset-phone-1', name: '手机上凑的一份', cards: ['a', 'b', 'c'] },
    { id: 'preset-phone-2', name: '手机上另一份', cards: ['a', 'b'] },
  ])));
  const phone = await context.newPage();
  await phone.goto(invite);
  await expect(phone.getByLabel('房间码', { exact: true })).toHaveValue(new URL(invite).searchParams.get('room')!);
  await expect(phone.getByLabel('房主地址')).toHaveCount(0);
  await expect(phone.getByRole('button', { name: /内容工坊|创建房间/ })).toHaveCount(0);
  for (const desktopSocket of [roomURL().replace('http', 'ws') + '/room', localURL().replace('http', 'ws') + '/room']) {
    expect(await phone.evaluate(url => new Promise<boolean>(resolve => {
      const ws = new WebSocket(url);
      ws.onopen = () => { ws.close(); resolve(true); };
      ws.onerror = () => resolve(false);
    }), desktopSocket)).toBe(false);
  }
  await phone.getByLabel('玩家昵称').fill('手机访客');
  await phone.getByRole('button', { name: '加入房间', exact: true }).tap();
  await expect(host.locator('.seat-row').filter({ hasText: '手机访客' })).toBeVisible();
  // FB-047：手机访客页没有作品库，也没有任何分享入口（提案与房间作品两块都不给）。
  await expect(phone.getByRole('heading', { name: '内容提案' })).toHaveCount(0);
  await expect(phone.getByRole('heading', { name: '房间作品' })).toHaveCount(0);
  // 真人 2026-11-23 12:23：「访客不需要准备预设功能」——那台手机的站点数据里现在躺着两份预设，
  // 等待室里那块「卡组预设」也不渲染（不是禁掉，是不给访客看），构筑还是照旧在下面逐张挑。
  await expect(phone.locator('.deck-heading')).toBeVisible();
  await expect(phone.locator('.deck-preset-pick')).toHaveCount(0);
  const cardTitle = `网页访客构筑测试-${Date.now()}`;
  await host.getByRole('button', { name: '内容工坊', exact: true }).click();
  await host.getByRole('button', { name: '新卡片', exact: true }).click();
  await host.getByLabel('作品名称').fill(cardTitle);
  await host.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(host.getByRole('status')).toContainText('作品已保存');
  await host.getByRole('button', { name: '开始游戏', exact: true }).click();
  // FB-047：房主没有「一键甩整库」的提交，但建房之后新作的作品要能挑几件提交给自己确认后再进本局。
  await expect(host.getByRole('button', { name: '提交本地工坊', exact: true })).toHaveCount(0);
  await host.getByRole('button', { name: '挑选作品提交…', exact: true }).click();
  const hostShare = host.getByRole('dialog', { name: '选择要提交给房间的作品' });
  await hostShare.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(cardTitle);
  await hostShare.getByRole('checkbox', { name: `选择 ${cardTitle}` }).check();
  await host.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await expect(host.locator('.room-proposal').filter({ hasText: '你提交的' })).toBeVisible();
  // 自己的提案只给「加入本局房间」，不给「加入我的工坊」（再抄一遍会把自己的作品变只读）。
  const ownProposal = host.locator('.room-proposal').filter({ hasText: '你提交的' });
  await expect(ownProposal.getByRole('button', { name: '挑选加入工坊…', exact: true })).toHaveCount(0);
  await ownProposal.getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const ownAdopt = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  await ownAdopt.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(cardTitle);
  await ownAdopt.getByRole('checkbox', { name: `选择 ${cardTitle}` }).check();
  await host.getByRole('button', { name: /^加入本局房间（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('已加入本局房间');
  await expect(phone.getByLabel(`增加${cardTitle}`)).toBeVisible();
  // FB-028：访客进门是空卡组（没有可减的卡），从房主接纳的新卡开始自己构筑满 10 张。
  await expect(phone.getByLabel('减少恢复', { exact: true })).toBeDisabled();
  await expect(phone.locator('.deck-heading')).toContainText('0 / 10 张');
  await phone.getByLabel(`增加${cardTitle}`).tap();
  await expect(phone.locator('.deck-heading')).toContainText('1 / 10 张');
  await fillDeck(phone);
  await expect(phone.locator('.deck-heading')).toContainText('10 / 10 张');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // FB-028：房主这侧同样是空卡组开局，先点满再准备。
  await fillDeck(host);
  await phone.getByRole('button', { name: '我准备好了' }).tap();
  await host.getByRole('button', { name: '我准备好了' }).click();
  await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(phone.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  for (const client of [host, phone]) {
    await client.getByRole('switch', { name: '自动掷骰', exact: true }).check();
    await client.getByRole('button', { name: '动画效果：无' }).click();
  }
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect.poll(() => phone.evaluate(() => window.scrollY)).toBe(0);
  const hand = await phone.locator('.hand-section').boundingBox();
  const sidebar = await phone.locator('.game-sidebar').boundingBox();
  expect(hand!.y).toBeLessThan(sidebar!.y);
  mkdirSync('.cache/screenshots', { recursive: true });
  await phone.screenshot({ path: '.cache/screenshots/web-guest-game.png' });
  // 本波实测：这台手机页上「合并那条移动日志」要等它自己那一手的演出跑完才出现（日志是按演出推进的游标渲染的），
  // 6 连跑跑到第 5 次时 20 秒、40 秒都被顶穿过一次——不是产品坏了，是固定秒数对上了一张 390 像素页面上一整手的
  // 演出（那一手掷出 6 格、路上还踩了传送）。这条要验的是 FB-078 那句合并日志的**写法**，不是演出时长，
  // 所以把这台手机页的动画切成「无」（就是顶部那一组「动画效果 无／快／慢」，presentation 那一套也这么用），
  // 演出即时落定、日志当场就有；上面那 40 秒的预算留着当兜底。
  const phoneNoAnimation = phone.getByRole('button', { name: '动画效果：无' });
  if (await phoneNoAnimation.isVisible().catch(() => false)) await phoneNoAnimation.tap().catch(() => {});
  const phoneMove = phone.getByRole('button', { name: '掷骰前进', exact: true });
  const nextAction = '.action-options button:enabled, .hand-section:has(.hand-hint) .hand-card[aria-disabled="false"]';
  const hostAction = host.locator(nextAction).first();
  const phoneAction = phone.locator(nextAction).first();
  for (let actions = 0; actions < 24; actions++) {
    // FB-095（开局抽出手次序）之后，手机访客那一手不一定排在前面：排在它前面的补位 CPU 席位各自要走完
    // 带演出的整手，这两边「能点的按钮」会有一段都不存在的空窗。原来 15 秒的等待是按「房主与访客总走在前头」
    // 留的，实测打乱之后会撞超时（本波整套第二轮就是红在这句），所以按最多三位 CPU 各走一手放宽到 45 秒。
    await expect.poll(async () => await phoneMove.isVisible() || await phoneAction.isVisible() || await hostAction.isVisible(), { timeout: 45_000 }).toBe(true);
    if (await phoneMove.isVisible()) break;
    const action = await phoneAction.isVisible() ? phoneAction : hostAction;
    await action.evaluateAll(buttons => (buttons[0] as HTMLButtonElement | undefined)?.click());
  }
  const phoneRolls = phone.locator('.log-entry p').filter({ hasText: /^手机访客 掷出.*，向前移动$/ });
  const rollsBeforeTap = await phoneRolls.count();
  // The real touch can commit the command and replace this button before tap's
  // actionability retry completes. Require a new authoritative roll instead of
  // waiting on the obsolete button; a touch that never submits still fails.
  await phoneMove.tap({ timeout: 3_000 }).catch(() => {});
  await expect.poll(() => phoneRolls.count(), { timeout: 5_000 }).toBeGreaterThan(rollsBeforeTap);
  // FB-094 收尾① 的同一处做法搬到这台手机页：那句合并的移动日志是**演出推进到哪儿、日志就渲染到哪儿**的，
  // 而这一手里手机访客会踩到需要它自己点一下的东西（再掷一次、战斗里出不出卡、应战不应、手牌超上限要弃一张），
  // 它不点，游标就停在那儿，那句合并行永远不落笔——实测连抬到 40 秒都不够（现场一直是「手机访客 掷出 5，向前移动」
  // 后面没有合并行，而下面几手的 CPU 记录都在），把这几种按钮在等的过程中顺手点掉才是对症的。
  const phonePush = [phone.getByRole('button', { name: '点击掷骰', exact: true }).first(),
    phone.getByRole('button', { name: '不使用卡片', exact: true }).first(),
    phone.getByRole('button', { name: '继续前进', exact: true }).first()];
  const phoneDiscard = phone.locator('.card-choice').filter({ hasText: '弃掉' }).locator('.hand-card').first();
  const tapPhone = async (target: typeof phoneMove) => {
    if (!(await target.isVisible().catch(() => false))) return;
    if (!(await target.isEnabled().catch(() => false))) return;
    await target.tap({ timeout: 2_000 }).catch(() => {});
  };
  const phoneLog = phone.getByLabel('对局日志，最新记录在前');
  await expect.poll(async () => {
    for (const button of phonePush) await tapPhone(button);
    await tapPhone(phoneDiscard);
    return (await phoneLog.textContent().catch(() => '')) ?? '';
  }, { timeout: 40_000 }).toMatch(/手机访客 从 p\d+ 移动到 p\d+/);
  await expect(phoneLog).toContainText(/手机访客.*移动/);
  // FB-078（真人 2026-11-13 22:15：「移动日志显示非常碎」）：一整次移动只有一条，写清起点、终点与格数；
  // 走一格那种「×× 移动至 p7」的行不再出现在日志里（棋盘上的一步步演出照旧，只是不进日志）。
  await expect(phoneLog).toContainText(/手机访客 从 p\d+ 移动到 p\d+（\d+ 格）/);
  await expect(phone.locator('.log-entry p').filter({ hasText: '移动至 p' })).toHaveCount(0);
  await phone.reload();
  await phone.getByRole('button', { name: '加入房间', exact: true }).tap();
  await expect(phone.locator('.game-page')).toBeVisible();
  await expect(phone.locator('.player-status').filter({ hasText: '手机访客' })).toHaveCount(1);
  await context.close();
});
