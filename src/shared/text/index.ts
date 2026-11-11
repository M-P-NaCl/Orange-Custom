/**
 * FB-046：词条层的对外入口。业务代码只 import 这里（`import { t } from '../shared/text'`）。
 */
export { t, tx, tp, textRaw, textPlaceholders, textCount, type TextKey, type TextParams, type TextParam, type TextTable } from './core';
export { texts } from './entries';
