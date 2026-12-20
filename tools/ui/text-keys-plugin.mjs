/**
 * FB-146：界面管理工具的构建期文本标记（只在 `vite build --mode ui` 挂载）。
 *
 * 把 JSX **子节点**里完整的 `{t('key')}` / `{tx('key')}`（含一层 `{...}` 参数对象）
 * 包进 `<span data-text-key="key">…</span>`，界面管理工具的拾取器就能在点击时
 * 直接从 DOM 读到 key，不必靠文本反查。
 *
 * 只包「完整表达式容器」这一档，其余一律跳过、留给工具的反查＋已学映射兜底：
 *  - `=` 开头的 prop 位（`title={t('x')}`、`aria-label={…}`、`placeholder={…}`）——包不进属性；
 *  - 三元 / `&&` / 模板拼接（`{cond ? t('a') : t('b')}`、`{t('x') && <Y/>}`）——不是完整容器；
 *  - `.ts` 文件（引擎日志、节点说明那些非 JSX 的取词）与 `node_modules`。
 *
 * 产物只进 `.cache/ui-client`（工具自用），主构建 `dist/client`、测试、e2e、打包都不受影响。
 * 包出来的 span 是默认 inline 布局；个别 `父>span` 这类直接子元素选择器会多命中一层包裹，
 * 属于工具预览里的观感差异，不进主构建。
 */

/** 一个完整的 `{t('key')}` / `{tx('key')}` 表达式容器（参数对象最多一层、不含嵌套花括号）。 */
const CONTAINER = /\{\s*((?:t|tx)\(\s*'([a-z][a-z0-9_.]*)'(?:\s*,\s*\{[^{}]*\})?\s*\))\s*\}/g;

export function textKeys() {
  return {
    name: 'forge-text-keys',
    apply: 'build',
    // 必须赶在 JSX 编译之前把 {t('x')} 包成 <span>：react / esbuild 一旦把 JSX 编译成
    // jsx(...) 调用，源里的 `{t('x')}` 表达式容器就没了，本插件的正则再也找不到。
    // `enforce: 'pre'` 让它在 vite 核心的 esbuild JSX 转换与其它插件之前跑。
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.tsx') || id.includes('node_modules')) return null;
      if (!code.includes("t('") && !code.includes("tx('")) return null;
      let changed = false;
      const out = code.replace(CONTAINER, (match, expr, key, offset) => {
        // prop 位：`{` 前面紧跟 `=`（允许中间空格）就是 attr={…}，包不进属性，跳过。
        const before = code.slice(Math.max(0, offset - 16), offset);
        if (/=\s*$/.test(before)) return match;
        changed = true;
        return `<span data-text-key="${key}">{${expr}}</span>`;
      });
      return changed ? { code: out, map: null } : null;
    },
  };
}
