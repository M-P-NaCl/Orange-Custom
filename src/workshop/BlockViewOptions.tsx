import { useSyncExternalStore } from 'react';
import { renderManagement, type WorkspaceSvg } from 'blockly';

const key = 'orange-custom:show-block-types';
const listeners = new Set<() => void>();
let visible = true;
try { visible = globalThis.localStorage?.getItem(key) !== 'false'; } catch { /* Use the default in restricted storage. */ }

function updateVisibilityAttribute() {
  globalThis.document?.documentElement.toggleAttribute('data-hide-block-types', !visible);
}
updateVisibilityAttribute();

export const blockTypesVisible = () => visible;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function setBlockTypesVisible(value: boolean) {
  visible = value;
  try { globalThis.localStorage?.setItem(key, String(value)); } catch { /* Keep the choice for this session. */ }
  updateVisibilityAttribute();
  listeners.forEach(listener => listener());
}

export function watchBlockView(workspace: WorkspaceSvg) {
  return subscribe(() => {
    workspace.render();
    renderManagement.triggerQueuedRenders(workspace);
    const flyout = workspace.getFlyout();
    if (flyout?.isVisible()) {
      const flyoutWorkspace = flyout.getWorkspace();
      flyoutWorkspace.render();
      renderManagement.triggerQueuedRenders(flyoutWorkspace);
      flyout.reflow();
    }
  });
}

export function BlockViewOptions() {
  const showTypes = useSyncExternalStore(subscribe, blockTypesVisible);
  return <details className="block-view-options">
    <summary>视图</summary>
    <label className="checkbox-label">
      <input type="checkbox" checked={showTypes} onChange={event => setBlockTypesVisible(event.target.checked)} />
      显示类型
    </label>
  </details>;
}
