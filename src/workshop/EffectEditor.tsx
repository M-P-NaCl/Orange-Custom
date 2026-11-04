import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Blockly, compileWorkspace, scriptsToWorkspace, toolbox } from './blocks';
import type { Definition, Script } from '../shared/types';
import { canonical } from '../shared/content';

export interface EditorHandle { highlight(id?: string): void }
export const EffectEditor = forwardRef<EditorHandle, { definition: Definition; onChange: (scripts: Script[], workspace: Record<string, unknown>) => void; onError: (message: string) => void }>(function EffectEditor({ definition, onChange, onError }, ref) {
  const element = useRef<HTMLDivElement>(null); const workspace = useRef<Blockly.WorkspaceSvg | null>(null);
  const changeRef = useRef(onChange); changeRef.current = onChange; const errorRef = useRef(onError); errorRef.current = onError;
  useImperativeHandle(ref, () => ({ highlight(id) { workspace.current?.highlightBlock(id ?? null); if (id && workspace.current?.getBlockById(id)) workspace.current.centerOnBlock(id); } }), []);
  useEffect(() => {
    if (!element.current) return;
    const theme = Blockly.Theme.defineTheme('forge', { name: 'forge', base: Blockly.Themes.Classic, componentStyles: { workspaceBackgroundColour: '#faf9f4', toolboxBackgroundColour: '#f2f1e9', toolboxForegroundColour: '#405346', flyoutBackgroundColour: '#eeeee3', flyoutForegroundColour: '#405346', flyoutOpacity: .96, scrollbarColour: '#c2c9b8', insertionMarkerColour: '#52745b', insertionMarkerOpacity: .3 }, fontStyle: { family: 'Segoe UI, Microsoft YaHei, sans-serif', weight: 'normal', size: 12 } });
    const ws = Blockly.inject(element.current, { toolbox, theme, media: '/blockly-media/', renderer: 'zelos', trashcan: true, grid: { spacing: 22, length: 1.5, colour: '#dfe1d6', snap: true }, zoom: { controls: true, wheel: true, startScale: .85, maxScale: 1.5, minScale: .4 }, move: { scrollbars: true, drag: true, wheel: true }, sounds: false });
    workspace.current = ws;
    const stripIds = (v: unknown): string => JSON.stringify(v, (key, value) => key === 'id' ? undefined : value);
    const reconstructed = scriptsToWorkspace(definition.scripts);
    try {
      if (definition.workspace) {
        Blockly.serialization.workspaces.load(definition.workspace, ws);
        if (stripIds(compileWorkspace(ws)) !== stripIds(definition.scripts)) { ws.clear(); Blockly.serialization.workspaces.load(reconstructed, ws); }
      } else Blockly.serialization.workspaces.load(reconstructed, ws);
    } catch { ws.clear(); Blockly.serialization.workspaces.load(reconstructed, ws); }
    const onEvent = (event: Blockly.Events.Abstract) => {
      if (event.isUiEvent || event.type === Blockly.Events.FINISHED_LOADING) return;
      try { const scripts = compileWorkspace(ws); changeRef.current(scripts, Blockly.serialization.workspaces.save(ws)); errorRef.current(''); }
      catch (error) { errorRef.current(error instanceof Error ? error.message : '积木连接无效'); }
    };
    ws.addChangeListener(onEvent);
    const resize = new ResizeObserver(() => Blockly.svgResize(ws)); resize.observe(element.current);
    return () => { resize.disconnect(); ws.removeChangeListener(onEvent); ws.dispose(); workspace.current = null; };
  }, [definition.id]);
  return <div className="blockly-workspace" ref={element} aria-label="效果积木编辑器" />;
});
