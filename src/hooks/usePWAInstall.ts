import {useEffect, useState} from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

declare global {
  interface Window {
    __classbellDeferredPrompt?: BeforeInstallPromptEvent | null;
    __classbellAppInstalled?: boolean;
  }
}

// Module-level store synchronized with the early <head> capture script in index.html
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

function readIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches === true ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true
  );
}

if (typeof window !== 'undefined') {
  sharedIsInstalled = Boolean(window.__classbellAppInstalled) || readIsStandalone();
  if (window.__classbellDeferredPrompt) {
    sharedDeferredPrompt = window.__classbellDeferredPrompt;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    window.__classbellDeferredPrompt = sharedDeferredPrompt;
    notifyListeners();
  });

  window.addEventListener('classbell:install-ready', () => {
    if (window.__classbellDeferredPrompt) {
      sharedDeferredPrompt = window.__classbellDeferredPrompt;
      notifyListeners();
    }
  });

  window.addEventListener('appinstalled', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    window.__classbellAppInstalled = true;
    window.__classbellDeferredPrompt = null;
    notifyListeners();
  });

  window.addEventListener('classbell:app-installed', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    notifyListeners();
  });
}

export interface BrowserEnvInfo {
  isIOS: boolean;
  isIOSChrome: boolean;
  isAndroid: boolean;
  isSamsungBrowser: boolean;
  isInAppBrowser: boolean;
  isInIframe: boolean;
  browserLabel: string;
}

function detectBrowserEnv(): BrowserEnvInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIOS: false,
      isIOSChrome: false,
      isAndroid: false,
      isSamsungBrowser: false,
      isInAppBrowser: false,
      isInIframe: false,
      browserLabel: 'Chrome',
    };
  }

  const ua = navigator.userAgent || '';
  const uaLower = ua.toLowerCase();

  const isIOS =
    /iphone|ipad|ipod/.test(uaLower) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIOSChrome = isIOS && /crios/i.test(ua);
  const isAndroid = /android/i.test(ua);
  const isSamsungBrowser = /samsungbrowser/i.test(ua);

  // Detect WhatsApp, Instagram, Facebook, Telegram, Android WebView, and OEM stock browsers
  // (Mi Browser, Vivo, Oppo/Realme HeyTap, UC Browser) that do not support native Chrome PWA install
  const isWhatsApp = /whatsapp/i.test(ua);
  const isSocialInApp = /fban|fbav|instagram|line\/|snapchat|telegram|twitter|linkedinapp/i.test(ua);
  const isAndroidWebView = isAndroid && /\bwv\b|; wv\)/i.test(ua);
  const isOEMBrowser = /miuibrowser|vivobrowser|heytapbrowser|oppobrowser|ucbrowser|operamini/i.test(ua);
  const isInAppBrowser = isWhatsApp || isSocialInApp || isAndroidWebView || isOEMBrowser;

  let browserLabel = 'Chrome';
  if (isWhatsApp) browserLabel = 'WhatsApp browser';
  else if (/miuibrowser/i.test(ua)) browserLabel = 'Mi Browser';
  else if (/vivobrowser/i.test(ua)) browserLabel = 'Vivo Browser';
  else if (/heytapbrowser|oppobrowser/i.test(ua)) browserLabel = 'Oppo/Realme Browser';
  else if (/ucbrowser/i.test(ua)) browserLabel = 'UC Browser';
  else if (isSocialInApp || isAndroidWebView) browserLabel = 'in-app browser';
  else if (isSamsungBrowser) browserLabel = 'Samsung Internet';
  else if (isIOSChrome) browserLabel = 'Chrome on iPhone';
  else if (isIOS) browserLabel = 'Safari';

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  return {
    isIOS,
    isIOSChrome,
    isAndroid,
    isSamsungBrowser,
    isInAppBrowser,
    isInIframe,
    browserLabel,
  };
}

/**
 * Builds an Android Intent URI that forces opening the given HTTPS URL
 * directly in Google Chrome (breaking out of WhatsApp / Mi / Vivo / Oppo WebViews).
 */
export function buildAndroidChromeIntentUrl(targetUrl: string): string | null {
  try {
    const parsed = new URL(targetUrl);
    const scheme = parsed.protocol.replace(':', '') || 'https';
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallback = encodeURIComponent(targetUrl);
    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return null;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt || (typeof window !== 'undefined' ? window.__classbellDeferredPrompt || null : null)
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => sharedIsInstalled);
  const [env, setEnv] = useState<BrowserEnvInfo>(() => detectBrowserEnv());

  useEffect(() => {
    const sync = () => {
      const promptObj = sharedDeferredPrompt || window.__classbellDeferredPrompt || null;
      setDeferredPrompt(promptObj);
      setIsInstalled(sharedIsInstalled || Boolean(window.__classbellAppInstalled) || readIsStandalone());
    };

    if (readIsStandalone()) {
      sharedIsInstalled = true;
    }
    setEnv(detectBrowserEnv());
    sync();

    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = sharedDeferredPrompt || window.__classbellDeferredPrompt || deferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const {outcome} = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
        sharedDeferredPrompt = null;
        window.__classbellAppInstalled = true;
        window.__classbellDeferredPrompt = null;
        notifyListeners();
        return 'accepted';
      }
      sharedDeferredPrompt = null;
      window.__classbellDeferredPrompt = null;
      notifyListeners();
      return 'dismissed';
    } catch {
      sharedDeferredPrompt = null;
      window.__classbellDeferredPrompt = null;
      notifyListeners();
      return 'unavailable';
    }
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    ...env,
    install,
  };
}
