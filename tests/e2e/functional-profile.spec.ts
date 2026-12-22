import { test, expect, type Page } from './fixtures';

test('functional verification disables motion in default and manually created contexts', async ({ browser, page }) => {
  const check = async (target: Page) => {
    await target.goto('/');
    await expect.poll(() => target.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'animation:profile-probe 2s;transition:opacity 2s';
      document.body.appendChild(probe);
      const style = getComputedStyle(probe);
      const result = {
        pace: localStorage.getItem('forge-presentation-pace'),
        autoRoll: localStorage.getItem('forge-auto-roll'),
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        animation: style.animationName,
        transition: style.transitionDuration,
      };
      probe.remove(); return result;
    })).toEqual({ pace: 'none', autoRoll: 'true', reduced: true, animation: 'none', transition: '0s' });
  };
  await check(page);
  const context = await browser.newContext();
  try { await check(await context.newPage()); } finally { await context.close(); }
  const owned = await browser.newPage();
  try { await check(owned); } finally { await owned.close(); }
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('无演出功能走查');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.evaluate(() => {
    const probe = { seen: false, observer: undefined as MutationObserver | undefined };
    probe.observer = new MutationObserver(() => {
      if (document.querySelector('.presentation-card,.presentation-banner--resource,.presentation-roll')) probe.seen = true;
    });
    probe.observer.observe(document.body, { childList: true, subtree: true });
    (window as Window & { __functionalCueProbe?: typeof probe }).__functionalCueProbe = probe;
  });
  await page.locator('.hand-card', { hasText: '无演出功能走查' }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('使用了');
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  expect(await page.evaluate(() => {
    const probe = (window as Window & { __functionalCueProbe?: { seen: boolean; observer?: MutationObserver } }).__functionalCueProbe!;
    probe.observer?.disconnect(); return probe.seen;
  })).toBe(false);
});
