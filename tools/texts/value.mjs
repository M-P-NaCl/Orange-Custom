/**
 * 字典行的值编解码（FB-048）。
 *
 * 字典是 TypeScript 源码里的**单引号字符串**，所以「界面上的文字」与「文件里的字节」不是一回事：
 * `'` 要写成 `\'`、反斜杠要写成 `\\`、换行写成 `\n`，而界面上看不见的那个空格（U+00A0）要写成
 * `\u00A0` 才不是一改就丢的隐形字符。**读写必须互逆**：工具写进去的转义，下一次现扫要能原样读回来，
 * 否则同一条词条会在「NBSP」与「反斜杠 u 零 零 A 零」之间来回变，分组与比对也全乱。
 */

/** 词条 value 里的占位符名（与 core.ts 的 PLACEHOLDER 同一口径）。 */
export function placeholdersOf(value) {
  const found = [];
  for (const match of String(value).matchAll(/\{([A-Za-z0-9_]+)\}/g)) if (!found.includes(match[1])) found.push(match[1]);
  return found;
}

/** 界面文字 → 源码里该写的那串（不含两侧引号）。 */
export function encodeDictValue(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/\u00A0/g, '\\u00A0');
}

/** 源码里那串 → 界面文字（encode 的逆；顺带容忍手写时的 `\u2026` 这类常见转义）。 */
export function decodeDictValue(raw) {
  return String(raw ?? '').replace(/\\(?:u([0-9a-fA-F]{4})|(n|t|r|'|\\|"|.))/g, (all, hex, kind) => {
    if (hex) return String.fromCharCode(Number.parseInt(hex, 16));
    if (kind === 'n') return '\n';
    if (kind === 't') return '\t';
    if (kind === 'r') return '\r';
    return kind;                                     // \' \\ \" 以及别的都按本字符算
  });
}

/**
 * 改一条词条值之前能当场看出来的问题。
 * 返回 { hard: [], warn: [] }：hard 是「不勾选确认就别写」（比如把占位符弄丢了，
 * 调用点照旧传参会被 t() 判成多传参数当场抛错），warn 只是提醒。
 */
export function reviewValue(row, newValue) {
  const hard = [];
  const warn = [];
  const text = String(newValue ?? '');
  if (!text.trim()) hard.push('新值是空的（界面上会显示成空白）');
  const before = placeholdersOf(row.value);
  const after = placeholdersOf(text);
  const lost = before.filter(name => !after.includes(name));
  const added = after.filter(name => !before.includes(name));
  if (lost.length) hard.push(`新值丢了占位符 ${lost.map(name => `{${name}}`).join(' ')}——调用点还在传这些参数，t() 会报「多传了用不上的参数」`);
  if (added.length) hard.push(`新值多了占位符 ${added.map(name => `{${name}}`).join(' ')}——调用点没有对应参数，t() 会报「缺少占位符参数」`);
  if (/\{(?![A-Za-z0-9_]+\})[^}]*\}/.test(text)) warn.push('值里有不像占位符的花括号（要显示花括号本身就用 {{} / {}} 的写法，或改掉它）');
  if (/\bundefined\b|\[object Object\]|\{ *\}/.test(text)) warn.push('值里出现了看着像 bug 的字样');
  if (text !== text.trim() && text.trim()) warn.push('首尾是空格（渲染时会占位，确认是故意的就行）');
  return { hard, warn };
}
