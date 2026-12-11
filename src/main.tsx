import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Ensure a working Service Worker is ALWAYS registered on phones — both in
// production builds and in dev/shared preview mode where HMR is disabled
// (hmr: false prevents vite-plugin-pwa's default dev-ready HMR hook from firing).
function ensureServiceWorkerRegistered() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onRegisterError() {
        void navigator.serviceWorker
          .register('/sw-fallback.js', {scope: '/'})
          .catch(() => {});
      },
    });
    return;
  }

  // Dev / shared preview mode with HMR disabled: register Workbox dev SW explicitly as classic script
  const registerDevOrFallback = async () => {
    try {
      await navigator.serviceWorker.register('/dev-sw.js?dev-sw', {
        scope: '/',
        type: 'classic',
      });
    } catch {
      try {
        await navigator.serviceWorker.register('/sw-fallback.js', {
          scope: '/',
          type: 'classic',
        });
      } catch {
        // Ignore if browser restricts service workers (e.g., private browsing)
      }
    }
  };

  if (document.readyState === 'complete') {
    void registerDevOrFallback();
  } else {
    window.addEventListener(
      'load',
      () => {
        void registerDevOrFallback();
      },
      {once: true}
    );
  }
}

ensureServiceWorkerRegistered();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
