import { forwardRef, lazy, Suspense, useImperativeHandle, useRef } from 'react';
import { t } from '../shared/text';
import type { GraphEditorHandle, GraphEditorProps } from './GraphEditor';
const GraphEditor = lazy(() => import('./GraphEditor').then(module => ({ default: module.GraphEditor })));

export interface EditorHandle { highlight(id?: string): void }
type EditorProps = GraphEditorProps & Required<Pick<GraphEditorProps, 'onChange' | 'onError'>>;
export const EffectEditor = forwardRef<EditorHandle, EditorProps>(function EffectEditor(props, ref) {
  const editor = useRef<GraphEditorHandle>(null);
  useImperativeHandle(ref, () => ({ highlight: id => editor.current?.highlight(id) }), []);
  return <Suspense fallback={<p>{t('workshop.jsx.23')}</p>}><GraphEditor key={props.definition.id} ref={editor} {...props} /></Suspense>;
});
