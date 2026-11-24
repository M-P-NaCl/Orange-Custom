import { expect, type Page, type WebSocketRoute } from './fixtures';

import { createGame, getPlayerView } from '../../src/engine/game';
import { contentHash } from '../../src/shared/content';
import { defaultDeck, definitions, samplePack, toCatalog } from '../../src/shared/sample';
import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';

import type { PresentationData, RoomView } from '../../src/shared/types';


export async function match(page: Page, autoRoll = true, freezeTime = true, catalog = toCatalog(samplePack())) {
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }]);
  // FB-095 之后下发那份名单按**出手次序**排、视图里的 `turn` 也跟着变成那份名单里的位次。这一套测的是演出与
  // 补播的时序，不该再多抽一层出手次序当变量（下面几处直接写 `view.players[0]`、`view.turn = 1` 就是席位语义），
  // 所以在这份 fixture 里把次序钉成席位顺序＝打乱之前的行为。名单本身在真实对局里怎么排，由
  // tests/engine.test.ts 里 FB-095 那组用例钉（视图顺序、每行还是自己那一席、`players[turn]` 就是当前行动者）。
  state.turnOrder = state.players.map(player => player.id);
  const view = getPlayerView(state, 'u0');
  const entries = await Promise.all(definitions(catalog).map(async definition => ({ hash: await contentHash(definition), definition })));
  const room: RoomView = { id: 'ABCDEF', name: '演出测试房间', hostId: 'u0', seats: [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), connected: true, ready: true }], mapId: view.mapId, catalog, proposals: [], running: true, game: view };
  let wire: WebSocketRoute;
  const acknowledgements: { revision: number; seq: number; watching: boolean }[] = [];
  const commands: { id: string; choiceId: string; value: string }[] = [];
  const update = () => wire.send(JSON.stringify({ type: 'room', room, catalogHashes: entries.map(e => e.hash) }));
  await page.routeWebSocket('**/guest-room', socket => {
    wire = socket;
    socket.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'command') commands.push(input.command);
      if (input.type === 'presented') acknowledgements.push(input);
      if (input.type === 'hello') socket.send(JSON.stringify({ type: 'welcome', token: 'test', playerId: 'u0', roomId: room.id, rooms: [] }));
      if (input.type === 'catalog') { socket.send(JSON.stringify({ type: 'content', entries })); update(); }
    });
  });
  if (freezeTime) { await page.clock.install(); // 冻结点取页面自身的虚拟时钟：高负载下 install 后待执行计时器会把虚拟钟先推过 Node 侧真实时间，用 new Date() 会「快进到过去」。
    await page.clock.pauseAt(await page.evaluate(() => new Date())); }
  await page.goto('/guest.html?room=ABCDEF');
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  if (autoRoll) await page.getByRole('switch', { name: '自动掷骰', exact: true }).check();
  const emitBatch = (items: PresentationData[], frames?: PresentationSnapshot[]) => {
    for (const presentation of items) {
      const seq = (view.events.at(-1)?.seq ?? 0) + 1;
      const snapshot = frames?.[items.indexOf(presentation)] ?? structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
      const upcomingMove = items.slice(items.indexOf(presentation) + 1).find(item => item.type === 'move');
      if (upcomingMove?.type === 'move' && presentation.type !== 'move') snapshot.players.find((p: { id: string }) => p.id === upcomingMove.actor)!.position = upcomingMove.path[0];
      view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '演出测试', presentation, snapshot });
    }
    view.revision++; update();
  };
  const emit = (presentation: PresentationData) => emitBatch([presentation]);
  return { view, room, emit, emitBatch, update, commands, acknowledgements, close: () => wire.close() };
}
