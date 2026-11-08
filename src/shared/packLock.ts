import type { ContentPack, Definition, PackLock } from './types';

/**
 * FB-040 原作者保护：导出时把设置里的「作品密码」写成一个校验值放进内容包，导入时先验这个值。
 *
 * 这不是加密：包里的作品数据仍是明文 JSON，拿到包的一方照样能看懂、能用、能删除；
 * 校验值只决定「这份导入进来的作品在本机能不能编辑 / 复制 / 再导出」。这样做的好处是
 * 任何端（浏览器、Node、脚本）都能读包，忘了密码也不会打不开自己的内容——
 * 不知道密码时仍可以「只读导入」，作品会被标成 locked，之后被同 ID 的新版本覆盖。
 */
export async function createPackLock(password: string): Promise<PackLock> {
  const salt = crypto.randomUUID();
  return { salt, hash: await digest(`${salt}:${password}`) };
}

export async function verifyPackLock(lock: PackLock, password: string): Promise<boolean> {
  const expected = lock.hash;
  const actual = await digest(`${lock.salt}:${password}`);
  if (expected.length !== actual.length) return false;
  // 定长逐位比，不做提前返回的字符串相等判断。
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  return difference === 0;
}

async function digest(text: string): Promise<string> {
  const buffer = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** 密码正确：去掉包里的校验信息与残留的只读标记，作品按可编辑入库（同 ID 覆盖由原有的合并逻辑负责）。 */
export function unlockedImport(pack: ContentPack): ContentPack {
  const { lock: _lock, ...rest } = pack;
  return { ...rest, definitions: rest.definitions.map(definition => { const { locked: _locked, ...clean } = definition; return clean as Definition; }) };
}

/** 不知道密码：整批作品标成只读（不能编辑 / 复制 / 导出，可以删除，也会被同 ID 的新版本覆盖）。 */
export function readOnlyImport(pack: ContentPack): ContentPack {
  const { lock: _lock, ...rest } = pack;
  return { ...rest, definitions: rest.definitions.map(definition => ({ ...definition, locked: true })) };
}

/** 加密导出：只在包上挂校验值，作品本身不动（只读标记会随包保留，不会因此变得可编辑）。 */
export function encryptedPack(pack: ContentPack, lock: PackLock): ContentPack {
  return { ...pack, lock };
}

/** 只读作品不能被单独分享：导出选中项与复制时把它们排除掉。 */
export function withoutReadOnly(definitions: Definition[]): { kept: Definition[]; skipped: number } {
  const kept = definitions.filter(definition => !definition.locked);
  return { kept, skipped: definitions.length - kept.length };
}
