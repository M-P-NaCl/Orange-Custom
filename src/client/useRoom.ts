import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILD_ID, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage, type Definition, type RoomView, type ServerMessage } from '../shared/types';
import { contentHash } from '../shared/content';
import { toCatalog } from '../shared/sample';
import { readCache, writeCache } from './storage';

export interface LocalConfig { hostKey: string; localPort: number; roomPort: number; networkListening: boolean; build: string; protocol: number; rules: string }
export const CREATE_AFTER_RELOAD = 'orange-custom:create-after-reload';
export function socketAddress(input: string) {
  const value = input.trim(); const url = new URL(/^\w+:\/\//.test(value) ? value : `ws://${value}`);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) throw new Error('请输入有效的房主地址');
  url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'wss:' : 'ws:'; url.pathname = '/room'; url.search = ''; url.hash = ''; return url.toString();
}
export function useRoom(config: LocalConfig | undefined, notify: (message: string) => void) {
  const [room, setRoom] = useState<RoomView>(); const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState(''); const [rooms, setRooms] = useState<{ id: string; name: string; count: number; running: boolean }[]>([]);
  const [status, setStatus] = useState('尚未连接');
  const socket = useRef<WebSocket | undefined>(undefined); const cache = useRef(new Map<string, Definition>());
  const reconnect = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const desired = useRef<{ url: string; name: string; after?: ClientMessage } | undefined>(undefined);
  const notifyRef = useRef(notify); notifyRef.current = notify;
  const send = useCallback((message: ClientMessage) => { if (socket.current?.readyState !== WebSocket.OPEN) { notifyRef.current('尚未连接房主服务'); return; } socket.current.send(JSON.stringify(message)); }, []);
  useEffect(() => { readCache().then(value => cache.current = value).catch(() => {}); return () => { desired.current = undefined; clearTimeout(reconnect.current); socket.current?.close(); }; }, []);
  const connect = useCallback((address: string, name: string, after?: ClientMessage, localConfig = config) => {
    const url = socketAddress(address); desired.current = { url, name, after };
    function open() {
      const goal = desired.current; if (!goal || !localConfig) return;
      clearTimeout(reconnect.current);
      const previous = socket.current; if (previous) { previous.onclose = null; previous.close(); }
      const ws = new WebSocket(goal.url); socket.current = ws; setStatus('正在连接…');
      ws.onopen = () => {
        const host = new URL(goal.url).hostname;
        ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, rules: RULE_VERSION, build: BUILD_ID, name: goal.name, token: localStorage.getItem(`forge-token:${goal.url}`) ?? undefined, hostKey: ['127.0.0.1', 'localhost'].includes(host) ? localConfig.hostKey : undefined }));
      };
      let inbox = Promise.resolve();
      ws.onmessage = event => { inbox = inbox.then(async () => {
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === 'welcome') {
          localStorage.setItem(`forge-token:${goal.url}`, message.token); setPlayerId(message.playerId); setRooms(message.rooms); setConnected(true); setStatus('已连接');
          ws.send(JSON.stringify({ type: 'catalog', hashes: [...cache.current.keys()] }));
          if (goal.after) { ws.send(JSON.stringify(goal.after)); goal.after = undefined; }
        }
        if (message.type === 'content') {
          for (const entry of message.entries) { if (await contentHash(entry.definition) !== entry.hash) throw new Error('收到的内容校验失败'); cache.current.set(entry.hash, entry.definition); }
          await writeCache(message.entries).catch(() => {});
        }
        if (message.type === 'room') {
          const defs = message.catalogHashes.map(h => cache.current.get(h));
          if (defs.some(d => !d)) { ws.send(JSON.stringify({ type: 'catalog', hashes: [...cache.current.keys()] })); return; }
          const catalog = toCatalog({ format: 'orange-forge', version: 1, name: message.room.name, definitions: defs as Definition[] });
          const next = { ...message.room, catalog }; if (next.game) next.game.catalog = catalog; setRoom(next);
        }
        if (message.type === 'error') { notifyRef.current(message.message); if (message.message.includes('版本不一致')) { desired.current = undefined; ws.close(); } }
      }).catch(error => notifyRef.current(error instanceof Error ? error.message : '同步失败')); };
      ws.onclose = () => { setConnected(false); setStatus(desired.current ? '连接断开，正在重连…' : '已断开'); if (desired.current) reconnect.current = setTimeout(open, 2000); };
      ws.onerror = () => setStatus('无法连接，正在重试…');
    }
    open();
  }, [config]);
  const disconnect = useCallback(() => { send({ type: 'leave' }); desired.current = undefined; clearTimeout(reconnect.current); socket.current?.close(); setRoom(undefined); setConnected(false); setStatus('已断开'); }, [send]);
  return { room, connected, status, playerId, rooms, send, connect, disconnect, cache };
}
