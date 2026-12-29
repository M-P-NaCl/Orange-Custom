import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../shared/text';
import { BUILD_ID, KICKED_MESSAGE, PROTOCOL_VERSION, ROOM_CLEARED_MESSAGE, RULE_VERSION, type ClientMessage, type Definition, type PlayerView, type RoomView, type ServerMessage } from '../shared/types';
import { contentHash } from '../shared/content';
import { toCatalog } from '../shared/sample';
import { forgetHostRoom, readCache, rememberHostRoom, writeCache } from './storage';

export interface LocalConfig { hostKey: string; localPort: number; roomPort: number; networkListening: boolean; relayUrl?: string; build: string; version?: string; protocol: number; rules: string }
export const CREATE_AFTER_RELOAD = 'orange-custom:create-after-reload';
export function socketAddress(input: string, guest = false) {
  const value = input.trim(); const url = new URL(/^\w+:\/\//.test(value) ? value : `ws://${value}`);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) throw new Error(t('lobby.address_invalid'));
  const relayPath = !guest && /^\/relay\/client\/[A-F0-9]{16}$/.test(url.pathname);
  url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'wss:' : 'ws:'; if (!relayPath) url.pathname = guest ? '/guest-room' : '/room'; url.search = ''; url.hash = ''; return url.toString();
}
export function useRoom(config: LocalConfig | undefined, notify: (message: string) => void, guest = false) {
  const [room, setRoom] = useState<RoomView>(); const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState(''); const [rooms, setRooms] = useState<{ id: string; name: string; count: number; running: boolean }[]>([]);
  const [status, setStatus] = useState(t('lobby.plain_3'));
  const socket = useRef<WebSocket | undefined>(undefined); const cache = useRef(new Map<string, Definition>());
  const reconnect = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const desired = useRef<{ url: string; name: string; tokenKey: string; after?: ClientMessage; hosting: boolean; token?: string } | undefined>(undefined);
  const notifyRef = useRef(notify); notifyRef.current = notify;
  const send = useCallback((message: ClientMessage) => { if (socket.current?.readyState !== WebSocket.OPEN) { notifyRef.current(t('lobby.plain_4')); return; } socket.current.send(JSON.stringify(message)); }, []);
  const persistentCache = useRef<Promise<void> | undefined>(undefined);
  useEffect(() => {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith('forge-photon-token:')) localStorage.removeItem(key);
    }
    if (crypto.subtle) persistentCache.current ??= readCache().then(value => { for (const [key, definition] of value) cache.current.set(key, definition); }).catch(() => {});
    return () => { desired.current = undefined; clearTimeout(reconnect.current); socket.current?.close(); };
  }, []);
  const connect = useCallback((address: string, name: string, after?: ClientMessage, localConfig = config, resumeToken?: string) => {
    if (!guest && !localConfig) throw new Error(t('lobby.service_not_ready'));
    const url = socketAddress(address, guest);
    const tokenKey = guest && after?.type === 'join' ? `forge-token:${url}:${after.roomId.trim().toUpperCase()}` : guest && after?.type === 'watch' ? `forge-watch:${url}:${after.roomId.trim().toUpperCase()}` : `forge-token:${url}`;
    const hosting = after?.type === 'create' || resumeToken !== undefined;
    desired.current = { url, name, after, tokenKey, hosting, token: hosting ? resumeToken : localStorage.getItem(tokenKey) ?? undefined };
    function open() {
      const goal = desired.current; if (!goal) return;
      clearTimeout(reconnect.current);
      const previous = socket.current; if (previous) { previous.onclose = null; previous.close(); }
      const ws = new WebSocket(goal.url); socket.current = ws; setStatus(t('lobby.plain_5'));
      ws.onopen = () => {
        reportedPresentation.current = '';
        const destination = new URL(goal.url);
        const localHost = !guest && ['127.0.0.1', 'localhost'].includes(destination.hostname) && destination.port === String(localConfig?.localPort);
        ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, rules: RULE_VERSION, build: BUILD_ID, name: goal.name, token: goal.token, hostKey: localHost ? localConfig?.hostKey : undefined }));
      };
      let inbox = Promise.resolve();
      let authenticatedPlayer: string | undefined;
      let savedHostRoom: string | undefined;
      ws.onmessage = event => { inbox = inbox.then(async () => {
        if (socket.current !== ws || desired.current !== goal) return;
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === 'welcome') {
          await persistentCache.current;
          if (socket.current !== ws || desired.current !== goal || ws.readyState !== WebSocket.OPEN) return;
          if (goal.hosting && !message.roomId && goal.after?.type !== 'create') {
            if (goal.token) forgetHostRoom(goal.url, goal.token);
            desired.current = undefined;
            ws.close();
            setRoom(undefined);
            notifyRef.current(t('lobby.plain_6'));
            return;
          }
          goal.token = message.token;
          authenticatedPlayer = message.playerId;
          if (!goal.hosting) localStorage.setItem(goal.tokenKey, message.token);
          setPlayerId(message.playerId); setRooms(message.rooms); setConnected(true); setStatus(t('lobby.plain_7'));
          ws.send(JSON.stringify({ type: 'catalog', hashes: [...cache.current.keys()] }));
          // Keep the initial join/watch until a room snapshot confirms it. A
          // transport loss between welcome and join must replay that intent.
          if (goal.after && !message.roomId) ws.send(JSON.stringify(goal.after));
        }
        if (message.type === 'content') {
          for (const entry of message.entries) { if (crypto.subtle && await contentHash(entry.definition) !== entry.hash) throw new Error(t('lobby.payload_invalid')); cache.current.set(entry.hash, entry.definition); }
          if (crypto.subtle) await writeCache(message.entries).catch(() => {});
        }
        if (message.type === 'room') {
          const defs = message.catalogHashes.map(h => cache.current.get(h));
          if (defs.some(d => !d)) { ws.send(JSON.stringify({ type: 'catalog', hashes: [...cache.current.keys()] })); return; }
          const catalog = toCatalog({ format: 'orange-forge', version: 1, name: message.room.name, definitions: defs as Definition[] });
          const next = { ...message.room, catalog }; if (next.game) next.game.catalog = catalog;
          if (!goal.hosting) goal.after = undefined;
          if (goal.hosting && goal.token && next.hostId === authenticatedPlayer && savedHostRoom !== next.id) {
            goal.after = undefined;
            rememberHostRoom(goal.url, { id: next.id, name: next.name, token: goal.token });
            savedHostRoom = next.id;
          }
          setRoom(next);
        }
        // FB-047：只发给当事连接的一句结果提示（已提交 N 项 / 已加入我的工坊并标成只读…），不算错误。
        if (message.type === 'notice') {
          notifyRef.current(message.message);
        }
        if (message.type === 'error') {
          notifyRef.current(message.message);
          // 被房主踢出 / 房间被清空：本机退回未进房状态，不再自动重连回原房间。
          if (message.message === KICKED_MESSAGE || message.message === ROOM_CLEARED_MESSAGE) {
            if (socket.current !== ws || desired.current !== goal) return;
            desired.current = undefined;
            clearTimeout(reconnect.current);
            ws.close();
            setRoom(undefined); setConnected(false); setStatus(message.message);
            return;
          }
          if (message.message.includes(t('lobby.plain_8')) || (goal.hosting && goal.after?.type === 'create')) { desired.current = undefined; ws.close(); }
        }
      }).catch(error => notifyRef.current(error instanceof Error ? error.message : t('lobby.plain_9'))); };
      const publicRelay = new URL(goal.url).pathname.startsWith('/relay/client/');
      ws.onclose = event => {
        setConnected(false);
        setStatus(publicRelay ? t('relay.unavailable') : desired.current ? t('lobby.plain_10') : t('lobby.plain_11'));
        if (publicRelay && event.code === 1001) { desired.current = undefined; setRoom(undefined); notifyRef.current(t('relay.unavailable')); return; }
        if (desired.current) reconnect.current = setTimeout(open, 2000);
      };
      ws.onerror = () => setStatus(publicRelay ? t('relay.unavailable') : t('lobby.plain_12'));
    }
    open();
  }, [config, guest]);
  const reportedPresentation = useRef('');
  const reportPresentation = useCallback((game: PlayerView, ready: boolean, watching: boolean) => {
    const message = { type: 'presented' as const, gameId: game.id, revision: ready ? game.revision : -1, seq: ready ? game.events.at(-1)?.seq ?? 0 : 0, watching };
    const key = JSON.stringify(message);
    if (key === reportedPresentation.current) return;
    reportedPresentation.current = key; send(message);
  }, [send]);
  const disconnect = useCallback(() => {
    const goal = desired.current;
    if (room && !room.running && goal?.hosting && goal.token && socket.current?.readyState === WebSocket.OPEN) forgetHostRoom(goal.url, goal.token);
    if (socket.current?.readyState === WebSocket.OPEN) send({ type: 'leave' });
    desired.current = undefined; clearTimeout(reconnect.current); socket.current?.close(); setRoom(undefined); setConnected(false); setStatus(t('lobby.plain_11'));
  }, [room, send]);
  return { reportPresentation, room, connected, status, playerId, rooms, send, connect, disconnect, cache };
}
