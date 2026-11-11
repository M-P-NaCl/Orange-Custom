import { forwardRef, lazy, Suspense, useImperativeHandle, useRef } from 'react';
import { t } from '../shared/text';
import type { Catalog, Definition } from '../shared/types';
import type { EffectLocation } from '../shared/effectErrors';
import type { GraphEditorHandle } from './GraphEditor';
const GraphEditor = lazy(() => import('./GraphEditor').then(module => ({ default: module.GraphEditor })));

export interface EditorHandle { highlight(id?: string): void }
interface EditorProps {
  definition: Definition; catalog?: Catalog;
  onChange: (patch: Partial<Definition>) => void;
  onError: (message: string, nodeId?: string) => void;
  saveLocation?: EffectLocation; errorMessage?: string; readOnly?: boolean;
}
export const EffectEditor = forwardRef<EditorHandle, EditorProps>(function EffectEditor(props, ref) {
  const editor = useRef<GraphEditorHandle>(null);
  useImperativeHandle(ref, () => ({ highlight: id => editor.current?.highlight(id) }), []);
  return <Suspense fallback={<p>{t('workshop.jsx.23')}</p>}><GraphEditor key={props.definition.id} ref={editor} {...props} /></Suspense>;
});
