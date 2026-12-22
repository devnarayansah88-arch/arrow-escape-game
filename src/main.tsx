import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

function registerServiceWorker() {
  navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((registration) => {
      // Check for updates gracefully without interrupting active gameplay
      registration.update().catch(() => {});

      const notifyWaiting = (worker: ServiceWorker | null) => {
        if (!worker) return;
        // Let the updated worker take over safely when the user next reloads
        // or immediately when no controller is present yet (first install).
        if (!navigator.serviceWorker.controller) {
          worker.postMessage({ type: 'SKIP_WAITING' });
        }
      };

      if (registration.waiting) {
        notifyWaiting(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && registration.waiting) {
            notifyWaiting(registration.waiting);
          }
        });
      });
    })
    .catch((err) => {
      // Keep failures visible in console for debugging without breaking the game
      console.warn('Service worker registration failed:', err);
    });
}

// Register root-scoped offline service worker in production builds
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }
}
