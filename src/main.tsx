import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

let swRegistrationStarted = false;

function isAllowedOriginForSW(): boolean {
  const { protocol, hostname } = window.location;
  const isLocalhost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  return protocol === 'https:' || isLocalhost;
}

function registerServiceWorker() {
  if (swRegistrationStarted) return;
  if (!('serviceWorker' in navigator)) return;
  if (!isAllowedOriginForSW()) return;

  swRegistrationStarted = true;

  navigator.serviceWorker
    .getRegistration('/')
    .then((existing) => {
      if (existing && existing.active?.scriptURL.endsWith('/sw.js')) {
        return existing;
      }
      return navigator.serviceWorker.register('/sw.js', { scope: '/' });
    })
    .then((registration) => {
      if (!registration) return;

      const activateWaiting = (worker: ServiceWorker | null) => {
        if (worker && !navigator.serviceWorker.controller) {
          worker.postMessage({ type: 'SKIP_WAITING' });
        }
      };

      if (registration.waiting) {
        activateWaiting(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && registration.waiting) {
            activateWaiting(registration.waiting);
          }
        });
      });
    })
    .catch((err) => {
      swRegistrationStarted = false;
      console.warn('Service worker registration failed:', err);
    });
}

// Register immediately on boot in production so external font loads cannot delay detection.
if (import.meta.env.PROD) {
  registerServiceWorker();
}
