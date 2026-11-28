import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './fonts';
import './index.css';

const isProdBuild = Boolean(
  (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD
);

if (
  isProdBuild &&
  typeof window !== 'undefined' &&
  /^https?:$/.test(window.location.protocol)
) {
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = './manifest.webmanifest';
  document.head.appendChild(manifest);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('./sw.js').catch(() => {
        // Service worker registration is optional
      });
    });
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
