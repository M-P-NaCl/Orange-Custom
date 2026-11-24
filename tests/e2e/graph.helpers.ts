import { type Page } from './fixtures';








export async function connect(page: Page, from: string, output: string, to: string, input: string) {
  const source = page.locator(`.react-flow__node[data-id="${from}"] .react-flow__handle.source[data-handleid="${output}"]`);
  const target = page.locator(`.react-flow__node[data-id="${to}"] .react-flow__handle.target[data-handleid="${input}"]`);
  const a = (await source.boundingBox())!, b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
}
