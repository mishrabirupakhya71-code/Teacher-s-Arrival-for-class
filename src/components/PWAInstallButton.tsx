import React, {useEffect, useState} from 'react';
import {motion} from 'motion/react';
import {
  Check,
  Chrome,
  Copy,
  Download,
  ExternalLink,
  MoreVertical,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {buildAndroidChromeIntentUrl, usePWAInstall} from '../hooks/usePWAInstall';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {getShareableAppOrigin} from '../types';

const INSTALL_POPUP_DISMISSED_KEY = 'classbell_chrome_install_dismissed_v1';
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function wasPopupRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALL_POPUP_DISMISSED_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markPopupDismissed() {
  try {
    window.localStorage.setItem(INSTALL_POPUP_DISMISSED_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

async function copyAppUrlSafely(url: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface ChromeInstallModalProps {
  onClose: (rememberDismissal: boolean) => void;
}

const ChromeInstallModal: React.FC<ChromeInstallModalProps> = ({onClose}) => {
  const {
    isInstallable,
    isIOS,
    isIOSChrome,
    isAndroid,
    isSamsungBrowser,
    isInAppBrowser,
    isInIframe,
    browserLabel,
    install,
  } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const openUrl = getShareableAppOrigin();
  const chromeIntentUrl = isAndroid && openUrl ? buildAndroidChromeIntentUrl(openUrl) : null;

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      const result = await install();
      if (result === 'accepted') {
        onClose(true);
      } else if (result === 'unavailable') {
        setFallbackMode(true);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!openUrl) return;
    const ok = await copyAppUrlSafely(openUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2600);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <motion.div
        initial={{opacity: 0, y: 24, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="chrome-install-title"
        className="glass-card-elevated w-full max-w-md rounded-3xl p-5 sm:p-6 shadow-2xl border border-emerald-400/25 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-emerald-400/35 bg-slate-900 shadow-lg shadow-emerald-500/15">
              <img
                src="/pwa-192x192.png"
                alt="ClassBell app icon"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                <Chrome className="h-3.5 w-3.5" />
                <span>{isIOS ? 'Add to Home Screen' : 'Install Phone App'}</span>
              </p>
              <h3 id="chrome-install-title" className="text-lg font-bold text-white truncate">
                Install ClassBell App
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onClose(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white/55 hover:bg-white/10 hover:text-white"
            aria-label="Close install popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs sm:text-sm leading-relaxed text-white/70">
          Install <strong className="text-white">ClassBell</strong> on your phone home screen for
          full-screen launch, offline timetable caching, and faster teacher-arrival alerts.
        </p>

        {isInstallable && !fallbackMode ? (
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstallClick()}
              className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              <span>{installing ? 'Opening Install Prompt...' : 'Install Now via Chrome'}</span>
            </button>
            <button
              type="button"
              onClick={() => onClose(true)}
              className="w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white"
            >
              Maybe Later
            </button>
          </div>
        ) : isIOS ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs font-bold text-emerald-300">
                {isIOSChrome ? 'Install on iPhone (Chrome)' : 'Install on iPhone / iPad (Safari)'}
              </p>
              <ol className="mt-2.5 space-y-2 text-xs sm:text-sm text-white/80 list-decimal list-inside">
                <li>
                  Tap the <strong className="text-white">Share</strong> icon{' '}
                  {isIOSChrome ? '(top-right of Chrome address bar)' : '(bottom bar in Safari)'}.
                </li>
                <li>
                  Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-white">Add</strong> in the top-right corner.
                </li>
              </ol>
              {isInAppBrowser && (
                <p className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-100 leading-relaxed">
                  You opened this inside {browserLabel}. Tap the Safari compass icon or copy the
                  link below and open it in Safari first.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="flex flex-1 min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-semibold text-white/90 hover:bg-white/10"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? 'Link Copied!' : 'Copy App Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => onClose(true)}
                className="min-h-[44px] rounded-xl bg-white/10 px-5 text-xs sm:text-sm font-semibold text-white hover:bg-white/15"
              >
                Got it
              </button>
            </div>
          </div>
        ) : isAndroid && isInAppBrowser ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 space-y-2.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                <Smartphone className="h-3.5 w-3.5" />
                <span>Opened in {browserLabel} — Switch to Chrome to Install</span>
              </p>
              <p className="text-xs text-amber-100/90 leading-relaxed">
                Android blocks app installation inside {browserLabel} (like WhatsApp, Mi Browser,
                Vivo, or Oppo browser). Open this link in <strong className="text-white">Google Chrome</strong> to install ClassBell in one tap.
              </p>
            </div>

            <div className="space-y-2.5">
              {chromeIntentUrl && (
                <a
                  href={chromeIntentUrl}
                  className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110"
                >
                  <Chrome className="h-4 w-4" />
                  <span>Open in Google Chrome</span>
                </a>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex flex-1 min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white hover:bg-white/10"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Copied! Paste in Chrome' : 'Copy Link for Chrome'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-semibold text-white/75 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <Smartphone className="h-3.5 w-3.5" />
                <span>
                  {isSamsungBrowser
                    ? 'Install on Samsung Internet'
                    : isAndroid
                      ? 'Install in Chrome (Android)'
                      : 'Install in Google Chrome'}
                </span>
              </p>

              {isSamsungBrowser ? (
                <ol className="space-y-2 text-xs sm:text-sm text-white/80 list-decimal list-inside">
                  <li>
                    Tap the <strong className="text-white">Download / Install (↓)</strong> icon in
                    the Samsung Internet address bar.
                  </li>
                  <li>
                    Or tap the <strong className="text-white">☰ Menu</strong> (bottom-right) →{' '}
                    <strong className="text-white">Add page to</strong> →{' '}
                    <strong className="text-white">Home screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-white">Install</strong> /{' '}
                    <strong className="text-white">Add</strong> to finish.
                  </li>
                </ol>
              ) : isAndroid ? (
                <>
                  <ol className="space-y-2 text-xs sm:text-sm text-white/80 list-decimal list-inside">
                    <li>
                      Make sure this page is open in <strong className="text-white">Google Chrome</strong> (not incognito).
                    </li>
                    <li>
                      Tap the{' '}
                      <span className="inline-flex items-center gap-0.5 rounded bg-white/10 px-1.5 py-0.5 font-semibold text-white">
                        <MoreVertical className="h-3 w-3" /> menu
                      </span>{' '}
                      in Chrome&apos;s top-right corner.
                    </li>
                    <li>
                      Tap <strong className="text-white">Add to Home screen</strong> → choose{' '}
                      <strong className="text-white">Install</strong> (not Create shortcut).
                    </li>
                  </ol>
                  <p className="rounded-xl border border-sky-400/20 bg-sky-500/10 p-2.5 text-[11px] text-sky-100/90 leading-relaxed">
                    <strong className="text-sky-200">Redmi / Xiaomi / POCO / Vivo / Oppo tip:</strong>{' '}
                    If the icon doesn&apos;t appear on your Home Screen after tapping Install, open
                    Phone <strong>Settings → Apps → Chrome → Permissions</strong> and allow{' '}
                    <strong>Home screen shortcuts</strong>.
                  </p>
                </>
              ) : (
                <ol className="space-y-2 text-xs sm:text-sm text-white/80 list-decimal list-inside">
                  <li>
                    Open ClassBell directly in a <strong className="text-white">Chrome tab</strong>.
                  </li>
                  <li>
                    Click the <strong className="text-white">Install</strong> icon on the right side
                    of Chrome&apos;s address bar (or open{' '}
                    <strong className="text-white">⋮ Menu → Cast, save, and share → Install</strong>
                    ).
                  </li>
                  <li>
                    Click <strong className="text-white">Install</strong> to add ClassBell to your
                    device.
                  </li>
                </ol>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {isInIframe && openUrl ? (
                <a
                  href={openUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 whitespace-nowrap"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Open in Chrome Tab</span>
                </a>
              ) : isAndroid && chromeIntentUrl && !isSamsungBrowser ? (
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex flex-1 min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/10"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Link Copied!' : 'Copy App Link'}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onClose(true)}
                className={`${
                  isInIframe || (isAndroid && !isSamsungBrowser) ? 'sm:w-auto px-5' : 'w-full'
                } min-h-[44px] rounded-xl border border-white/12 bg-white/[0.06] text-xs sm:text-sm font-semibold text-white/85 hover:bg-white/10`}
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};

export const PWAInstallPopup: React.FC = () => {
  const {isInstallable, isInstalled} = usePWAInstall();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (isInstalled) {
      setOpen(false);
      return;
    }
    if (wasPopupRecentlyDismissed()) return;

    const delay = isInstallable ? 900 : 1800;
    const timer = window.setTimeout(() => {
      setOpen(true);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isInstalled, isInstallable]);

  if (isInstalled || !open) return null;

  return (
    <ChromeInstallModal
      onClose={(remember) => {
        if (remember) markPopupDismissed();
        setOpen(false);
      }}
    />
  );
};

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, isInAppBrowser, install} = usePWAInstall();
  const [showModal, setShowModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowModal(true);
      }
      return;
    }
    setShowModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
          isInstallable
            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
            : 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10'
        }`}
      >
        {isIOS ? <Share className="h-3.5 w-3.5" /> : <Download className="h-4 w-4" />}
        <span>
          {compact
            ? 'Install'
            : isInAppBrowser
              ? 'Open in Chrome'
              : isIOS
                ? 'Install App'
                : 'Install via Chrome'}
        </span>
      </button>

      {showModal && <ChromeInstallModal onClose={() => setShowModal(false)} />}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2.5 rounded-xl border border-amber-400/30 bg-amber-950/90 px-4 py-2.5 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
      <span>Offline mode — showing cached schedule</span>
    </div>
  );
};
