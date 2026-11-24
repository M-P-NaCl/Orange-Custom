import { test, expect } from './fixtures';
import { useDeckCard } from './deck-use.fixture';

test('using a deck card preserves manual dice and waits for the player (FB-081)', async ({ page, request }) => {
  await useDeckCard(page, request);
  const autoRoll = page.getByRole('switch', { name: '自动掷骰', exact: true });
  await expect(autoRoll).not.toBeChecked();
  await page.getByRole('button', { name: '掷骰前进', exact: true }).click();
  const manualRoll = page.getByRole('button', { name: '点击掷骰', exact: true });
  await expect(manualRoll).toBeVisible();
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await manualRoll.click();
  await expect(page.locator('.cue-result')).toBeVisible();

});
