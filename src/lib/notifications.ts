import type {NotificationPrefs} from '../types';

const PREFS_KEY = 'classbell_notification_prefs_v1';

const DEFAULT_PREFS: NotificationPrefs = {
  browserAlertsEnabled: true,
  soundEnabled: true,
  vibrateEnabled: true,
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockAlertAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore autoplay errors
  }
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches === true ||
    (navigator as unknown as {standalone?: boolean}).standalone === true
  );
}

export function loadNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      browserAlertsEnabled: parsed.browserAlertsEnabled ?? true,
      soundEnabled: parsed.soundEnabled ?? true,
      vibrateEnabled: parsed.vibrateEnabled ?? true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors in private browsing modes
  }
}

export type BrowserNotificationPermissionState =
  | NotificationPermission
  | 'iframe-blocked'
  | 'ios-install-required'
  | 'unsupported';

function mapPermissionsApiState(state: PermissionState): NotificationPermission {
  if (state === 'granted') return 'granted';
  if (state === 'denied') return 'denied';
  return 'default';
}

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined') return 'unsupported';

  // On iOS 16.4+, Notification API only exists after "Add to Home Screen"
  if (isIOSDevice() && !isStandalonePWA() && !('Notification' in window)) {
    return 'ios-install-required';
  }

  // Chromium cross-origin iframes (like AI Studio preview) ALWAYS report Notification.permission === 'denied'
  // even when the user explicitly allowed notifications in Chrome!
  if (isEmbeddedIframe()) {
    if ('Notification' in window && Notification.permission === 'granted') {
      return 'granted';
    }
    return 'iframe-blocked';
  }

  if (!('Notification' in window)) {
    return isIOSDevice() ? 'ios-install-required' : 'unsupported';
  }

  return Notification.permission;
}

/**
 * Authoritative async check across Notification.permission, Permissions API,
 * and ServiceWorker PushManager so Android Chrome / installed PWAs never get
 * stuck on a stale cached "denied" value after the user enables notifications.
 */
export async function queryNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  const syncState = getBrowserNotificationPermission();
  if (
    syncState === 'unsupported' ||
    syncState === 'ios-install-required' ||
    syncState === 'iframe-blocked' ||
    syncState === 'granted'
  ) {
    return syncState;
  }

  let permissionsApiState: NotificationPermission | null = null;
  if (typeof navigator !== 'undefined' && 'permissions' in navigator && typeof navigator.permissions.query === 'function') {
    try {
      const status = await navigator.permissions.query({
        name: 'notifications' as PermissionName,
      });
      permissionsApiState = mapPermissionsApiState(status.state);
    } catch {
      // Permissions API not available for notifications in this browser
    }
  }

  let pushState: NotificationPermission | null = null;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'pushManager' in reg && typeof reg.pushManager.permissionState === 'function') {
        const ps = await reg.pushManager.permissionState({userVisibleOnly: true});
        pushState = mapPermissionsApiState(ps);
      }
    } catch {
      // Ignore PushManager errors
    }
  }

  // If ANY authoritative API reports granted, treat as granted
  if (permissionsApiState === 'granted' || pushState === 'granted') {
    return 'granted';
  }

  // If the user reset permission in Chrome settings back to "Ask" ('prompt'),
  // Permissions API updates immediately even when Notification.permission is stale.
  if (permissionsApiState === 'default' || pushState === 'default') {
    return 'default';
  }

  return syncState;
}

export function subscribeNotificationPermission(
  onChange: (next: BrowserNotificationPermissionState) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let active = true;
  const refresh = () => {
    void queryNotificationPermission().then((next) => {
      if (active) {
        onChange(next);
      }
    });
  };

  // Run authoritative async check immediately on mount
  refresh();

  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);

  let permStatus: PermissionStatus | null = null;
  if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
    navigator.permissions
      .query({name: 'notifications' as PermissionName})
      .then((status) => {
        if (!active) return;
        permStatus = status;
        permStatus.onchange = refresh;
        refresh();
      })
      .catch(() => {
        // Permissions API not supported for notifications in this browser
      });
  }

  return () => {
    active = false;
    window.removeEventListener('focus', refresh);
    window.removeEventListener('pageshow', refresh);
    document.removeEventListener('visibilitychange', refresh);
    if (permStatus) {
      permStatus.onchange = null;
    }
  };
}

async function getActiveServiceWorkerRegistration(
  timeoutMs = 1500
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing && (existing.active || existing.waiting || existing.installing)) {
      if (existing.active) return existing;
    }

    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);

    return ready || existing || null;
  } catch {
    return null;
  }
}

export async function requestBrowserNotificationPermission(): Promise<{
  permission: BrowserNotificationPermissionState;
  blockedByIframe: boolean;
}> {
  unlockAlertAudio();

  const preCheck = await queryNotificationPermission();
  if (preCheck === 'iframe-blocked') {
    return {permission: 'iframe-blocked', blockedByIframe: true};
  }
  if (preCheck === 'ios-install-required' || preCheck === 'unsupported') {
    return {permission: preCheck, blockedByIframe: false};
  }
  if (preCheck === 'granted') {
    // Prime service worker for Android Chrome
    void getActiveServiceWorkerRegistration(1000);
    return {permission: 'granted', blockedByIframe: false};
  }

  try {
    const result = await new Promise<NotificationPermission>((resolve) => {
      let settled = false;
      const done = (val: NotificationPermission) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };

      const maybePromise = Notification.requestPermission((cbResult) => {
        done(cbResult);
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then(done)
          .catch(() => done(Notification.permission));
      }
    });

    // Re-query across all APIs in case Chrome Android updated Permissions API immediately
    const verified = result === 'granted' ? 'granted' : await queryNotificationPermission();
    if (verified === 'granted') {
      void getActiveServiceWorkerRegistration(1000);
    }
    return {
      permission: verified,
      blockedByIframe: false,
    };
  } catch {
    const current = await queryNotificationPermission();
    return {
      permission: current,
      blockedByIframe: current === 'iframe-blocked',
    };
  }
}

export function playAlertChime(urgent = false): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;

    const notes = urgent ? [880, 1174.66, 880, 1174.66] : [659.25, 987.77];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = urgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(urgent ? 0.22 : 0.15, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });
  } catch {
    // Ignore autoplay restriction errors until user interacts
  }
}

export async function dispatchClassNotification(params: {
  title: string;
  body: string;
  tag: string;
  urgent?: boolean;
  prefs: NotificationPrefs;
}): Promise<{channel: 'service-worker' | 'browser' | 'in-app'}> {
  const {title, body, tag, urgent = false, prefs} = params;

  if (prefs.soundEnabled) {
    playAlertChime(urgent);
  }

  if (prefs.vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(urgent ? [220, 80, 220, 80, 260] : [140, 60, 140]);
    } catch {
      // Ignore vibration errors on unsupported devices
    }
  }

  if (!prefs.browserAlertsEnabled) return {channel: 'in-app'};

  const livePerm = await queryNotificationPermission();
  if (livePerm !== 'granted') return {channel: 'in-app'};

  // 1. Service Worker showNotification (REQUIRED on Android Chrome & best for installed PWAs)
  const reg = await getActiveServiceWorkerRegistration(1500);
  if (reg && typeof reg.showNotification === 'function') {
    try {
      const swOptions: NotificationOptions & {
        renotify?: boolean;
        vibrate?: number[];
        data?: Record<string, unknown>;
      } = {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: urgent,
        data: {url: '/'},
      };
      if (prefs.vibrateEnabled) {
        swOptions.vibrate = urgent ? [220, 80, 220, 80, 260] : [140, 60, 140];
      }
      await reg.showNotification(title, swOptions);
      return {channel: 'service-worker'};
    } catch {
      // Fall through to direct window Notification API on desktop browsers
    }
  }

  // 2. Direct Browser Notification API fallback (Desktop Chrome/Safari/Firefox; Android Chrome disallows constructor)
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const notif = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        tag,
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
      return {channel: 'browser'};
    } catch {
      return {channel: 'in-app'};
    }
  }

  return {channel: 'in-app'};
}
