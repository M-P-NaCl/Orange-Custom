import * as Blockly from 'blockly';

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
  f_random: finite, f_roll_die: finite, f_reserve_layers: finite, f_length: finite, f_at: any,
};
const contextTypes: Record<string, string> = {
  self: unit, target: unit, eventPlayer: unit, battleOpponent: unit, panel,
  amount: number, chapter: finite, layers: finite, players: '玩家列表',
  opponents: '玩家列表', panels: '格子列表', hand: '手牌列表',
};
const hint = (text: string) => new Blockly.FieldLabel(text, 'blockly-type-hint');

class ParameterTypeHint extends Blockly.FieldLabel {
  constructor(
    text: string,
    private readonly placement: 'field' | 'value' | 'statement',
    private readonly input?: Blockly.Input,
    private readonly field?: Blockly.Field,
  ) {
    super(text, 'blockly-type-hint blockly-parameter-type-hint');
  }

  override getSize() {
    super.getSize();
    const inline = this.placement === 'value' && this.getSourceBlock()?.getInputsInline();
    const child = inline ? this.input?.connection?.targetBlock() : undefined;
    const height = child instanceof Blockly.BlockSvg ? child.getHeightWidth().height : 0;
    // Leave room above the parameter without adding the label's width to the row.
    const alignEnd = this.placement === 'value' && !inline;
    const x = this.field ? 1 - this.field.getSize().width : alignEnd ? -3 : 4;
    this.textElement_?.setAttribute('text-anchor', alignEnd ? 'end' : 'start');
    this.textElement_?.setAttribute('x', String(x));
    this.textElement_?.setAttribute('y', '4');
    return new Blockly.utils.Size(0, Math.max(44, height + 20));
  }
}

export function addTypeHints(this: Blockly.Block) {
  const inputs = new Map<string, Blockly.FieldLabel>();
  for (const input of this.inputList) {
    if (Object.hasOwn(valueInputs, input.name) && input.connection) {
      let type = valueInputs[input.name];
      if (input.name === 'TARGET' && ['f_revive', 'f_transfer', 'f_draw', 'f_give', 'f_discard', 'f_move'].includes(this.type)) type = '玩家 ID';
      if (this.type === 'f_consume_reserve' && input.name === 'AMOUNT') type = finite;
      if (this.type === 'f_not' && input.name === 'VALUE') type = truthy;
      const label = new ParameterTypeHint(type, 'value', input);
      inputs.set(input.name, label);
      input.appendField(label);
    }
    if (operationInputs.has(input.name)) input.appendField(new ParameterTypeHint('操作', 'statement'));
    if (literalBlocks.has(this.type)) continue;
    for (const field of [...input.fieldRow].reverse()) {
      if (!(field instanceof Blockly.FieldTextInput || field instanceof Blockly.FieldDropdown)) continue;
      const type = field instanceof Blockly.FieldDropdown ? '选项' : field instanceof Blockly.FieldNumber ? finite
        : field.name === 'RESERVE' ? '储备效果 ID' : field.name === 'CARD' ? '卡片 ID' : '文本';
      input.insertFieldAt(input.fieldRow.indexOf(field) + 1, new ParameterTypeHint(type, 'field', undefined, field));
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
  const init = definition.init;
  const updateShape = definition.updateShape_;
  definition.updateShape_ = function (this: Blockly.Block) {
    updateShape.call(this);
    for (const input of this.inputList) {
      if (!/^ADD\d+$/.test(input.name)) continue;
      const name = `${input.name}_TYPE_HINT`;
      if (!this.getField(name)) input.appendField(new ParameterTypeHint(any, 'value', input), name);
    }
  };
  definition.init = function (this: Blockly.Block) {
    init.call(this);
    const first = this.inputList[0]?.name ?? null;
    this.appendDummyInput('TYPE_HINT').appendField(hint(list));
    this.moveInputBefore('TYPE_HINT', first);
  };
}
