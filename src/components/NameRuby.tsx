/**
 * 作品名「注音」——小字号排在作品名**上方**的那一行（日文中给汉字标读法的样子）。
 *
 * 这一条只是显示用：不参与结算、不进节点语言的「获取属性」、也不写进 AI 说明书，
 * 所以这颗组件不做任何判断，只负责「没有就不渲染」。
 * 调用方把它放在作品名那个标题元素**内部的第一个位置**，靠 CSS（`.name-ruby { display: block }`）
 * 让它另起一行排在名字上面，字号按名字自身的字号缩放（见 src/minimal.css）。
 * 哪些地方显示、哪些地方不显示，口径写在 shared/types.ts 的 `ContentBase.nameRuby` 注释里。
 */
export function NameRuby({ text }: { text?: string }) {
  const content = text?.trim();
  return content ? <span className="name-ruby">{content}</span> : null;
}
