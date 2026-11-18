import { createHash, randomUUID } from 'node:crypto';

export const PHOTON_BLOCK_BYTES = 8 * 1024;
export const PHOTON_MESSAGE_BYTES = 16 * 1024 * 1024;
export const PHOTON_DATA_EVENT = 121;
export const PHOTON_ACK_EVENT = 122;
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A shared window bounds aggregate in-flight data, not just each recipient. */
export class TransferWindow {
  private used = 0;
  private waiters: (() => void)[] = [];
  async take() {
    if (this.used >= 4) await new Promise<void>(resolve => this.waiters.push(resolve));
    else this.used++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) next(); else this.used--;
    };
  }
}

export interface TransferProgress { direction: 'send' | 'receive'; bytes: number; total: number }
export class PhotonTransfer {
  readonly diagnostics = { sentBytes: 0, receivedBytes: 0, retries: 0, peakQueuedBytes: 0 };
  private tail = Promise.resolve();
  private queued = 0;
  private count = 0;
  private closed = false;
  private pending?: { id: string; seq: number; resolve: () => void };
  private incoming?: { id: string; total: number; digest: string; seq: number; size: number; chunks: Buffer[] };
  private completed = new Map<string, number>();
  private inbox = Promise.resolve();
  private incomingBytes = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  constructor(
    private emit: (code: number, payload: Uint8Array) => void,
    private deliver: (value: unknown) => void | Promise<void>,
    private failure: (error: Error) => void,
    private window = new TransferWindow(),
    private progress: (value: TransferProgress) => void = () => {},
    private timeoutMs = 10_000,
    private admit: (total: number) => Promise<void> = async () => {},
  ) {}
  send(value: unknown): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Photon transfer closed'));
    const bytes = Buffer.from(JSON.stringify(value), 'utf8');
    if (bytes.length > PHOTON_MESSAGE_BYTES || this.queued + bytes.length > 32 * 1024 * 1024 || this.count >= 256) {
      const error = new Error('Photon transfer queue or message size exceeded'); this.abort(error); return Promise.reject(error);
    }
    this.queued += bytes.length; this.count++;
    this.diagnostics.peakQueuedBytes = Math.max(this.diagnostics.peakQueuedBytes, this.queued);
    const task = this.tail.then(async () => {
      if (this.closed) throw new Error('Photon transfer closed');
      const id = randomUUID(), digest = hash(bytes);
      for (let offset = 0, seq = 0; offset < bytes.length; offset += PHOTON_BLOCK_BYTES, seq++) {
        const release = await this.window.take();
        try {
          const header = Buffer.from(JSON.stringify({ v: 1, id, seq, total: bytes.length, digest }) + '\n');
          const frame = Buffer.concat([header, bytes.subarray(offset, offset + PHOTON_BLOCK_BYTES)]);
          let acknowledged = false;
          for (let attempt = 0; attempt < 4 && !acknowledged; attempt++) {
            if (attempt) this.diagnostics.retries++;
            if (this.closed) throw new Error('Photon transfer closed');
            acknowledged = await new Promise<boolean>((resolve, reject) => {
              const timer = setTimeout(() => { this.pending = undefined; resolve(false); }, this.timeoutMs);
              this.pending = { id, seq, resolve: () => { clearTimeout(timer); resolve(!this.closed); } };
              try { this.emit(PHOTON_DATA_EVENT, frame); this.diagnostics.sentBytes += frame.length; }
              catch (error) { clearTimeout(timer); this.pending = undefined; reject(error); }
            });
          }
          if (!acknowledged) throw new Error('Photon transfer acknowledgment timed out');
          this.progress({ direction: 'send', bytes: Math.min(bytes.length, offset + PHOTON_BLOCK_BYTES), total: bytes.length });
        } finally { release(); }
      }
    }).finally(() => { this.queued -= bytes.length; this.count--; });
    this.tail = task.catch(error => this.abort(error instanceof Error ? error : new Error(String(error))));
    return task;
  }
  receive(code: number, payload: Uint8Array) {
    if (this.closed) return;
    if (code === PHOTON_ACK_EVENT) {
      try {
        if (payload.length > 256) throw new Error('Invalid Photon acknowledgment');
        const ack = JSON.parse(Buffer.from(payload).toString('utf8'));
        if (this.pending && ack.id === this.pending.id && ack.seq === this.pending.seq) { const pending = this.pending; this.pending = undefined; pending.resolve(); }
      } catch (error) { this.abort(error as Error); }
      return;
    }
    if (code !== PHOTON_DATA_EVENT) return;
    this.diagnostics.receivedBytes += payload.length;
    if (payload.length + this.incomingBytes > 64 * 1024) { this.abort(new Error('Photon receive queue exceeded')); return; }
    this.incomingBytes += payload.length;
    this.inbox = this.inbox.then(() => this.block(payload)).catch(error => this.abort(error as Error)).finally(() => { this.incomingBytes -= payload.length; });
  }
  private async block(payload: Uint8Array) {
    if (this.closed) return;
    const frame = Buffer.from(payload), split = frame.indexOf(10);
    if (split < 0 || split > 512 || frame.length > PHOTON_BLOCK_BYTES + 513) throw new Error('Invalid Photon block');
    const header = JSON.parse(frame.subarray(0, split).toString('utf8'));
    const { id, seq, total, digest, v } = header;
    if (v !== 1 || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !Number.isInteger(seq) || seq < 0 || !Number.isInteger(total) || total < 1 || total > PHOTON_MESSAGE_BYTES || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid Photon block header');
    const ack = () => this.emit(PHOTON_ACK_EVENT, Buffer.from(JSON.stringify({ id, seq })));
    if (this.completed.get(id) === seq) { ack(); return; }
    let item = this.incoming;
    if (!item) {
      if (seq !== 0) throw new Error('Missing Photon transfer start');
      await this.admit(total);
      if (this.closed) return;
      item = this.incoming = { id, total, digest, seq: 0, size: 0, chunks: [] };
    }
    if (item.id !== id || item.total !== total || item.digest !== digest) throw new Error('Conflicting Photon transfer');
    if (seq === item.seq - 1) { ack(); return; }
    const body = frame.subarray(split + 1);
    if (seq !== item.seq || body.length !== Math.min(PHOTON_BLOCK_BYTES, total - item.size)) throw new Error('Invalid Photon block sequence');
    item.chunks.push(body); item.size += body.length; item.seq++;
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => this.abort(new Error('Photon receive timed out')), this.timeoutMs * 4);
    this.progress({ direction: 'receive', bytes: item.size, total });
    if (item.size === total) {
      const bytes = Buffer.concat(item.chunks);
      if (hash(bytes) !== digest) throw new Error('Photon message checksum mismatch');
      await this.deliver(JSON.parse(bytes.toString('utf8')));
      this.incoming = undefined;
      clearTimeout(this.expiry);
      this.completed.set(id, seq);
      if (this.completed.size > 128) this.completed.delete(this.completed.keys().next().value!);
    }
    ack();
  }
  private abort(error: Error) { if (!this.closed) { this.close(); this.failure(error); } }
  close() { this.closed = true; clearTimeout(this.expiry); this.pending?.resolve(); this.pending = undefined; this.incoming = undefined; this.completed.clear(); }
}
