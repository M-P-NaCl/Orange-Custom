import * as Blockly from 'blockly';
import { blockTypesVisible } from './BlockViewOptions';

const any = '任意值';
const number = '数值';
const finite = '有限数值';
const truthy = '可转布尔';
const unit = '单位 ID';
const panel = '格子 ID';
const list = '列表';
const valueInputs: Record<string, string> = {
  TARGET: unit, AMOUNT: number, HP: number, DURATION: '有限数值 / +∞', LAYERS: finite,
  COUNT: finite, MIN: finite, MAX: finite, INDEX: finite, PANEL: panel, CARD: '手牌 ID',
  LIST: list, OPTIONS: '标量列表', CONDITION: truthy, VALUE: any, LEFT: number, RIGHT: number,
};
const operationInputs = new Set(['BODY', 'THEN', 'ELSE']);
const literalBlocks = new Set(['f_number', 'f_infinity', 'f_text', 'f_bool']);
const outputTypes: Record<string, string> = {
  f_number: finite, f_infinity: number, f_text: '文本', f_bool: '布尔',
  f_variable: any, f_memory: any, f_read: number, f_binary: number, f_not: '布尔',
  f_random: finite, f_roll_die: finite, f_reserve_layers: finite, f_current_reserve_layers: finite, f_length: finite, f_at: any,
};
const contextTypes: Record<string, string> = {
  self: unit, target: unit, eventPlayer: unit, battleOpponent: unit, panel,
  amount: number, chapter: finite, players: '玩家列表',
  opponents: '玩家列表', panels: '格子列表', hand: '手牌列表',
  eventActor: unit, eventTarget: unit, eventWinner: unit, eventTrapOwner: unit, eventCard: '卡片 ID', eventCardUid: '卡片实例 ID',
  eventFromPanel: panel, eventMethod: '文本', eventHp: number, eventLevel: finite, eventRollTotal: number, eventDiceCount: finite,
};
class TypeHint extends Blockly.FieldLabel {
  constructor(text: string, private readonly raised: boolean) {
    super(text, raised ? 'blockly-type-hint blockly-parameter-type-hint' : 'blockly-type-hint');
  }

  override getSize() {
    const size = super.getSize();
    const constants = this.getConstants();
    if (!this.textElement_ || !constants) return size;
    if (this.raised) this.textElement_.setAttribute('y', String(size.height / 2 - 5));
    const width = Blockly.utils.dom.getFastTextWidth(this.textElement_, 9, constants.FIELD_TEXT_FONTWEIGHT, constants.FIELD_TEXT_FONTFAMILY);
    return new Blockly.utils.Size(width, size.height);
  }
}
const hint = (text: string) => new TypeHint(text, false);
const parameterHint = (text: string) => new TypeHint(text, true);

class TypeHintRenderInfo extends Blockly.zelos.RenderInfo {
  protected override createRows_() {
    if (blockTypesVisible()) { super.createRows_(); return; }
    // Zelos measures every field in a visible input, even when its SVG is hidden.
    const rows = new Map<Blockly.Input, Blockly.Field[]>();
    for (const input of this.block_.inputList) {
      const fields = input.fieldRow.filter(field => !(field instanceof TypeHint));
      if (fields.length === input.fieldRow.length) continue;
      rows.set(input, input.fieldRow);
      input.fieldRow = fields;
    }
    try { super.createRows_(); }
    finally { for (const [input, fields] of rows) input.fieldRow = fields; }
  }
}

class TypeHintRenderer extends Blockly.zelos.Renderer {
  protected override makeRenderInfo_(block: Blockly.BlockSvg) {
    return new TypeHintRenderInfo(this, block);
  }
}

export const blockRenderer = 'forge-zelos';
Blockly.blockRendering.register(blockRenderer, TypeHintRenderer);

export function addTypeHints(this: Blockly.Block) {
  const inputs = new Map<string, Blockly.FieldLabel>();
  for (const input of this.inputList) {
    if (Object.hasOwn(valueInputs, input.name) && input.connection) {
      let type = valueInputs[input.name];
      if (input.name === 'TARGET' && ['f_revive', 'f_transfer', 'f_draw', 'f_give', 'f_discard', 'f_move'].includes(this.type)) type = '玩家 ID';
      if (['f_consume_reserve', 'f_passive_modifier'].includes(this.type) && input.name === 'AMOUNT') type = finite;
      if (this.type === 'f_not' && input.name === 'VALUE') type = truthy;
      const label = parameterHint(type);
      inputs.set(input.name, label);
      input.appendField(label);
    }
    if (operationInputs.has(input.name)) input.appendField(parameterHint('操作'));
    if (literalBlocks.has(this.type)) continue;
    for (const field of [...input.fieldRow].reverse()) {
      if (!(field instanceof Blockly.FieldTextInput || field instanceof Blockly.FieldDropdown)) continue;
      const type = field instanceof Blockly.FieldDropdown ? '选项' : field instanceof Blockly.FieldNumber ? finite
        : field.name === 'RESERVE' ? '储备效果 ID' : field.name === 'CARD' ? '卡片 ID' : '文本';
      input.insertFieldAt(input.fieldRow.indexOf(field) + 1, parameterHint(type));
    }
  }
  const watch = (name: string, update: (value: string) => void) => {
    const field = this.getField(name);
    if (!(field instanceof Blockly.FieldDropdown)) return;
    update(field.getValue() ?? '');
    field.setValidator(value => { update(value); return value; });
  };
  if (this.type === 'f_change') watch('STAT', stat => {
    inputs.get('AMOUNT')?.setValue(stat === 'hp' || stat === 'stars' ? number : finite);
    inputs.get('TARGET')?.setValue(stat === 'wins' ? '玩家 ID' : unit);
  });
  if (!this.outputConnection) return;

  const output = hint(outputTypes[this.type] ?? any);
  this.inputList[0]?.insertFieldAt(0, output);
  if (this.type === 'f_context') watch('KEY', key => output.setValue(contextTypes[key] ?? any));
  if (this.type === 'f_read') watch('STAT', stat => output.setValue(stat === 'position' ? panel : number));
  if (this.type === 'f_binary') watch('OP', op => {
    const equality = op === '==' || op === '!=';
    const logical = op === 'and' || op === 'or';
    const operand = equality ? any : logical ? truthy : number;
    output.setValue(equality || logical || ['<', '<=', '>', '>='].includes(op) ? '布尔' : number);
    inputs.get('LEFT')?.setValue(operand);
    inputs.get('RIGHT')?.setValue(operand);
  });
}

export function addListTypeHints() {
  const definition = Blockly.Blocks.lists_create_with;
  const updateShape = definition.updateShape_;
  definition.updateShape_ = function (this: Blockly.Block) {
    updateShape.call(this);
    const first = this.inputList[0];
    if (first && !this.getField('LIST_TYPE_HINT')) first.insertFieldAt(0, hint(list), 'LIST_TYPE_HINT');
    for (const input of this.inputList) {
      if (!/^ADD\d+$/.test(input.name)) continue;
      const name = `${input.name}_TYPE_HINT`;
      if (!this.getField(name)) input.appendField(parameterHint(any), name);
    }
  };
}
