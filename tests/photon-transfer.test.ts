import { describe, it, expect, vi } from 'vitest';
import { PHOTON_ACK_EVENT, PHOTON_BLOCK_BYTES, PHOTON_DATA_EVENT, PhotonTransfer, TransferWindow } from '../server/photonTransfer';

describe('Photon bounded transfer', () => {
  it('transfers more than 500 KB in blocks and delivers exactly once after a lost final acknowledgment', async () => {
    const received: unknown[] = []; const errors: Error[] = []; let largest = 0; let lost = false;
    let sender: PhotonTransfer, receiver: PhotonTransfer;
    const value = { image: 'x'.repeat(720_000), title: '作品' };
    sender = new PhotonTransfer((code, data) => { largest = Math.max(largest, data.length); queueMicrotask(() => receiver.receive(code, data)); }, () => {}, error => errors.push(error), undefined, undefined, 5);
    receiver = new PhotonTransfer((code, data) => {
      const ack = JSON.parse(Buffer.from(data).toString());
      if (ack.seq === Math.ceil(Buffer.byteLength(JSON.stringify(value)) / PHOTON_BLOCK_BYTES) - 1 && !lost) { lost = true; return; }
      queueMicrotask(() => sender.receive(code, data));
    }, data => { received.push(data); }, error => errors.push(error), undefined, undefined, 5);
    await sender.send(value);
    expect(sender.diagnostics.retries).toBe(1);
    expect(received).toEqual([value]); expect(lost).toBe(true); expect(errors).toEqual([]); expect(largest).toBeLessThan(10 * 1024);
    sender.close(); receiver.close();
  });
  it('waits for receiver processing before the next message and bounds the shared window to four', async () => {
    const window = new TransferWindow(); const release = await Promise.all(Array.from({ length: 4 }, () => window.take()));
    let fifth = false; const waiting = window.take().then(done => { fifth = true; done(); });
    await Promise.resolve(); expect(fifth).toBe(false); release[0](); await waiting; release.slice(1).forEach(done => done());
    const delivered: unknown[] = []; let finish!: () => void;
    let sender: PhotonTransfer, receiver: PhotonTransfer;
    sender = new PhotonTransfer((code, data) => queueMicrotask(() => receiver.receive(code, data)), () => {}, () => {});
    receiver = new PhotonTransfer((code, data) => queueMicrotask(() => sender.receive(code, data)), async value => { delivered.push(value); if (value === 'first') await new Promise<void>(resolve => finish = resolve); }, () => {});
    const a = sender.send('first'), b = sender.send('second'); await vi.waitFor(() => expect(delivered).toEqual(['first'])); finish(); await Promise.all([a, b]); expect(delivered).toEqual(['first', 'second']); sender.close(); receiver.close();
  });
  it('rejects damaged data without acknowledging or delivering it', async () => {
    const failure = vi.fn(), deliver = vi.fn(), emit = vi.fn();
    const receiver = new PhotonTransfer(emit, deliver, failure);
    const frame = Buffer.from(JSON.stringify({ v: 1, id: '00000000-0000-0000-0000-000000000000', seq: 0, total: 2, digest: '0'.repeat(64) }) + '\n{}');
    receiver.receive(PHOTON_DATA_EVENT, frame);
    await vi.waitFor(() => expect(failure).toHaveBeenCalled()); expect(deliver).not.toHaveBeenCalled(); expect(emit).not.toHaveBeenCalled(); receiver.close();
  });
  it('times out after three retries and rejects oversized messages', async () => {
    const emit = vi.fn(), failure = vi.fn();
    const sender = new PhotonTransfer(emit, () => {}, failure, undefined, undefined, 2);
    await expect(sender.send('unreachable')).rejects.toThrow('timed out'); expect(emit).toHaveBeenCalledTimes(4); expect(failure).toHaveBeenCalledOnce();
    const large = new PhotonTransfer(() => {}, () => {}, () => {});
    await expect(large.send('x'.repeat(16 * 1024 * 1024))).rejects.toThrow('size');
  });
  it('does not treat unrelated acknowledgments as confirmation', async () => {
    const failure = vi.fn(); let sender: PhotonTransfer;
    sender = new PhotonTransfer(() => sender.receive(PHOTON_ACK_EVENT, Buffer.from(JSON.stringify({ id: 'other', seq: 0 }))), () => {}, failure, undefined, undefined, 2);
    await expect(sender.send('test')).rejects.toThrow('timed out');
  });
});
