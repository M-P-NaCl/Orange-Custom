import { describe, expect, it } from 'vitest';
import { parseRelayFrame, relayBase, relaySocket, RELAY_VERSION } from '../src/shared/relay';

describe('relay transport', () => {
  it('accepts configured origins and builds separate host and client endpoints', () => {
    expect(relayBase('https://relay.example.test/')).toBe('https://relay.example.test');
    expect(relayBase('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(relayBase('http://relay.example.test')).toBeUndefined();
    expect(relayBase('https://relay.example.test/path')).toBeUndefined();
    expect(relaySocket('https://relay.example.test', 'client', 'ABCDEF0123456789'))
      .toBe('wss://relay.example.test/relay/client/ABCDEF0123456789');
    expect(() => relaySocket('https://relay.example.test', 'host', '../room')).toThrow();
  });
  it('parses versioned frames and rejects malformed messages', () => {
    expect(parseRelayFrame(JSON.stringify({ type: 'ready', version: RELAY_VERSION }))).toEqual({ type: 'ready', version: RELAY_VERSION });
    const id = 'a'.repeat(32);
    expect(parseRelayFrame(JSON.stringify({ type: 'data', id, data: '{}' }))).toEqual({ type: 'data', id, data: '{}' });
    for (const frame of ['null', '{}', '{"type":"open","id":"bad"}', '{"type":"data","id":"bad","data":1}'])
      expect(() => parseRelayFrame(frame)).toThrow();
  });
});
