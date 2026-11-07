import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Moon, Sun, X } from 'lucide-react';
import { useRoom } from './client/useRoom';
import { useTheme } from './client/theme';
import { Play } from './components/Play';
import './styles.css';
import './minimal.css';
import './guest.css';
import './theme-dark.css';

function GuestApp() {
  const [toast, setToast] = useState('');
  const network = useRoom(undefined, setToast, true);
  const { theme, toggle } = useTheme();
  const inviteCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6500);
    return () => clearTimeout(timer);
  }, [toast]);
  return <div className="app-shell guest-shell">
    <main className="main-content">
      <header className="topbar"><strong>Orange Custom</strong><span>网页访客<button className="icon-button theme-toggle" aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到黑夜模式'} title={theme === 'dark' ? '切换到浅色模式' : '切换到黑夜模式'} onClick={toggle}>{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button></span></header>
      <Play network={network} guest={{ inviteCode }} notify={setToast} />
    </main>
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label="关闭消息"><X size={16} /></button></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><GuestApp /></StrictMode>);
