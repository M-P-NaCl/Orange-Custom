import { expect, type Page } from './fixtures';





export async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }

// FB-028：真人席位进门不再预填一副卡组（要自己构筑满 10 张才能准备），联机用例统一用它点满。
// FB-094（2026-11-23 记的既有偶发红）：这一份原来靠「增加{卡片名}」这个无障碍名字找按钮、只轮两轮。
// 一条 e2e 跑起来本机作品库会被别的用例攒到四五十张（实测某次跑完 library.json 里 49 张卡片），
// 名字长的、带时间戳的那种在满负载下更容易点空（每次点击都要等服务端回一份席位状态），两轮下来
// 常常不满 10 张，「我准备好了」一直 disabled，这条就偶发红。改成按行点（一行里最后一个 .step-button
// 就是「＋」，界面 markup 是 −、张数、＋），轮次放宽到四轮。根因没钉死，见反馈表 FB-094。
export async function fillDeck(page: Page) {
  const ready = page.getByRole('button', { name: '我准备好了' });
  const rows = page.locator('.deck-row');
  // FB-094 的①（本波 6 连跑又红过一次）真正的原因不是"点空"，而是**卡组面板还没渲染就先数了行数**：
  // 刚进等待室那一刻 `rows.count()` 读到 0，下面整个循环一次都没点，直接就跑到那句「点不满」的断言上。
  // 所以先等第一行出来，再把行数在每一轮重新数（房主把「卡组数量」挑成 20 张那一档时行会变多）。
  await expect(rows.first(), '等待室那张卡组表一直没出行').toBeVisible({ timeout: 10_000 });
  // 实拍第二张（本波 6 连跑第 5 次）：表出来了，但**每一行的「＋」都是灰的、张数停在 0/10**——那不是点空，
  // 是这块面板还在等内容同步（右侧「房间作品」那时已经攒到 16 项，一轮 e2e 跑下来只会更多）。
  // 所以真正的处理在下面那段：按墙上时间等到有可用的「＋」为止（上限 30 秒），不对着灰按钮空点。
  // 加牌这段改成"按墙上时间等 30 秒、每次只点一个当前可用的 ＋"：先前两版都栽在同一件事上——
  // 这块卡组面板在房间内容同步完之前整排「＋」都是灰的（本机作品库攒到 18 项之后这段窗口更长），
  // 而"先数行数再按行扫"与"按 attempt 取模点 150 次"这两种写法在整排都灰时**几秒内就把次数烧完**了，
  // 于是还是 0/10 就去断言（本波 8 连跑红的两次现场都是这样：张数 0/10、整排灰）。
  for (let deadline = Date.now() + 30_000; Date.now() < deadline && !(await ready.isEnabled());) {
    const total = await rows.count();
    let clicked = false;
    for (let index = 0; index < total && !clicked; index++) {
      const add = rows.nth(index).locator('.step-button').last();
      if (!(await add.isEnabled().catch(() => false))) continue;
      await add.click({ force: true, timeout: 1_500 }).catch(() => {});
      clicked = true;
    }
    // 整排还灰着＝还在同步房间作品，歇 300 毫秒再来，别把次数空烧。
    if (!clicked) await page.waitForTimeout(300);
  }
  await expect(ready, '卡组点不满就先看 .deck-heading 那行的张数').toBeEnabled({ timeout: 10_000 });
}
