import { describe, expect, it } from 'vitest';
import { createPackLock, readOnlyImport, unlockedImport, verifyPackLock, withoutReadOnly } from '../src/shared/packLock';
import { decodePack, encodePack, validatePack } from '../src/shared/content';
import { samplePack } from '../src/shared/sample';

describe('author protection on exported packs (FB-040)', () => {
  it('keeps the pack lock and the read-only mark through a .ojpack round trip', async () => {
    const pack = structuredClone(samplePack());
    pack.lock = await createPackLock('作者口令');
    pack.definitions[0].locked = true;
    const restored = decodePack(encodePack(pack));
    expect(restored.lock?.salt).toBe(pack.lock!.salt);
    expect(restored.lock?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(restored.definitions[0].locked).toBe(true);
    // 旧内容包没有这两个字段，照常通过校验，也不会凭空冒出来。
    const legacy = validatePack(structuredClone(samplePack()));
    expect(legacy.lock).toBeUndefined();
    expect(legacy.definitions[0].locked).toBeUndefined();
  });

  it('accepts only the right password and keeps the secret out of the file', async () => {
    const lock = await createPackLock('作者口令');
    expect(await verifyPackLock(lock, '作者口令')).toBe(true);
    expect(await verifyPackLock(lock, '作者口令 ')).toBe(false);
    expect(await verifyPackLock(lock, '')).toBe(false);
    // 同一密码两次导出的校验值不同（每次一个新 salt），文件里也不含明文密码。
    const another = await createPackLock('作者口令');
    expect(another.salt).not.toBe(lock.salt);
    expect(another.hash).not.toBe(lock.hash);
    expect(JSON.stringify(lock)).not.toContain('作者口令');
  });

  it('imports a locked pack as editable or read-only works', async () => {
    const pack = structuredClone(samplePack());
    pack.lock = await createPackLock('作者口令');
    const editable = unlockedImport(pack);
    expect(editable.lock).toBeUndefined();
    expect(editable.definitions.every(definition => !definition.locked)).toBe(true);
    const readOnly = readOnlyImport(pack);
    expect(readOnly.lock).toBeUndefined();
    expect(readOnly.definitions.every(definition => definition.locked)).toBe(true);
    // 只读作品不参与单独导出与复制，但仍然可以删除，也会被同 ID 的新版本覆盖。
    const { kept, skipped } = withoutReadOnly(readOnly.definitions);
    expect(kept).toHaveLength(0);
    expect(skipped).toBe(readOnly.definitions.length);
    expect(withoutReadOnly(editable.definitions).kept).toHaveLength(editable.definitions.length);
  });
});
