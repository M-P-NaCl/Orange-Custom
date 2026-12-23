import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/workshop/graph-editor.css', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../src/workshop/GraphEditor.tsx', import.meta.url), 'utf8');
const dark = readFileSync(new URL('../src/theme-dark.css', import.meta.url), 'utf8');

// DEV-237：断开／重连圆点的判定放大且两端同规格（旧版只有 -target 画实心圆头、
// 命中半径 10，-source 一端仍是库默认透明 r 10）；连线交互线从 20 收窄到 8，
// 免得后渲染的连线整层盖住先渲染的圆点。
describe('graph reconnect dots (DEV-237)', () => {
  it('styles both ends with a 16px hit radius (r 6 + stroke 20)', () => {
    expect(css).toContain('.react-flow__edgeupdater-source,.graph-canvas .react-flow__edgeupdater-target{r:6px');
    expect(css).toContain('stroke-width:20');
    expect(css).toContain('.react-flow__edgeupdater-source:hover,.graph-canvas .react-flow__edgeupdater-target:hover{opacity:1;r:8px}');
    expect(css).not.toContain('stroke-width:10;cursor:grab');
  });

  it('keeps the anchor 14px out from the port and narrows the wire interaction line to 8', () => {
    expect(editor).toContain('reconnectRadius={14}');
    expect(editor).toContain('interactionWidth: 8');
  });

  it('paints both ends in dark mode', () => {
    expect(dark).toContain('html[data-theme="dark"] .graph-canvas .react-flow__edgeupdater-source,html[data-theme="dark"] .graph-canvas .react-flow__edgeupdater-target{fill:#df8b58');
  });
});
