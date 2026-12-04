import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Moon, Sun, X } from 'lucide-react';
import { useRoom } from './client/useRoom';
import { useTheme } from './client/theme';
import { ErrorBoundary } from './ErrorBoundary';
import { Play } from './components/Play';
import './styles.css';
import './minimal.css';
import './guest.css';
import './theme-dark.css';
import { t } from './shared/text';

function GuestApp() {
  const [toast, setToast] = useState('');
  const network = useRoom(undefined, setToast, true);
  const { theme, toggle } = useTheme();
  useEffect(() => { const error = (event: Event) => setToast((event as CustomEvent<string>).detail); window.addEventListener('forge-platform-error', error); return () => window.removeEventListener('forge-platform-error', error); }, []);
  const inviteCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6500);
    return () => clearTimeout(timer);
  }, [toast]);
  return <div className="app-shell guest-shell">
    <main className="main-content">
      <header className="topbar"><strong>Orange Custom</strong><span>{t('room.ui.jsx.75')}<button className="icon-button theme-toggle" aria-label={theme === 'dark' ? t('room.ui.value_9.4') : t('room.ui.value_10.4')} title={theme === 'dark' ? t('room.ui.value_9.4') : t('room.ui.value_10.4')} onClick={toggle}>{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button></span></header>
      <Play network={network} guest={{ inviteCode }} notify={setToast} />
    </main>
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label={t('room.ui.s309')}><X size={16} /></button></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary><GuestApp /></ErrorBoundary></StrictMode>);
