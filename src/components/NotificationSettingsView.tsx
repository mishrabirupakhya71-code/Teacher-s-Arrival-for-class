import React, {useState} from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  ExternalLink,
  Lock,
  RefreshCw,
  RotateCw,
  Smartphone,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {
  BATCH_LABEL_MAP,
  getShareableAppOrigin,
  type BatchId,
  type BatchMeta,
  type NotificationPrefs,
} from '../types';
import {
  dispatchClassNotification,
  getBrowserNotificationPermission,
  isAndroidDevice,
  isStandalonePWA,
  queryNotificationPermission,
  requestBrowserNotificationPermission,
  type BrowserNotificationPermissionState,
} from '../lib/notifications';
import {PWAInstallButton} from './PWAInstallButton';

interface NotificationSettingsViewProps {
  homeBatch: BatchId;
  batchOptions: BatchMeta[];
  isAdmin: boolean;
  prefs: NotificationPrefs;
  permission?: BrowserNotificationPermissionState;
  onPermissionChange?: (next: BrowserNotificationPermissionState) => void;
  onUpdatePrefs: (next: NotificationPrefs) => void;
  onChangeHomeBatch: (batch: BatchId) => Promise<void>;
}

function formatPermissionLabel(perm: BrowserNotificationPermissionState): string {
  switch (perm) {
    case 'granted':
      return 'Allowed';
    case 'default':
      return 'Not set yet';
    case 'denied':
      return 'Blocked in browser / phone settings';
    case 'iframe-blocked':
      return 'Preview frame (open in Chrome)';
    case 'ios-install-required':
      return 'Add to Home Screen required (iPhone/iPad)';
    default:
      return 'Not supported';
  }
}

export const NotificationSettingsView: React.FC<NotificationSettingsViewProps> = ({
  homeBatch,
  batchOptions,
  isAdmin,
  prefs,
  permission: controlledPermission,
  onPermissionChange,
  onUpdatePrefs,
  onChangeHomeBatch,
}) => {
  const [localPermission, setLocalPermission] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const permission = controlledPermission ?? localPermission;

  const setPermission = (next: BrowserNotificationPermissionState) => {
    setLocalPermission(next);
    onPermissionChange?.(next);
  };

  const [requesting, setRequesting] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<string | null>(null);

  const shareUrl = getShareableAppOrigin();
  const isAndroid = isAndroidDevice();
  const isStandalone = isStandalonePWA();
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const handleEnableBrowserAlerts = async () => {
    setRequesting(true);
    setStatusNote(null);
    try {
      const {permission: result} = await requestBrowserNotificationPermission();
      setPermission(result);

      if (result === 'granted') {
        const nextPrefs = {
          ...prefs,
          browserAlertsEnabled: true,
          soundEnabled: true,
        };
        onUpdatePrefs(nextPrefs);
        await dispatchClassNotification({
          title: `Instant Alerts Active · ${BATCH_LABEL_MAP[homeBatch]}`,
          body: 'You will be notified immediately when a teacher arrives or attendance begins.',
          tag: 'classbell-enabled',
          urgent: false,
          prefs: nextPrefs,
        });
        setStatusNote('Instant push notifications & alert chimes are now active!');
      } else if (result === 'iframe-blocked') {
        onUpdatePrefs({...prefs, soundEnabled: true, vibrateEnabled: true});
        setStatusNote(
          'Embedded preview windows always report notifications as blocked even when Chrome allows them. Tap "Open in Chrome" below to activate real phone push alerts.'
        );
      } else if (result === 'ios-install-required') {
        setStatusNote(
          'On iPhone/iPad, Safari only enables push notifications after you tap Share → Add to Home Screen and open ClassBell from the Home Screen icon.'
        );
      } else if (result === 'denied') {
        setStatusNote(
          isAndroid
            ? 'Chrome is still reporting notifications as blocked. Make sure BOTH Chrome Site Notifications AND Android Phone Settings → Apps → Chrome → Notifications are enabled, then tap "Reload App".'
            : 'Notifications are currently blocked for this site. Click the tune/lock icon left of the URL → Notifications → Allow, then tap "Reload App".'
        );
      } else if (result === 'unsupported') {
        setStatusNote(
          'This browser does not support Web Push notifications. Open ClassBell in Google Chrome for push alerts (in-app sound & banners still work here).'
        );
      } else {
        setStatusNote('Permission prompt was dismissed. Tap Allow Notifications again and choose Allow.');
      }
    } finally {
      setRequesting(false);
    }
  };

  const handleRecheckPermission = async () => {
    setRequesting(true);
    setStatusNote(null);
    try {
      // First query all live browser APIs; if Chrome reset to prompt/allowed, also attempt requestPermission on user gesture
      const live = await queryNotificationPermission();
      if (live === 'granted') {
        setPermission('granted');
        onUpdatePrefs({...prefs, browserAlertsEnabled: true});
        setStatusNote('Notifications are allowed! You are all set.');
        return;
      }
      if (live === 'default' || live === 'denied') {
        const {permission: afterTry} = await requestBrowserNotificationPermission();
        setPermission(afterTry);
        if (afterTry === 'granted') {
          onUpdatePrefs({...prefs, browserAlertsEnabled: true, soundEnabled: true});
          setStatusNote('Notifications are now active on your phone!');
          return;
        }
      } else {
        setPermission(live);
      }

      setStatusNote(
        isAndroid
          ? 'Still blocked by Chrome/Android. If you just turned it ON in Chrome or Android Settings, tap "Reload App" so Chrome refreshes the permission.'
          : 'Still blocked in browser settings. Set Notifications to Allow for this URL, then tap "Reload App".'
      );
    } finally {
      setRequesting(false);
    }
  };

  const handleTestNotification = async () => {
    const res = await dispatchClassNotification({
      title: `ClassBell Test · ${BATCH_LABEL_MAP[homeBatch]}`,
      body: 'Teacher arrived — instant classroom alerts are working on your device.',
      tag: `classbell-test-${Date.now()}`,
      urgent: false,
      prefs,
    });
    setTestFeedback(
      res.channel === 'service-worker'
        ? 'Phone Push Notification & Chime Sent!'
        : res.channel === 'browser'
          ? 'Browser Notification & Chime Sent!'
          : 'In-App Chime Played! Enable Chrome notifications above for lock-screen popups.'
    );
    window.setTimeout(() => setTestFeedback(null), 4500);
  };

  const handleBatchSwitch = async (nextBatch: BatchId) => {
    if (nextBatch === homeBatch) return;
    setSavingBatch(true);
    try {
      await onChangeHomeBatch(nextBatch);
    } finally {
      setSavingBatch(false);
    }
  };

  const showTroubleshootingBox =
    Boolean(statusNote) ||
    permission === 'denied' ||
    permission === 'iframe-blocked' ||
    permission === 'ios-install-required';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-emerald-400">Device &amp; Batch Alerts</p>
        <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-white">Notifications &amp; Phone App</h2>
        <p className="mt-1 text-sm text-white/60">
          Control how your phone alerts you when a teacher walks in or attendance begins.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Push Alert Permission & Toggles */}
        <div className="glass-card rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white">Real-Time Push Alerts</h3>
              <p className="mt-1 text-xs text-white/60">
                Status:{' '}
                <span
                  className={`font-semibold ${
                    permission === 'granted'
                      ? 'text-emerald-400'
                      : permission === 'denied' || permission === 'iframe-blocked'
                        ? 'text-amber-300'
                        : 'text-white/90'
                  }`}
                >
                  {formatPermissionLabel(permission)}
                </span>
              </p>
            </div>
            {permission === 'granted' ? (
              <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>Active</span>
              </span>
            ) : permission === 'iframe-blocked' ? (
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open in Chrome</span>
              </a>
            ) : permission === 'denied' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={requesting}
                  onClick={() => void handleRecheckPermission()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{requesting ? 'Checking...' : 'Re-check'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white/90 hover:bg-white/10 whitespace-nowrap"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Reload App</span>
                </button>
              </div>
            ) : permission === 'default' ? (
              <button
                type="button"
                disabled={requesting}
                onClick={() => void handleEnableBrowserAlerts()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
              >
                <Bell className="h-4 w-4" />
                <span>{requesting ? 'Requesting...' : 'Allow Notifications'}</span>
              </button>
            ) : null}
          </div>

          {showTroubleshootingBox && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-100 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1.5 leading-relaxed">
                  {statusNote ? (
                    <p>{statusNote}</p>
                  ) : permission === 'iframe-blocked' ? (
                    <p>
                      Chrome automatically blocks notifications inside embedded preview frames — even
                      when you have allowed them in Chrome settings. Open ClassBell directly in a
                      Chrome tab or install it to your Home Screen to enable push alerts.
                    </p>
                  ) : permission === 'ios-install-required' ? (
                    <p>
                      On iPhone/iPad, tap the Safari <strong>Share</strong> icon →{' '}
                      <strong>Add to Home Screen</strong>, then open the ClassBell icon to enable
                      push alerts.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="font-semibold text-amber-200">
                        Already allowed in Chrome but still seeing Blocked? Check both places on your
                        phone:
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-amber-100/90">
                        <li>
                          {isStandalone ? (
                            <>
                              Long-press the <strong>ClassBell</strong> icon on your home screen →{' '}
                              <strong>App info</strong> → <strong>Notifications</strong> →{' '}
                              <strong>Allow</strong>.
                            </>
                          ) : (
                            <>
                              Tap the <strong>tune/lock icon</strong> left of the URL bar →{' '}
                              <strong>Permissions</strong> → <strong>Notifications</strong> →{' '}
                              <strong>Allow</strong> (for <span className="font-mono">{currentHost}</span>).
                            </>
                          )}
                        </li>
                        {isAndroid && (
                          <li>
                            Open phone <strong>Settings → Apps → Chrome → Notifications</strong> and
                            turn <strong>Allow notifications ON</strong> (Android blocks all website
                            alerts if Chrome&apos;s system notifications are off).
                          </li>
                        )}
                        <li>
                          Come back here and tap <strong>Reload App</strong> so Chrome applies the
                          updated permission immediately.
                        </li>
                      </ol>
                    </div>
                  )}
                </div>
              </div>
              {permission === 'iframe-blocked' && shareUrl && (
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in Chrome Tab to Enable</span>
                </a>
              )}
            </div>
          )}

          <div className="space-y-3 border-t border-white/10 pt-4">
            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <BellRing className="h-4 w-4 text-emerald-400" />
                <div>
                  <p className="text-sm font-medium text-white">Browser / PWA notifications</p>
                  <p className="text-xs text-white/50">Show device pop-up on arrival or roll call</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.browserAlertsEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onUpdatePrefs({...prefs, browserAlertsEnabled: checked});
                  if (checked && (permission === 'default' || permission === 'denied')) {
                    void handleEnableBrowserAlerts();
                  }
                }}
                className="h-5 w-5 accent-emerald-500"
              />
            </label>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Volume2 className="h-4 w-4 text-sky-400" />
                <div>
                  <p className="text-sm font-medium text-white">Alert chime sound</p>
                  <p className="text-xs text-white/50">Play distinct chime for arrivals &amp; attendance</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.soundEnabled}
                onChange={(e) => onUpdatePrefs({...prefs, soundEnabled: e.target.checked})}
                className="h-5 w-5 accent-emerald-500"
              />
            </label>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Vibrate className="h-4 w-4 text-amber-400" />
                <div>
                  <p className="text-sm font-medium text-white">Phone vibration</p>
                  <p className="text-xs text-white/50">Vibrate pattern on supported mobile browsers</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.vibrateEnabled}
                onChange={(e) => onUpdatePrefs({...prefs, vibrateEnabled: e.target.checked})}
                className="h-5 w-5 accent-emerald-500"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => void handleTestNotification()}
            className="w-full min-h-[44px] rounded-xl border border-white/15 bg-white/[0.05] px-4 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
          >
            {testFeedback || 'Send Test Notification & Chime'}
          </button>
        </div>

        {/* Home Batch & Phone Install */}
        <div className="space-y-5">
          <div className="glass-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">Your Registered Batch</h3>
              {!isAdmin && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Verified &amp; Locked</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-white/60">
              {isAdmin
                ? 'Push notifications trigger automatically for your subscribed batch. As an Admin, you can also switch your home batch anytime.'
                : `Your account is registered to ${BATCH_LABEL_MAP[homeBatch]}. You receive push alerts and can press Teacher Arrived exclusively for ${BATCH_LABEL_MAP[homeBatch]}, while still viewing other batches in read-only mode.`}
            </p>
            {isAdmin ? (
              <div className="mt-4 space-y-2.5">
                {batchOptions.map((b) => {
                  const selected = homeBatch === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={savingBatch}
                      onClick={() => void handleBatchSwitch(b.id)}
                      className={`flex w-full min-h-[52px] items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                        selected
                          ? 'border-emerald-400/50 bg-emerald-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{b.label}</p>
                        <p className="text-xs text-white/50">{b.tagline}</p>
                      </div>
                      {selected && <Check className="h-4 w-4 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-500/12 px-4 py-3.5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-white">{BATCH_LABEL_MAP[homeBatch]}</p>
                  <p className="text-xs text-white/60">
                    Contact a batch admin if you joined with the wrong stream link.
                  </p>
                </div>
                <Lock className="h-4 w-4 text-emerald-400 shrink-0" />
              </div>
            )}
          </div>

          <div className="glass-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Install on Every Student&apos;s Phone</h3>
                  <p className="mt-1 text-xs text-white/60">
                    Add ClassBell to your home screen for full-screen standalone launch and faster
                    one-tap access when a teacher walks in.
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
