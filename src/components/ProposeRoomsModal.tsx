import React, {useState} from 'react';
import {motion} from 'motion/react';
import {CheckCircle2, Clock, DoorOpen, Plus, Send, Trash2, X, XCircle} from 'lucide-react';
import {BATCH_LABEL_MAP, type BatchId, type BatchRoomDoc} from '../types';

interface DraftRoomRow {
  tempId: string;
  name: string;
  subjectGroup: string;
  location: string;
  capacity: number;
}

interface ProposeRoomsModalProps {
  isOpen: boolean;
  batch: BatchId;
  isAdmin: boolean;
  mySubmittedRooms: BatchRoomDoc[];
  onClose: () => void;
  onSubmitRooms: (
    rooms: Array<{name: string; subjectGroup: string; location: string; capacity: number}>
  ) => Promise<void>;
  onWithdrawPending: (roomId: string) => Promise<void>;
}

const GROUP_PRESETS = ['Major-2.1', 'Major-2.2', 'Minor-1', 'Practical / Lab'];

function makeBlankRow(index: number): DraftRoomRow {
  return {
    tempId: `row_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    subjectGroup: '',
    location: '',
    capacity: 40,
  };
}

export const ProposeRoomsModal: React.FC<ProposeRoomsModalProps> = ({
  isOpen,
  batch,
  isAdmin,
  mySubmittedRooms,
  onClose,
  onSubmitRooms,
  onWithdrawPending,
}) => {
  const [rows, setRows] = useState<DraftRoomRow[]>([makeBlankRow(1), makeBlankRow(2)]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const updateRow = <K extends keyof DraftRoomRow>(
    tempId: string,
    field: K,
    value: DraftRoomRow[K]
  ) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? {...r, [field]: value} : r)));
  };

  const addRow = () => {
    if (rows.length >= 12) return;
    setRows((prev) => [...prev, makeBlankRow(prev.length + 1)]);
  };

  const removeRow = (tempId: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = rows
      .map((r) => ({
        name: r.name.trim(),
        subjectGroup: r.subjectGroup.trim(),
        location: r.location.trim(),
        capacity: r.capacity || 40,
      }))
      .filter((r) => r.name.length > 0);

    if (cleaned.length === 0) {
      setError('Enter at least one room name or number.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onSubmitRooms(cleaned);
      setRows([makeBlankRow(1), makeBlankRow(2)]);
      setSuccessMsg(
        isAdmin
          ? `Added ${cleaned.length} room${cleaned.length > 1 ? 's' : ''} — live immediately for ${BATCH_LABEL_MAP[batch]}.`
          : `Submitted ${cleaned.length} room${cleaned.length > 1 ? 's' : ''} for ${BATCH_LABEL_MAP[batch]} admin approval.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit rooms.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4">
      <motion.div
        initial={{opacity: 0, y: 24}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="glass-card-elevated w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 sm:p-6"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/20 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-400">
              {BATCH_LABEL_MAP[batch]} · Multi-Room Classes
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-white">
              Create Rooms for Major & Minor Periods
            </h2>
            <p className="mt-1 text-xs text-white/60">
              {isAdmin
                ? `Add multiple rooms at once for split Major/Minor periods. As Admin, rooms go live immediately for ${BATCH_LABEL_MAP[batch]}.`
                : `When Major or Minor classes run in multiple rooms at the same time, add all rooms below. Once your ${BATCH_LABEL_MAP[batch]} admin approves them, they become live for everyone.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="space-y-3">
            {rows.map((row, idx) => (
              <div
                key={row.tempId}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/80">
                    <DoorOpen className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Room #{idx + 1}</span>
                  </span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeRow(row.tempId)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-white/50 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-white/60">Room Name / Number *</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={row.name}
                      onChange={(e) => updateRow(row.tempId, 'name', e.target.value)}
                      placeholder="e.g. Room 201 or Physics Lab"
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-white/60">
                      Major / Minor Subject Group (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={row.subjectGroup}
                      onChange={(e) => updateRow(row.tempId, 'subjectGroup', e.target.value)}
                      placeholder="e.g. Major-2.1 · Physics or Minor-1 · Chem"
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {GROUP_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        updateRow(
                          row.tempId,
                          'subjectGroup',
                          row.subjectGroup.startsWith(preset) ? row.subjectGroup : `${preset} · `
                        )
                      }
                      className="min-h-[30px] rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-white/65 hover:bg-white/10 hover:text-white"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-white/60">Building / Floor (optional)</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={row.location}
                      onChange={(e) => updateRow(row.tempId, 'location', e.target.value)}
                      placeholder="e.g. Science Block, 2nd Floor"
                      className="mt-1 w-full min-h-[40px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-white/60">Seats</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={row.capacity}
                      onChange={(e) =>
                        updateRow(
                          row.tempId,
                          'capacity',
                          Math.max(1, Math.min(500, Number(e.target.value) || 40))
                        )
                      }
                      className="mt-1 w-full min-h-[40px] rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addRow}
            disabled={rows.length >= 12}
            className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.02] px-4 text-xs font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-40"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            <span>Add Another Room ({rows.length}/12)</span>
          </button>

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
              {successMsg}
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] rounded-xl border border-white/12 bg-white/[0.04] px-5 text-sm font-semibold text-white/80 hover:bg-white/10"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Submitting...'
                  : isAdmin
                    ? 'Create & Publish Rooms'
                    : 'Submit Rooms for Admin Approval'}
              </span>
            </button>
          </div>
        </form>

        {/* Student's Own Submitted Rooms Status Tracker */}
        {mySubmittedRooms.length > 0 && (
          <div className="mt-6 border-t border-white/10 pt-4 space-y-2.5">
            <p className="text-xs font-semibold text-white/70">
              Your Submitted Rooms ({mySubmittedRooms.length})
            </p>
            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/10 bg-white/[0.02]">
              {mySubmittedRooms.map((room) => (
                <div
                  key={room.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">
                      <span className="font-mono">{room.name}</span>
                      {room.subjectGroup ? (
                        <span className="ml-2 font-normal text-white/60">
                          · {room.subjectGroup}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                      {room.status === 'approved' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="h-3 w-3" />
                          Live · Approved by {room.approvedByName || 'Admin'}
                        </span>
                      ) : room.status === 'rejected' ? (
                        <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                          <XCircle className="h-3 w-3" />
                          Not approved
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                          <Clock className="h-3 w-3" />
                          Pending {BATCH_LABEL_MAP[batch]} Admin approval
                        </span>
                      )}
                    </p>
                  </div>

                  {room.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void onWithdrawPending(room.id)}
                      className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-white/60 hover:border-rose-500/40 hover:text-rose-300"
                    >
                      Withdraw
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};
