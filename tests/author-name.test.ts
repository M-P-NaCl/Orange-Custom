// 「设置」里新增的那一组「作者名」的数据层（dev 2026-11-24）：
// 设置过就把工坊新建作品时「创作者」那一栏默认填成它，没设置仍然填原来那个默认名。
// 这里只钉判据本身（读法、上限、清除、站点数据读不到时怎么办）；工坊那四处新建入口由 e2e 走查。
import { describe, expect, it } from 'vitest';
import {
  AUTHOR_NAME_LIMIT, AUTHOR_NAME_STORAGE_KEY, authorNameFallback, defaultAuthorName, saveAuthorName, storedAuthorName,
} from '../src/client/authorName';
import { t } from '../src/shared/text';

// 单测跑在 node 里，本机没有 localStorage，读写都走这一份假的站点数据（与 deck-presets 那份同一写法）。
const fakeStorage = (initial: string | null = null) => {
  const bag = new Map<string, string>();
  if (initial !== null) bag.set(AUTHOR_NAME_STORAGE_KEY, initial);
  return {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => { bag.set(key, value); },
    removeItem: (key: string) => { bag.delete(key); },
    dump: () => bag.get(AUTHOR_NAME_STORAGE_KEY) ?? null,
  };
};
type FakeStorage = ReturnType<typeof fakeStorage>;
// 浏览器不让碰站点数据那一类（无痕模式）：三个动作全抛错，读法也不许跟着崩。
const brokenStorage = {
  getItem: () => { throw new Error('denied'); },
  setItem: () => { throw new Error('denied'); },
  removeItem: () => { throw new Error('denied'); },
} as unknown as FakeStorage;

describe('设置里那组作者名怎么落到新建作品上', () => {
  it('没设置时还是填那个默认名', () => {
    const storage = fakeStorage();
    expect(storedAuthorName(storage)).toBe('');
    expect(defaultAuthorName(storage)).toBe(t('workshop.value_5.5'));
    expect(defaultAuthorName(storage)).toBe('本地创作者');
    // 默认名也写进设置页那一行状态，两处读的是同一份词条，不会各写一份措辞。
    expect(authorNameFallback()).toBe(defaultAuthorName(storage));
  });

  it('设置过就照着填，名字两头空白去掉、超出上限裁掉', () => {
    const storage = fakeStorage();
    expect(saveAuthorName('  张三  ', storage)).toBe('张三');
    expect(storedAuthorName(storage)).toBe('张三');
    expect(defaultAuthorName(storage)).toBe('张三');
    expect(storage.dump()).toBe('张三');
    // 作品表单那一格的上限是 80 字（shared/content.ts 的 author: max(80)），存之前先裁，
    // 免得设置里塞一串长的，保存作品时才被 zod 拦下来。
    const long = saveAuthorName('名'.repeat(AUTHOR_NAME_LIMIT + 12), storage);
    expect(long).toHaveLength(AUTHOR_NAME_LIMIT);
    expect(defaultAuthorName(storage)).toBe(long);
    // 再存一份即覆盖：后写的这一份才算数。
    saveAuthorName('李四', storage);
    expect(defaultAuthorName(storage)).toBe('李四');
  });

  it('保存空的名字等于清除，回到默认名而不是留一个空字符串', () => {
    const storage = fakeStorage('张三');
    expect(defaultAuthorName(storage)).toBe('张三');
    expect(saveAuthorName('   ', storage)).toBe('');
    // 清除是抹掉这一条记录，不是写一个空值进去。
    expect(storage.dump()).toBeNull();
    expect(storedAuthorName(storage)).toBe('');
    expect(defaultAuthorName(storage)).toBe('本地创作者');
  });

  it('站点数据读不到、写不进都不崩，照样填默认名', () => {
    // 没有 localStorage（node、或某些受限页面）：默认值仍要给得出。
    expect(defaultAuthorName(undefined)).toBe('本地创作者');
    expect(saveAuthorName('张三', undefined)).toBe('张三');
    // 读写都抛错的浏览器：这一笔算没记住，不抛到界面上。
    expect(storedAuthorName(brokenStorage)).toBe('');
    expect(defaultAuthorName(brokenStorage)).toBe('本地创作者');
    expect(() => saveAuthorName('张三', brokenStorage)).not.toThrow();
  });

  it('旧数据里那串已经超长的名字读回来照样裁齐', () => {
    const storage = fakeStorage(`${'  '}甲${'  '.repeat(3)}`);
    expect(storedAuthorName(storage)).toBe('甲');
    // 直接写进站点数据（别的版本、或手改）留下的一百字长名字，也不会原样贴到新建作品上。
    const oversized = fakeStorage('乙'.repeat(AUTHOR_NAME_LIMIT + 30));
    expect(storedAuthorName(oversized)).toHaveLength(AUTHOR_NAME_LIMIT);
  });
});
