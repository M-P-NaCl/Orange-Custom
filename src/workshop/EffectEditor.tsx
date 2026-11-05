import { blockRenderer } from './blockTypeHints';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Blockly, compileDefinitionWorkspace, definitionToolbox, definitionToWorkspace, setEffectWorkspaceDefinition } from './blocks';
import type { Definition } from '../shared/types';
import { canonical } from '../shared/content';
import { cardActivationLabel, passiveProgram } from '../shared/effectRoots';
import { blockIdAtPath, EffectLocationError, type EffectLocation } from '../shared/effectErrors';
import { BlockViewOptions, watchBlockView } from './BlockViewOptions';

type SavedBlock = { type: string; fields?: Record<string, unknown>; inputs?: Record<string, SavedConnection>; next?: SavedConnection };
type SavedConnection = { block?: SavedBlock; shadow?: SavedBlock };

function upgradeBlocks(definition: Definition, reconstructed: Record<string, unknown>) {
  const workspace = structuredClone(definition.workspace) as {
    blocks?: { blocks?: SavedBlock[] };
  };
  const legacyPassive = (reconstructed.blocks as { blocks: SavedBlock[] }).blocks.find(block => block.type === 'f_passive');
  function upgradeConnection(connection: SavedConnection) {
    for (const block of [connection.block, connection.shadow]) {
      if (!block) continue;
      if (block.type === 'f_context' && block.fields?.KEY === 'layers') {
        block.type = 'f_current_reserve_layers';
        delete block.fields;
      }
      for (const input of Object.values(block.inputs ?? {})) upgradeConnection(input);
      if (block.next) upgradeConnection(block.next);
    }
  }
  for (const root of workspace.blocks?.blocks ?? []) {
    upgradeConnection({ block: root });
    if (root.type === 'f_passive' && (!definition.passiveEffect || definition.passiveEffect.target)) {
      root.inputs = legacyPassive?.inputs;
      delete root.fields;
    }
    if (root.type === 'f_card_activation' || (root.type === 'f_event' && root.fields?.EVENT === 'onPlay')) {
      root.type = 'f_card_activation';
      root.fields = { LABEL: cardActivationLabel(definition.kind === 'card' ? definition.cardType : undefined) };
    }
  }
  return workspace;
}

export interface EditorHandle { highlight(id?: string): void }
interface EditorProps {
  definition: Definition;
  onChange: (patch: Partial<Definition>) => void;
  onError: (message: string, blockId?: string) => void;
  saveLocation?: EffectLocation;
  errorMessage?: string;
}
export const EffectEditor = forwardRef<EditorHandle, EditorProps>(function EffectEditor({ definition, onChange, onError, saveLocation, errorMessage }, ref) {
  const element = useRef<HTMLDivElement>(null); const workspace = useRef<Blockly.WorkspaceSvg | null>(null);
  const changeRef = useRef(onChange); changeRef.current = onChange; const errorRef = useRef(onError); errorRef.current = onError;
  useImperativeHandle(ref, () => ({ highlight(id) { workspace.current?.highlightBlock(id ?? null); if (id && workspace.current?.getBlockById(id)) workspace.current.centerOnBlock(id); } }), []);
  useEffect(() => {
    if (!element.current) return;
    const theme = Blockly.Theme.defineTheme('forge', { name: 'forge', base: Blockly.Themes.Classic, componentStyles: { workspaceBackgroundColour: '#faf9f4', toolboxBackgroundColour: '#f2f1e9', toolboxForegroundColour: '#405346', flyoutBackgroundColour: '#eeeee3', flyoutForegroundColour: '#405346', flyoutOpacity: .96, scrollbarColour: '#c2c9b8', insertionMarkerColour: '#52745b', insertionMarkerOpacity: .3 }, fontStyle: { family: 'Segoe UI, Microsoft YaHei, sans-serif', weight: 'normal', size: 12 } });
    const ws = Blockly.inject(element.current, { toolbox: definitionToolbox(definition), theme, media: '/blockly-media/', renderer: blockRenderer, trashcan: true, grid: { spacing: 22, length: 1.5, colour: '#dfe1d6', snap: true }, zoom: { controls: true, wheel: true, startScale: .85, maxScale: 1.5, minScale: .4 }, move: { scrollbars: true, drag: true, wheel: true }, sounds: false });
    setEffectWorkspaceDefinition(ws, definition);
    workspace.current = ws;
    const stripIds = (v: unknown) => canonical(JSON.parse(JSON.stringify(v, (key, value) => key === 'id' ? undefined : value)));
    const report = (error: unknown) => errorRef.current(error instanceof Error ? error.message : '积木连接无效', error instanceof EffectLocationError ? error.location.blockId : undefined);
    Blockly.Events.disable();
    try {
      const reconstructed = definitionToWorkspace(definition);
      if (definition.workspace) {
        try {
          Blockly.serialization.workspaces.load(upgradeBlocks(definition, reconstructed), ws);
          const expected = { scripts: definition.scripts, passiveEffect: passiveProgram(definition) };
          if (stripIds(compileDefinitionWorkspace(ws, definition)) !== stripIds(expected)) throw new Error('积木与脚本不一致');
        } catch { ws.clear(); Blockly.serialization.workspaces.load(reconstructed, ws); }
      } else Blockly.serialization.workspaces.load(reconstructed, ws);
      compileDefinitionWorkspace(ws, definition); errorRef.current('');
    } catch (error) { report(error); }
    finally { Blockly.Events.enable(); }
    const onEvent = (event: Blockly.Events.Abstract) => {
      if (event.isUiEvent || event.type === Blockly.Events.FINISHED_LOADING) return;
      try { changeRef.current({ ...compileDefinitionWorkspace(ws, definition), workspace: Blockly.serialization.workspaces.save(ws) }); errorRef.current(''); }
      catch (error) { report(error); }
    };
    ws.addChangeListener(onEvent);
    const unwatchView = watchBlockView(ws);
    const resize = new ResizeObserver(() => Blockly.svgResize(ws)); resize.observe(element.current);
    return () => { unwatchView(); resize.disconnect(); ws.removeChangeListener(onEvent); ws.dispose(); workspace.current = null; };
  }, [definition.id, definition.kind, definition.kind === 'card' ? definition.cardType : definition.kind === 'character' ? definition.role : undefined]);
  useEffect(() => {
    const ws = workspace.current;
    if (!ws || !saveLocation || saveLocation.definitionId !== definition.id) return;
    let block = saveLocation.blockId ? ws.getBlockById(saveLocation.blockId) : null;
    const path = saveLocation.path;
    if (!block && path) {
      if (path[0] === 'passive' || path[0] === 'passiveTarget') {
        block = ws.getTopBlocks(false).find(root => root.type === 'f_passive') ?? null;
      } else {
        let id: string | undefined;
        try { id = blockIdAtPath(compileDefinitionWorkspace(ws, definition), path); }
        catch (error) { if (error instanceof EffectLocationError) id = error.location.blockId; }
        if (id) block = ws.getBlockById(id);
      }
    }
    if (!block) return;
    const svg = block.getSvgRoot();
    svg.classList.add('blockly-save-error');
    Blockly.svgResize(ws);
    ws.centerOnBlock(block.id);
    return () => svg.classList.remove('blockly-save-error');
  }, [saveLocation, definition.id, definition.kind, definition.kind === 'card' ? definition.cardType : undefined]);
  return <>
    <BlockViewOptions />
    <div className="effect-workspace-frame">
      <div className="blockly-workspace" ref={element} aria-label="效果积木编辑器" />
      {errorMessage && <div className="compile-error" role="alert">{errorMessage}</div>}
    </div>
  </>;
});
