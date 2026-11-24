import { t } from '../shared/text';

const storageKey = 'forge-workshop-author';

/** 作者名与作品表单里那一格同一个上限（src/shared/content.ts 的 `author: max(80)`）。 */
export const AUTHOR_NAME_LIMIT = 80;
/** 站点数据的键名（单测与走查按这一份读写，改这里等于换一份数据）。 */
export const AUTHOR_NAME_STORAGE_KEY = storageKey;

// 与 shared/deckPresets.ts 同一套写法：单测跑在 node 里没有 localStorage，所以读写都走这一份可注入的存储。
type MaybeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
} | undefined;
function siteStorage(): MaybeStorage {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}

/** 两端空白去掉、裁到上限：存下来的就是新建作品时要填的那个值。 */
function clean(value: string) { return value.trim().slice(0, AUTHOR_NAME_LIMIT); }

/** 「设置」里存着的那个作者名；没设置（或浏览器不让读站点数据）就是空串。 */
export function storedAuthorName(storage = siteStorage()): string {
  try { return clean(storage?.getItem(storageKey) ?? ''); } catch { return ''; }
}

/**
 * 保存设置里那一格：空串等于清除（抹掉站点数据，不写一个空值进去）。
 * 返回这次真正算数的名字，设置页直接拿它显示状态，写不进去（隐私模式）也不会显示成已经保存。
 */
export function saveAuthorName(value: string, storage = siteStorage()): string {
  const name = clean(value);
  try {
    if (name) storage?.setItem(storageKey, name);
    else storage?.removeItem(storageKey);
  } catch { /* 浏览器不让写站点数据（例如隐私模式），就当这次没记住 */ }
  return name;
}

/**
 * 新建作品时「创作者」那一栏默认填谁：设置里填过就用那一个，没填就用原来的默认名。
 * 只影响新建，已经做好的作品不会因此改名；也不进存档、不进协议、不进 .ojpack。
 */
export function defaultAuthorName(storage = siteStorage()): string {
  return storedAuthorName(storage) || authorNameFallback();
}

/** 没设置时的默认作者名（设置页那一行状态也要读它，免得两处各写一份措辞）。 */
export function authorNameFallback(): string {
  return t('workshop.value_5.5');
}
