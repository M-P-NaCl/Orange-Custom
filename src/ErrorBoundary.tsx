import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { t } from './shared/text';

interface Props { children: ReactNode }
interface State { error?: Error }

/**
 * FB-055：页面某处显示抛错时不再留一整片空白。
 * 真人 2026-11-12 04:14 提的「作品编辑偶发白屏」：图里有个没配好的节点，生成效果文本时抛「请选择变量」，
 * 而 React 19 渲染期未捕获的错误会直接卸载整棵树——刷新后草稿照旧，等于卡死在这一屏。
 * 这一层只兜显示：数据与存档都在服务端和本机草稿里，不受影响；提示里带上错误原文，方便对着台账找。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = {};
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 控制台仍要留一份完整堆栈：浏览器「检查」里看到的是这一条，不是界面上那句短提示。
    console.error('[boundary]', error, info.componentStack);
  }
  render() {
    const error = this.state.error;
    if (!error) return this.props.children;
    return <main className="error-boundary" role="alert">
      <h1>{t('room.ui.boundary_title')}</h1>
      <p>{t('room.ui.boundary_note')}</p>
      <pre className="error-boundary-detail">{error.message || String(error)}</pre>
      <div className="error-boundary-actions">
        {/* 「退回概览」= 把这一层复位并回到应用的初始视图（应用是单页，侧栏那几页都还在）。 */}
        <button className="button secondary" onClick={() => { history.replaceState(null, '', location.pathname); this.setState({ error: undefined }); }}>{t('room.ui.boundary_back')}</button>
        <button className="button primary" onClick={() => location.reload()}>{t('room.ui.boundary_reload')}</button>
      </div>
    </main>;
  }
}
