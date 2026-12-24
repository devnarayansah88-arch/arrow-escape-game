import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const root = createRoot(document.getElementById('root')!);

const shouldMountDevPlaytest =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).get('playtest') === 'world4' ||
    window.location.hash === '#playtest-world4');

if (shouldMountDevPlaytest) {
  const World4PlaytestHarness = React.lazy(() => import('./components/World4PlaytestHarness.tsx'));
  root.render(
    <ErrorBoundary>
      <Suspense
        fallback={
          <div className="flex min-h-full items-center justify-center bg-[#050E1F] text-xs font-semibold text-cyan-200">
            Loading World 4 Playtest...
          </div>
        }
      >
        <World4PlaytestHarness />
      </Suspense>
    </ErrorBoundary>
  );
} else {
  root.render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

let swRegistrationStarted = false;

function isAllowedOriginForSW(): boolean {
  const { protocol, hostname, pathname } = window.location;
  if (/(?:^|\.)crazygames\.com$/i.test(hostname)) return false;
  if (pathname !== '/' && pathname !== '/index.html') return false;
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
