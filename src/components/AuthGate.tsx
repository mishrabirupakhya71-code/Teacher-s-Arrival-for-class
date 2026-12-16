import React, {useState} from 'react';
import {motion} from 'motion/react';
import {BellRing, BookOpen, Building2, Check, GraduationCap, Lock, LogIn, ShieldCheck} from 'lucide-react';
import {
  BATCH_LABEL_MAP,
  BATCH_LIST,
  buildBatchInviteUrl,
  copyTextToClipboard,
  INSTITUTION_LABEL,
  type BatchId,
  type UniversitySetup,
  type UserPrivateDoc,
} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface SignInScreenProps {
  invitedBatch: BatchId | null;
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  invitedBatch,
  onSignIn,
  loading,
  error,
}) => {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
      <motion.div
        initial={{opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.25}}
        className="glass-card-elevated w-full max-w-md rounded-3xl p-7 sm:p-8"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-sky-500 text-slate-950 shadow-lg shadow-emerald-500/20">
            <BellRing className="h-6 w-6" />
          </div>
          <PWAInstallButton />
        </div>

        <h1 className="mt-6 text-3xl font-bold tracking-tight text-white">ClassBell</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/65">
          Real-time teacher arrival alerts, roll-call warnings, and live timetable tracking for{' '}
          {import.meta.env.VITE_INSTITUTION_NAME?.trim() || import.meta.env.VITE_DEPARTMENT_NAME?.trim()
            ? INSTITUTION_LABEL
            : 'your university'}.
        </p>

        {invitedBatch && (
          <div className="mt-5 rounded-2xl border border-emerald-400/40 bg-emerald-500/12 p-4">
            <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Lock className="h-3.5 w-3.5" />
              <span>Batch Registration Link · {BATCH_LABEL_MAP[invitedBatch]}</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-white/75">
              Your account will be registered to{' '}
              <strong className="text-white">{BATCH_LABEL_MAP[invitedBatch]}</strong> so you can
              press Teacher Arrived &amp; propose rooms for your class (while still viewing other
              batches).
            </p>
          </div>
        )}

        <div className="mt-6 space-y-3 border-y border-white/10 py-5 text-sm text-white/75">
          <p>Students join their class using a registration link from their university admin.</p>
          <p>Peer confirmation and false-alarm flags keep alerts accurate and prank-free.</p>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => void onSignIn()}
          className="mt-6 flex w-full min-h-[48px] items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          <span>
            {loading
              ? 'Signing in...'
              : invitedBatch
                ? `Continue with Google (${BATCH_LABEL_MAP[invitedBatch]})`
                : 'Continue with Google'}
          </span>
        </button>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-white/45">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Batch-verified accounts prevent cross-class prank alerts</span>
        </p>
      </motion.div>
    </div>
  );
};

interface UniversitySetupProps {
  userName: string;
  saving: boolean;
  error?: string | null;
  onCreate: (setup: UniversitySetup) => Promise<UserPrivateDoc>;
  onComplete: (profile: UserPrivateDoc) => void;
  onChooseBuiltIn: () => void;
}

export const UniversitySetupScreen: React.FC<UniversitySetupProps> = ({
  userName,
  saving,
  error,
  onCreate,
  onComplete,
  onChooseBuiltIn,
}) => {
  const [universityName, setUniversityName] = useState('');
  const [departmentName, setDepartmentName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [cohortName, setCohortName] = useState('');
  const [createdProfile, setCreatedProfile] = useState<UserPrivateDoc | null>(null);
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fields: Array<{
    label: string;
    value: string;
    maxLength: number;
    setValue: (value: string) => void;
  }> = [
    {label: 'University', value: universityName, maxLength: 120, setValue: setUniversityName},
    {label: 'Department', value: departmentName, maxLength: 100, setValue: setDepartmentName},
    {label: 'Branch / Program', value: branchName, maxLength: 100, setValue: setBranchName},
    {label: 'Student cohort / class', value: cohortName, maxLength: 80, setValue: setCohortName},
  ];

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    try {
      const profile = await onCreate({universityName, departmentName, branchName, cohortName});
      setCreatedProfile(profile);
      setInviteUrl(buildBatchInviteUrl(profile.batch));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create your university setup.');
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-10">
      <div className="glass-card-elevated w-full max-w-xl rounded-3xl p-7 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          {createdProfile ? <Check className="h-6 w-6" /> : <Building2 className="h-6 w-6" />}
        </div>
        <h1 className="mt-5 text-2xl sm:text-3xl font-bold text-white">
          {createdProfile ? 'Your ClassBell space is ready' : `Welcome, ${userName.split(' ')[0]}`}
        </h1>

        {createdProfile ? (
          <>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              {createdProfile.universityName} · {createdProfile.departmentName} ·{' '}
              {createdProfile.branchName} · {createdProfile.cohortName}
            </p>
            <p className="mt-5 text-sm font-semibold text-white">Share this student registration link</p>
            <div className="mt-2 flex gap-2">
              <input
                readOnly
                value={inviteUrl}
                aria-label="Student registration link"
                className="min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white/80"
              />
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(inviteUrl).then(setCopied);
                }}
                className="min-h-[44px] rounded-xl bg-emerald-400 px-4 text-xs font-bold text-slate-950"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => onComplete(createdProfile)}
              className="mt-6 w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3 text-sm font-bold text-slate-950"
            >
              Open Admin Dashboard
            </button>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              Set up your campus once. You will be the admin for this first cohort and can share its
              private registration link with students.
            </p>
            <ol className="mt-5 grid gap-2 text-xs text-white/65 sm:grid-cols-3">
              <li className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <Building2 className="mb-2 h-4 w-4 text-emerald-300" />
                1. Add university and department
              </li>
              <li className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <GraduationCap className="mb-2 h-4 w-4 text-emerald-300" />
                2. Name a branch and cohort
              </li>
              <li className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <BookOpen className="mb-2 h-4 w-4 text-emerald-300" />
                3. Share the link and add a timetable
              </li>
            </ol>
            <form onSubmit={(event) => void handleCreate(event)} className="mt-5 space-y-3">
              {fields.map(({label, value, maxLength, setValue}) => (
                <label key={label} className="block text-xs font-medium text-white/75">
                  {label}
                  <input
                    required
                    minLength={2}
                    maxLength={maxLength}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                  />
                </label>
              ))}
              {(error || formError) && (
                <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                  {error || formError}
                </p>
              )}
              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-60"
              >
                {saving ? 'Creating your ClassBell space...' : 'Create University Setup'}
              </button>
            </form>
            <p className="mt-4 text-center text-xs text-white/45">
              Already a student? Ask your class admin for a registration link.
            </p>
            <button
              type="button"
              onClick={onChooseBuiltIn}
              className="mt-3 w-full text-center text-xs text-emerald-300 hover:text-emerald-200"
            >
              Use one of the existing ClassBell batches instead
            </button>
          </>
        )}
      </div>
    </div>
  );
};

interface BatchOnboardingProps {
  userName: string;
  lockedBatch: BatchId | null;
  onSelectBatch: (batch: BatchId) => Promise<void>;
  saving: boolean;
  error?: string | null;
}

export const BatchOnboarding: React.FC<BatchOnboardingProps> = ({
  userName,
  lockedBatch,
  onSelectBatch,
  saving,
  error,
}) => {
  const [selected, setSelected] = useState<BatchId>(lockedBatch || BATCH_LIST[0].id);
  const activeSelection = lockedBatch || selected;

  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-10">
      <motion.div
        initial={{opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.22}}
        className="glass-card-elevated w-full max-w-lg rounded-3xl p-7 sm:p-8"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          {lockedBatch ? <Lock className="h-6 w-6" /> : <GraduationCap className="h-6 w-6" />}
        </div>

        <h1 className="mt-5 text-2xl sm:text-3xl font-bold text-white">
          Welcome, {userName.split(' ')[0]}
        </h1>

        {lockedBatch ? (
          <>
            <p className="mt-2 text-sm text-white/65">
              You opened the official registration link for{' '}
              <strong className="text-white">{BATCH_LABEL_MAP[lockedBatch]}</strong>. Your account
              will be permanently linked to this batch for posting alerts and proposing rooms. You
              can still view all other streams anytime.
            </p>

            <div className="mt-6 rounded-2xl border border-emerald-400/60 bg-emerald-500/15 px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-base font-bold text-white">{BATCH_LABEL_MAP[lockedBatch]}</p>
                <p className="text-xs text-emerald-200/80">
                  Embedded from your batch registration link
                </p>
              </div>
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-400 text-slate-950">
                <Check className="h-4 w-4 stroke-[3]" />
              </div>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-white/65">
              Choose your batch carefully. Your account will be locked to this batch for pressing{' '}
              <strong className="text-white/90">Teacher Arrived</strong> so students cannot trigger
              alerts for other classes (only an Admin can change it later).
            </p>

            <div className="mt-6 space-y-3">
              {BATCH_LIST.map((batch) => {
                const isSelected = activeSelection === batch.id;
                return (
                  <button
                    key={batch.id}
                    type="button"
                    onClick={() => setSelected(batch.id)}
                    className={`flex w-full min-h-[64px] items-center justify-between rounded-2xl border px-5 py-4 text-left transition ${
                      isSelected
                        ? 'border-emerald-400/60 bg-emerald-500/15'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                    }`}
                  >
                    <div>
                      <p className="text-base font-bold text-white">{batch.label}</p>
                      <p className="text-xs text-white/55">{batch.tagline}</p>
                    </div>
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full border ${
                        isSelected
                          ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                          : 'border-white/25 text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={() => void onSelectBatch(activeSelection)}
          className="mt-6 w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-60"
        >
          {saving
            ? 'Registering batch...'
            : `Confirm ${BATCH_LABEL_MAP[activeSelection]} & Enter`}
        </button>
      </motion.div>
    </div>
  );
};

