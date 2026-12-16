import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import HubErrorBoundary from './components/HubErrorBoundary';
import './responsive.css';

// Sécurité Monday CDN (Cache-Control: 1 an sur index.html) : si un module dynamique échoue après un nouveau déploiement,
// recharge automatiquement l'iframe avec cache-busting (1 fois max / 30 s) au lieu d'afficher une erreur MIME text/html.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'facility_chunk_reload_ts';
    const last = Number(sessionStorage.getItem(key) || '0');
    if (Date.now() - last > 30_000) {
      sessionStorage.setItem(key, String(Date.now()));
      const u = new URL(window.location.href);
      u.searchParams.set('_v', String(Date.now()));
      window.location.replace(u.toString());
    }
  } catch {
    window.location.reload();
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HubErrorBoundary title="L’Intranet a rencontré une erreur inattendue">
      <App />
    </HubErrorBoundary>
  </React.StrictMode>
);
