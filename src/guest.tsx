import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { X } from 'lucide-react';
import { useRoom } from './client/useRoom';
import { Play } from './components/Play';
import './styles.css';
import './minimal.css';
import './guest.css';

function GuestApp() {
  const [toast, setToast] = useState('');
  const network = useRoom(undefined, setToast, true);
  const inviteCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6500);
    return () => clearTimeout(timer);
  }, [toast]);
  return <div className="app-shell guest-shell">
    <main className="main-content">
      <header className="topbar"><strong>Orange Custom</strong><span>网页访客</span></header>
      <Play network={network} guest={{ inviteCode }} notify={setToast} />
    </main>
    {toast && <div className="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')} aria-label="关闭消息"><X size={16} /></button></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><GuestApp /></StrictMode>);
