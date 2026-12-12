import { expect, type Page } from './fixtures';
import type { APIRequestContext } from '@playwright/test';
import { createGraph, createNode } from '../../src/shared/graph/types';

export async function useDeckCard(page: Page, request: APIRequestContext) {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const add = (type: string, x: number, y: number, values = {}, config = {}) => {
    const node = { ...createNode(type, { x, y }), values, config };
    graph.nodes.push(node);
    return node.id;
  };
  const connect = (source: string, sourcePort: string, target: string, targetPort: string, kind: 'exec' | 'data' = 'exec') => {
    graph.edges.push({ id: `edge-${graph.edges.length}`, source, sourcePort, target, targetPort, kind });
  };
  const top = add('kit:deckTop', 300, 360, { count: 1 });
  const first = add('collection', 610, 360, { index: 0 }, { operation: 'at' });
  const use = add('action:useCard', 940, 100);
  const entry = graph.nodes[0].id;
  connect(entry, 'next', use, 'in');
  connect(top, 'value', first, 'list', 'data');
  connect(first, 'value', use, 'card', 'data');
  connect(use, 'success', add('action:log', 1260, 80, { text: 'FB-081 成功分支' }), 'in');
  connect(use, 'failure', add('action:log', 1260, 250, { text: 'FB-081 失败分支' }), 'in');
  connect(use, 'next', add('action:log', 1260, 420, { text: 'FB-081 继续结算' }), 'in');
  const card = { kind: 'card', id: 'fb081-deck-use', name: '卡组出卡测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const target = { ...card, id: 'fb081-target', name: 'FB081无交互目标',
    effectGraph: { version: 2, graphs: [createGraph('event', '使用此卡时', 'onPlay')], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card, target] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByLabel('搜索节点和属性').fill('使用卡片');
  await expect(page.locator('.node-library').getByRole('button', { name: '使用卡片', exact: true })).toBeVisible();
  const useNode = page.locator(`.react-flow__node[data-id="${use}"]`);
  await expect(useNode).toContainText('使用成功');
  await expect(useNode).toContainText('使用失败');
  await expect(useNode).toContainText('然后');
  await useNode.locator('header').click();
  const inspector = page.locator('.graph-inspector');
  for (const name of ['要求满足等级', '支付使用费用']) {
    const checkbox = inspector.getByRole('checkbox', { name });
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
  }
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // The operation under test must use a known non-interactive deck card, not a
  // random card that can recursively invoke itself or pause for another choice.
  // DEV-188：「添加手牌」那颗下拉换成了触发按钮＋通用作品选择窗口（单选）：点开、点中、窗口自关。
  await page.getByLabel('添加手牌').click();
  const handDialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
  await expect(handDialog).toBeVisible();
  await handDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: target.name }) }).click();
  await expect(handDialog).toHaveCount(0);
  await page.getByRole('button', { name: '放进卡组顶', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('FB-081 成功分支');
  await expect(log).toContainText('FB-081 继续结算');
  await expect(log).not.toContainText('FB-081 失败分支');

}
