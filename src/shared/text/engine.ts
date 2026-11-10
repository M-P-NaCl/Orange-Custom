/**
 * FB-046 词条 · engine 域：对局日志与演出里出现的句子（第 1 波，逐文件搬迁中）。
 * 口径：`GameEvent.text` 与 `presentation` 仍是成品句子、仍写进 `rooms.json`（事件与存档格式不动），
 * 但句子必须由引擎调 `t()` 从这里拼装，`src/engine/` 内不留中文字面量。
 */
export const engineTexts = {
  'engine.placeholder': '占位',
} as const;
