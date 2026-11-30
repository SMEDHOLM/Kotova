import type { FormEvent } from 'react';
import { MapPin, MessageSquareWarning, Pause, Play } from 'lucide-react';
import type { Shift } from '../types/shifts';

type ShiftClockAction = 'start' | 'pause' | 'resume';

interface CleanerShiftActionsProps {
  shift: Shift;
  busy: boolean;
  onMarkOnTheWay: (shift: Shift) => void;
  onClockAction: (shift: Shift, action: ShiftClockAction) => void;
  onOpenIssueForm: () => void;
}

interface CleanerIssueReportFormProps {
  shiftId: string;
  open: boolean;
  busy: boolean;
  draft: string;
  setDraft: (value: string) => void;
  onCancel: () => void;
  onSubmit: (shiftId: string, report: string) => Promise<boolean>;
}

export default function CleanerShiftActions({
  shift,
  busy,
  onMarkOnTheWay,
  onClockAction,
  onOpenIssueForm,
}: CleanerShiftActionsProps) {
  const canControlClock =
    shift.status === 'assigned' ||
    shift.status === 'on_the_way' ||
    shift.status === 'in_progress';

  return (
    <>
      {shift.status === 'assigned' && !shift.startedAt && (
        <button
          type="button"
          onClick={() => onMarkOnTheWay(shift)}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-900 hover:bg-violet-100 disabled:opacity-50"
        >
          <MapPin className="h-3.5 w-3.5" />
          Olen matkalla
        </button>
      )}

      {canControlClock && (
        <button
          type="button"
          onClick={() =>
            onClockAction(
              shift,
              shift.status === 'in_progress'
                ? shift.pausedAt
                  ? 'resume'
                  : 'pause'
                : 'start'
            )
          }
          disabled={busy}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${
            shift.status === 'in_progress'
              ? shift.pausedAt
                ? 'bg-blue-700 hover:bg-blue-800'
                : 'bg-amber-600 hover:bg-amber-700'
              : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          {shift.status === 'in_progress' ? (
            shift.pausedAt ? (
              <Play className="h-3.5 w-3.5" />
            ) : (
              <Pause className="h-3.5 w-3.5" />
            )
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {shift.status === 'in_progress'
            ? shift.pausedAt
              ? 'Jatka työtä'
              : 'Keskeytä työ'
            : 'Aloita vuoro'}
        </button>
      )}

      {canControlClock && (
        <button
          type="button"
          onClick={onOpenIssueForm}
          className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-900 hover:bg-orange-100"
        >
          <MessageSquareWarning className="h-3.5 w-3.5" />
          Ilmoita ongelmasta
        </button>
      )}
    </>
  );
}

export function CleanerIssueReportForm({
  shiftId,
  open,
  busy,
  draft,
  setDraft,
  onCancel,
  onSubmit,
}: CleanerIssueReportFormProps) {
  if (!open) return null;

  function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const report = draft.trim();
    if (!report || busy) return;

    void onSubmit(shiftId, report).then((succeeded) => {
      if (succeeded) onCancel();
    });
  }

  return (
    <form onSubmit={submitIssue} className="space-y-2 border-t border-slate-100 pt-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-slate-700">
          Kuvaile vuoron ongelma työnjohdolle
        </span>
        <textarea
          required
          maxLength={2000}
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
        >
          Peruuta
        </button>
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
        >
          Lähetä ilmoitus
        </button>
      </div>
    </form>
  );
}
