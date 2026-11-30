import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import CleanerShiftActions, { CleanerIssueReportForm } from './components/CleanerShiftActions';
import ManagerDashboard from './components/ManagerDashboard';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  LogOut,
  MapPin,
  MessageSquareWarning,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import type {
  ConflictCheckResult,
  FilterTab,
  LogEntry,
  Qualification,
  ReplacementCandidate,
  Shift,
  ShiftClockEvent,
  ShiftStatus,
  Worker,
  Profile,
} from './types/shifts';
import LoginForm from './LoginForm';
import { supabase, type Database } from './supabaseClient';

type ProfileRow = Database['public']['Tables']['profiles']['Row'];
type ShiftRow = Database['public']['Tables']['shifts']['Row'];
type ShiftClockEventRow = Database['public']['Tables']['shift_clock_events']['Row'];

const ALL_QUALIFICATIONS: Qualification[] = [
  'Avainkohde',
  'Työturvallisuuskortti',
  'Elintarvikehygienia',
];

function isQualification(value: string): value is Qualification {
  return ALL_QUALIFICATIONS.includes(value as Qualification);
}

// Convert database rows into the client-facing shift model.
function mapShiftRow(row: ShiftRow): Shift {
  return {
    id: row.id,
    title: row.title,
    address: row.address,
    date: row.shift_date,
    startTime: row.start_time.slice(0, 5),
    endTime: row.end_time.slice(0, 5),
    hours: row.hours,
    overtimeAllowed: row.overtime_allowed,
    assignedWorkerId: row.assigned_to,
    comment: row.shift_comment ?? undefined,
    absentWorkerName: row.absent_worker_name ?? undefined,
    issueReport: row.issue_report ?? undefined,
    issueReportedBy: row.issue_reported_by ?? undefined,
    issueReportedAt: row.issue_reported_at ?? undefined,
    startedAt: row.started_at,
    pausedAt: row.paused_at,
    status: row.status,
  };
}

function mapShiftClockEventRow(row: ShiftClockEventRow): ShiftClockEvent {
  return {
    id: row.id,
    shiftId: row.shift_id,
    actorId: row.actor_id,
    action: row.action,
    details: row.details,
    createdAt: row.created_at,
  };
}

// Convert database and form time strings into comparable minute counts.
function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// Shifts are same-day; invalid or overnight ranges therefore have no positive duration.
function calculateShiftHours(startTime: string, endTime: string): number {
  const durationMinutes = timeToMinutes(endTime) - timeToMinutes(startTime);
  return durationMinutes > 0 ? Math.round((durationMinutes / 60) * 100) / 100 : 0;
}

// Display numeric hours using the locale used by the Finnish-language interface.
function formatHours(hours: number): string {
  return hours.toLocaleString('fi-FI', { maximumFractionDigits: 2 });
}

// Treat shift intervals as half-open ranges so adjacent shifts do not overlap.
function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return timeToMinutes(aStart) < timeToMinutes(bEnd) && timeToMinutes(bStart) < timeToMinutes(aEnd);
}

// Format local timestamps for transient activity messages.
function formatTimeNow(): string {
  return new Date().toLocaleTimeString('fi-FI', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Build date-only values from local calendar fields to avoid UTC date shifts.
function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// The dashboard week starts on Monday, regardless of the input date's weekday.
function getWeekStart(dateString: string): string {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return formatLocalDate(date);
}

// Perform date arithmetic around midday to avoid daylight-saving boundary issues.
function addDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
}

// Parse date-only values at midday so timezone offsets do not change the displayed day.
function formatDateLabel(dateString: string, options?: Intl.DateTimeFormatOptions): string {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString('fi-FI', options);
}

const SHIFT_CLOCK_ACTION_LABELS: Record<ShiftClockEvent['action'], string> = {
  start: 'Aloitti vuoron',
  pause: 'Keskeytti työn',
  resume: 'Jatkoi työtä',
  on_the_way: 'Ilmoitti olevansa matkalla',
  issue_report: 'Ilmoitti ongelmasta',
};

const SHIFT_STATUS_LABELS: Record<ShiftStatus, string> = {
  open: 'Avoin',
  assigned: 'Määrätty',
  on_the_way: 'Matkalla',
  in_progress: 'Työ käynnissä',
  sick_leave: 'Sairauspoissaolo',
  done: 'Valmis',
};

export default function App() {
  // Session-scoped data is loaded from the authenticated Supabase user.
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [shiftClockEvents, setShiftClockEvents] = useState<ShiftClockEvent[]>([]);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string>('');
  const [signingOut, setSigningOut] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  // Prevent a request started for a previous account from replacing the active account's data.
  const activeUserIdRef = useRef<string | null>(null);

  // Dashboard navigation and temporary form state.
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [replacementShiftId, setReplacementShiftId] = useState<string | null>('s1');
  const [showNewShiftForm, setShowNewShiftForm] = useState<boolean>(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [calendarWeekStart, setCalendarWeekStart] = useState<string>(() =>
    getWeekStart(formatLocalDate(new Date()))
  );
  const [issueFormShiftId, setIssueFormShiftId] = useState<string | null>(null);
  const [issueDraft, setIssueDraft] = useState<string>('');
  const shiftFormRef = useRef<HTMLElement | null>(null);
  const shiftTitleInputRef = useRef<HTMLInputElement | null>(null);

  // Controlled values for creating or editing a shift.
  const [newTitle, setNewTitle] = useState<string>('');
  const [newAddress, setNewAddress] = useState<string>('');
  const [newDate, setNewDate] = useState<string>(() => formatLocalDate(new Date()));
  const [newStartTime, setNewStartTime] = useState<string>('08:00');
  const [newEndTime, setNewEndTime] = useState<string>('12:00');
  const [newOvertimeAllowed, setNewOvertimeAllowed] = useState<boolean>(false);
  const [newShiftComment, setNewShiftComment] = useState<string>('');
  const [newWorkerId, setNewWorkerId] = useState<string>('');
  const isManager = profile?.role === 'manager';
  // Reuse existing values as suggestions while still allowing managers to enter new ones.
  const existingProjectNames = useMemo(
    () =>
      Array.from(new Set(shifts.map((shift) => shift.title.trim()).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b, 'fi')
      ),
    [shifts]
  );
  const existingAddresses = useMemo(
    () =>
      Array.from(new Set(shifts.map((shift) => shift.address.trim()).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b, 'fi')
      ),
    [shifts]
  );
  const calculatedShiftHours = calculateShiftHours(newStartTime, newEndTime);
  const hasInvalidTimeRange = calculatedShiftHours <= 0;

  // These messages are transient client feedback; durable work events are loaded separately.
  const addLog = useCallback((message: string) => {
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: formatTimeNow(), message },
      ...prev,
    ]);
  }, []);

  // Load only rows the signed-in role is allowed to see, then derive assignments locally.
  const loadData = useCallback(
    async (silent = false) => {
      if (!session) return;

      if (!silent) setDataLoading(true);
      setDataError('');

      const { data: profileRow, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', session.user.id)
        .single<Profile>();

      if (activeUserIdRef.current !== session.user.id) return;

      if (profileError) {
        setProfile(null);
        setWorkers([]);
        setShifts([]);
        setShiftClockEvents([]);
        setDataError(
          `Profiilin haku epäonnistui: ${profileError.message}. Varmista, että profiles-taulussa on tälle käyttäjälle rivi.`
        );
        setDataLoading(false);
        return;
      }

      const profilesQuery = supabase
        .from('profiles')
        .select('id, full_name, role, qualifications')
        .eq('role', 'cleaner');
      const shiftsQuery = supabase.from('shifts').select(
        'id, title, address, shift_date, start_time, end_time, hours, overtime_allowed, shift_comment, assigned_to, absent_worker_name, issue_report, issue_reported_by, issue_reported_at, started_at, paused_at, status, created_at'
      );
      const shiftClockEventsQuery = supabase
        .from('shift_clock_events')
        .select('id, shift_id, actor_id, action, details, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (profileRow.role !== 'manager') {
        profilesQuery.eq('id', session.user.id);
        shiftsQuery.eq('assigned_to', session.user.id);
      }

      const [profilesResult, shiftsResult, shiftClockEventsResult] = await Promise.all([
        profilesQuery.returns<ProfileRow[]>(),
        shiftsQuery
          .order('shift_date', { ascending: true })
          .order('start_time', { ascending: true })
          .returns<ShiftRow[]>(),
        shiftClockEventsQuery.returns<ShiftClockEventRow[]>(),
      ]);

      // Discard results if the user signed out or switched accounts while these requests ran.
      if (activeUserIdRef.current !== session.user.id) return;

      setProfile(profileRow);

      if (profilesResult.error || shiftsResult.error || shiftClockEventsResult.error) {
        const errorMessage =
          profilesResult.error?.message ??
          shiftsResult.error?.message ??
          shiftClockEventsResult.error?.message ??
          '';
        setDataError(errorMessage);
        setWorkers([]);
        setShifts([]);
        setShiftClockEvents([]);
        setDataLoading(false);
        return;
      }

      const loadedShifts = shiftsResult.data.map(mapShiftRow);
      setShifts(loadedShifts);
      setShiftClockEvents(shiftClockEventsResult.data.map(mapShiftClockEventRow));
      setWorkers(
        profilesResult.data.map((worker) => ({
          id: worker.id,
          name: worker.full_name,
          qualifications: worker.qualifications.filter(isQualification),
          shiftIds: loadedShifts
            .filter((shift) => shift.assignedWorkerId === worker.id)
            .map((shift) => shift.id),
        }))
      );
      setDataLoading(false);
    },
    [session]
  );

  // Restore Supabase auth state and clear account-specific data when it changes.
  useEffect(() => {
    let mounted = true;

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setDataError(`Istunnon tarkistus epäonnistui: ${error.message}`);
      activeUserIdRef.current = data.session?.user.id ?? null;
      setSession(data.session);
      setDataLoading(Boolean(data.session));
      setAuthLoading(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      activeUserIdRef.current = nextSession?.user.id ?? null;
      setSession(nextSession);
      setDataLoading(Boolean(nextSession));
      setProfile(null);
      setWorkers([]);
      setShifts([]);
      setLogs([]);
      setShiftClockEvents([]);
      setDataError('');
      setReplacementShiftId(null);
      setShowNewShiftForm(false);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Subscribe to the dashboard's source tables for realtime updates.
  useEffect(() => {
    if (!session) return;

    void Promise.resolve().then(() => loadData());

    const channel = supabase
      .channel(`shared-shifts-${session.user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts' }, () => {
        void loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        void loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_clock_events' }, () => {
        void loadData(true);
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          addLog(`Reaaliaikainen päivitys ei ole käytettävissä: ${status}`);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session, loadData, addLog]);

  // Bring the manager's shift form into view when it opens or changes between create/edit modes.
  useEffect(() => {
    if (!showNewShiftForm) return;
    shiftFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    shiftTitleInputRef.current?.focus({ preventScroll: true });
  }, [showNewShiftForm, editingShiftId]);

  // Sum a worker's scheduled hours, optionally for one day and excluding the shift being edited.
  const getWorkerHours = useCallback(
    (
      workerId: string,
      shiftList: Shift[] = shifts,
      shiftDate?: string,
      excludedShiftId?: string
    ): number => {
      return shiftList
        .filter(
          (s) =>
            s.assignedWorkerId === workerId &&
            s.status !== 'sick_leave' &&
            (!shiftDate || s.date === shiftDate) &&
            s.id !== excludedShiftId
        )
        .reduce((sum, s) => sum + s.hours, 0);
    },
    [shifts]
  );

  // Return the same filtered shift set used by hour totals and conflict checks.
  const getWorkerShifts = useCallback(
    (
      workerId: string,
      shiftList: Shift[] = shifts,
      shiftDate?: string,
      excludedShiftId?: string
    ): Shift[] => {
      return shiftList.filter(
        (s) =>
          s.assignedWorkerId === workerId &&
          s.status !== 'sick_leave' &&
          (!shiftDate || s.date === shiftDate) &&
          s.id !== excludedShiftId
      );
    },
    [shifts]
  );

  // Exclude unavailable candidates, then rank eligible workers by remaining daily capacity.
  const evaluateReplacementCandidates = useCallback(
    (targetShift: Shift): ReplacementCandidate[] => {
      const candidates: ReplacementCandidate[] = [];

      for (const worker of workers) {
        if (worker.id === targetShift.assignedWorkerId) {
          continue;
        }

        const currentShifts = getWorkerShifts(worker.id, shifts, targetShift.date);
        const hasOverlap = currentShifts.some((s) =>
          overlaps(targetShift.startTime, targetShift.endTime, s.startTime, s.endTime)
        );

        const currentHours = getWorkerHours(worker.id, shifts, targetShift.date);
        const dailyHoursAfter = currentHours + targetShift.hours;

        if (
          hasOverlap ||
          (dailyHoursAfter > 8 && !targetShift.overtimeAllowed)
        ) {
          continue;
        }

        let score = 100;
        const reasons: string[] = ['Ei aikataulupäällekkäisyyttä'];

        const remainingCapacity = Math.max(0, 8 - dailyHoursAfter);
        score += remainingCapacity * 6;
        if (dailyHoursAfter > 8) {
          score -= (dailyHoursAfter - 8) * 12;
          reasons.push(`Ylityö: ${formatHours(dailyHoursAfter - 8)} h yli 8 tunnin päivärajan`);
        } else {
          reasons.push(`Työaika vuoron jälkeen ${formatHours(dailyHoursAfter)}/8 h`);
        }

        candidates.push({
          worker,
          score,
          dailyHoursAfter,
          hasOverlap,
          reasons,
        });
      }

      return candidates.sort((a, b) => b.score - a.score);
    },
    [getWorkerHours, getWorkerShifts, workers, shifts]
  );

  // Recalculate assignment warnings immediately as the manager edits the schedule.
  const newShiftConflict = useMemo<ConflictCheckResult>(() => {
    if (!newWorkerId) {
      return {
        hasOverlap: false,
        dailyHoursAfter: 0,
        exceedsEightHours: false,
        warnings: [],
      };
    }

    const worker = workers.find((w) => w.id === newWorkerId);
    if (!worker) {
      return {
        hasOverlap: false,
        dailyHoursAfter: 0,
        exceedsEightHours: false,
        warnings: [],
      };
    }

    const existing = getWorkerShifts(worker.id, shifts, newDate, editingShiftId ?? undefined);
    const hasOverlap = existing.some((s) =>
      overlaps(newStartTime, newEndTime, s.startTime, s.endTime)
    );
    const dailyHoursAfter =
      getWorkerHours(worker.id, shifts, newDate, editingShiftId ?? undefined) +
      calculatedShiftHours;
    const exceedsEightHours = dailyHoursAfter > 8;

    const warnings: string[] = [];
    if (hasInvalidTimeRange) {
      warnings.push('Loppuajan tulee olla alkuaikaa myöhemmin samana päivänä.');
    }
    if (hasOverlap) {
      warnings.push(`Aikataulupäällekkäisyys välillä ${newStartTime}–${newEndTime}`);
    }
    if (exceedsEightHours) {
      warnings.push(
        newOvertimeAllowed
          ? `Ylityö sallittu: päivän työaika on ${formatHours(dailyHoursAfter)} h`
          : `Päivittäinen työaika ylittää 8 h (${formatHours(dailyHoursAfter)} h / 8 h). Salli ylityö valintaruudusta.`
      );
    }

    return {
      hasOverlap,
      dailyHoursAfter,
      exceedsEightHours,
      warnings,
    };
  }, [
    newWorkerId,
    newDate,
    newStartTime,
    newEndTime,
    calculatedShiftHours,
    hasInvalidTimeRange,
    newOvertimeAllowed,
    editingShiftId,
    workers,
    shifts,
    getWorkerHours,
    getWorkerShifts,
  ]);

  // Persist the selected replacement and close the candidate panel after success.
  async function handleAssignReplacement(shiftId: string, workerId: string) {
    if (!isManager) return;
    const targetShift = shifts.find((s) => s.id === shiftId);
    const worker = workers.find((w) => w.id === workerId);
    if (!targetShift || !worker) return;

    setBusy(true);
    const { error } = await supabase
      .from('shifts')
      .update({
        assigned_to: worker.id,
        status: 'assigned',
        absent_worker_name: null,
      })
      .eq('id', shiftId);
    setBusy(false);

    if (error) {
      addLog(`Sijaisen määrääminen epäonnistui: ${error.message}`);
      return;
    }

    if (replacementShiftId === shiftId) {
      setReplacementShiftId(null);
    }

    addLog(
      `Sijainen määrätty: ${worker.name} otti kohteen "${targetShift.title}" (${targetShift.address}, ${targetShift.date}, ${targetShift.startTime}–${targetShift.endTime}).`
    );
    await loadData(true);
  }

  // Managers may change status directly, but work-related statuses require an assignee.
  async function handleManagerStatusChange(shift: Shift, status: ShiftStatus) {
    if (!isManager || busy || shift.status === status) return;

    const needsWorker =
      status === 'assigned' ||
      status === 'on_the_way' ||
      status === 'in_progress' ||
      status === 'sick_leave';
    if (needsWorker && !shift.assignedWorkerId) {
      addLog('Määrää ensin työntekijä ennen tätä tilamuutosta.');
      return;
    }

    const absentWorkerName =
      status === 'sick_leave'
        ? workers.find((worker) => worker.id === shift.assignedWorkerId)?.name ??
          shift.absentWorkerName ??
          'Työntekijä'
        : null;

    setBusy(true);
    const { error } = await supabase
      .from('shifts')
      .update({
        status,
        assigned_to: status === 'open' ? null : shift.assignedWorkerId,
        absent_worker_name: absentWorkerName,
      })
      .eq('id', shift.id);
    setBusy(false);

    if (error) {
      addLog(`Vuoron tilan muuttaminen epäonnistui: ${error.message}`);
      return;
    }

    addLog(`Vuoron "${shift.title}" tilaksi vaihdettu: ${SHIFT_STATUS_LABELS[status]}.`);
    await loadData(true);
  }

  // Record an absence through the manager's update or cleaner's role-checked RPC.
  async function handleReportSickLeave(shiftId: string) {
    const targetShift = shifts.find((s) => s.id === shiftId);
    if (!targetShift) return;
    if (!isManager && targetShift.assignedWorkerId !== session?.user.id) return;

    const absentName =
      workers.find((w) => w.id === targetShift.assignedWorkerId)?.name ??
      targetShift.absentWorkerName ??
      'Työntekijä';

    setBusy(true);
    const result = isManager
      ? await supabase
          .from('shifts')
          .update({
            absent_worker_name: absentName,
            status: 'sick_leave',
          })
          .eq('id', shiftId)
      : await supabase.rpc('update_own_shift_status', {
          p_shift_id: shiftId,
          p_status: 'sick_leave',
          p_absent_worker_name: absentName,
        });
    setBusy(false);

    if (result.error) {
      addLog(`Poissaolon ilmoittaminen epäonnistui: ${result.error.message}`);
      return;
    }

    if (isManager) setReplacementShiftId(shiftId);
    addLog(
      `Sairauspoissaolo ilmoitettu: ${absentName}, "${targetShift.title}" (${targetShift.date}).`
    );
    await loadData(true);
  }

  // Mark a shift complete for the manager or its assigned cleaner.
  async function handleMarkDone(shiftId: string) {
    const targetShift = shifts.find((s) => s.id === shiftId);
    if (!targetShift) return;
    if (!isManager && targetShift.assignedWorkerId !== session?.user.id) return;

    setBusy(true);
    const result = isManager
      ? await supabase.from('shifts').update({ status: 'done' }).eq('id', shiftId)
      : await supabase.rpc('update_own_shift_status', {
          p_shift_id: shiftId,
          p_status: 'done',
        });
    setBusy(false);

    if (result.error) {
      addLog(`Vuoron kuittaaminen epäonnistui: ${result.error.message}`);
      return;
    }

    addLog(`Kuittaus: Vuoro "${targetShift.title}" (${targetShift.date}) merkitty valmiiksi.`);
    await loadData(true);
  }

  // Work-clock transitions are validated by the database and recorded in the event log.
  async function handleShiftClockAction(shift: Shift, action: 'start' | 'pause' | 'resume') {
    const canControl =
      action === 'start'
        ? shift.status === 'assigned' || shift.status === 'on_the_way'
        : shift.status === 'in_progress';
    if (
      isManager ||
      shift.assignedWorkerId !== session?.user.id ||
      !canControl ||
      busy
    ) {
      return;
    }

    setBusy(true);
    const { error } = await supabase.rpc('control_own_shift', {
      p_shift_id: shift.id,
      p_action: action,
    });
    setBusy(false);

    if (error) {
      addLog(`Työajan päivittäminen epäonnistui: ${error.message}`);
      return;
    }
    await loadData(true);
  }

  // Record the cleaner's travel status through the role-checked status RPC.
  async function handleMarkOnTheWay(shift: Shift) {
    if (
      isManager ||
      shift.assignedWorkerId !== session?.user.id ||
      shift.status !== 'assigned' ||
      busy
    ) {
      return;
    }

    setBusy(true);
    const { error } = await supabase.rpc('update_own_shift_status', {
      p_shift_id: shift.id,
      p_status: 'on_the_way',
    });
    setBusy(false);

    if (error) {
      addLog(`Matkalla-tilan ilmoittaminen epäonnistui: ${error.message}`);
      return;
    }
    await loadData(true);
  }

  // Save the problem report and its event through a role-checked database RPC.
  async function handleReportIssue(shiftId: string, report: string): Promise<boolean> {
    if (!report.trim() || busy) return false;

    setBusy(true);
    const { error } = await supabase.rpc('report_own_shift_issue', {
      p_shift_id: shiftId,
      p_issue_report: report.trim(),
    });
    setBusy(false);

    if (error) {
      addLog(`Ongelman ilmoittaminen epäonnistui: ${error.message}`);
      return false;
    }

    await loadData(true);
    return true;
  }

  // Reset the controlled form values before starting a new create/edit flow.
  function resetShiftForm() {
    setEditingShiftId(null);
    setNewTitle('');
    setNewAddress('');
    setNewDate(formatLocalDate(new Date()));
    setNewStartTime('08:00');
    setNewEndTime('12:00');
    setNewOvertimeAllowed(false);
    setNewShiftComment('');
    setNewWorkerId('');
  }

  // Prepare an empty form for a manager-created shift.
  function openNewShiftForm() {
    resetShiftForm();
    setShowNewShiftForm(true);
  }

  // Populate the shared form with the selected shift's current values.
  function openEditShiftForm(shift: Shift) {
    setEditingShiftId(shift.id);
    setNewTitle(shift.title);
    setNewAddress(shift.address);
    setNewDate(shift.date);
    setNewStartTime(shift.startTime);
    setNewEndTime(shift.endTime);
    setNewOvertimeAllowed(shift.overtimeAllowed);
    setNewShiftComment(shift.comment ?? '');
    setNewWorkerId(shift.assignedWorkerId ?? '');
    setShowNewShiftForm(true);
  }

  // Validate and save a shift, preserving its status when the assignee stays unchanged.
  async function handleSaveShift(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isManager || !newTitle.trim() || !newAddress.trim()) return;

    const editingShift = shifts.find((shift) => shift.id === editingShiftId);
    if (editingShiftId && !editingShift) {
      addLog('Muokattavaa vuoroa ei löytynyt. Päivitä näkymä ja yritä uudelleen.');
      return;
    }
    if (hasInvalidTimeRange) {
      addLog('Vuoron loppuajan tulee olla alkuaikaa myöhemmin samana päivänä.');
      return;
    }
    const assigned = newWorkerId ? newWorkerId : null;
    const sameAssignment = assigned === (editingShift?.assignedWorkerId ?? null);
    const status: ShiftStatus = assigned
      ? sameAssignment && editingShift
        ? editingShift.status
        : 'assigned'
      : editingShift?.status === 'sick_leave'
        ? 'sick_leave'
        : 'open';

    const shiftData = {
      title: newTitle.trim(),
      address: newAddress.trim(),
      shift_date: newDate,
      startTime: newStartTime,
      endTime: newEndTime,
      overtime_allowed: newOvertimeAllowed,
      shift_comment: newShiftComment.trim() || null,
      assigned_to: assigned,
      status,
    };

    setBusy(true);
    const payload = {
      title: shiftData.title,
      address: shiftData.address,
      shift_date: shiftData.shift_date,
      start_time: shiftData.startTime,
      end_time: shiftData.endTime,
      overtime_allowed: shiftData.overtime_allowed,
      shift_comment: shiftData.shift_comment,
      assigned_to: shiftData.assigned_to,
      absent_worker_name: assigned ? null : editingShift?.absentWorkerName ?? null,
      status: shiftData.status,
    };
    const { error } = editingShift
      ? await supabase.from('shifts').update(payload).eq('id', editingShift.id)
      : await supabase.from('shifts').insert(payload);
    setBusy(false);

    if (error) {
      addLog(`Vuoron tallennus epäonnistui: ${error.message}`);
      return;
    }

    if (assigned) {
      const wName = workers.find((w) => w.id === assigned)?.name ?? 'Työntekijä';
      addLog(
        `${editingShift ? 'Vuoro päivitetty' : 'Uusi vuoro luotu'} ja määrätty: "${shiftData.title}" (${shiftData.shift_date}) -> ${wName}.`
      );
    } else {
      addLog(`${editingShift ? 'Vuoro päivitetty' : 'Uusi avoin vuoro luotu'}: "${shiftData.title}" (${shiftData.shift_date}).`);
    }

    setCalendarWeekStart(getWeekStart(newDate));
    resetShiftForm();
    setShowNewShiftForm(false);
    await loadData(true);
  }

  // Confirm destructive changes before deleting a shift from the shared schedule.
  async function handleDeleteShift(shift: Shift) {
    if (!isManager || busy || !window.confirm(`Poistetaanko vuoro "${shift.title}"?`)) return;

    setBusy(true);
    const { error } = await supabase.from('shifts').delete().eq('id', shift.id);
    setBusy(false);

    if (error) {
      addLog(`Vuoron poistaminen epäonnistui: ${error.message}`);
      return;
    }

    if (editingShiftId === shift.id) {
      setShowNewShiftForm(false);
      resetShiftForm();
    }
    addLog(`Vuoro "${shift.title}" poistettu.`);
    await loadData(true);
  }

  // Surface Supabase sign-out failures in the in-app activity area.
  async function handleSignOut() {
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);

    if (error) {
      addLog(`Uloskirjautuminen epäonnistui: ${error.message}`);
    }
  }

  // Derive the visible week and summary counts from the selected calendar week.
  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(calendarWeekStart, index)),
    [calendarWeekStart]
  );
  const weekEnd = weekDates[weekDates.length - 1];

  const shiftsWithReportedProblems = useMemo(
    () =>
      new Set([
        ...shifts.filter((shift) => shift.issueReport).map((shift) => shift.id),
        ...shiftClockEvents
          .filter((event) => event.action === 'issue_report')
          .map((event) => event.shiftId),
      ]),
    [shifts, shiftClockEvents]
  );

  const kpi = useMemo(() => {
    const weekShifts = shifts.filter((shift) => weekDates.includes(shift.date));
    const total = weekShifts.length;
    const exceptions = weekShifts.filter(
      (shift) =>
        shift.status === 'sick_leave' ||
        shift.status === 'open' ||
        shiftsWithReportedProblems.has(shift.id)
    ).length;
    const active = weekShifts.filter(
      (s) =>
        s.status === 'assigned' ||
        s.status === 'on_the_way' ||
        s.status === 'in_progress'
    ).length;
    const done = weekShifts.filter((s) => s.status === 'done').length;
    return { total, exceptions, active, done };
  }, [shifts, weekDates, shiftsWithReportedProblems]);

  // Apply role, week, and status filters before rendering shift cards.
  const visibleShifts = useMemo(() => {
    return shifts.filter((s) => {
      if (!weekDates.includes(s.date)) return false;
      if (!isManager && s.assignedWorkerId !== session?.user.id) return false;
      if (
        filterTab === 'exceptions' &&
        s.status !== 'sick_leave' &&
        s.status !== 'open' &&
        !shiftsWithReportedProblems.has(s.id)
      ) {
        return false;
      }
      if (
        filterTab === 'active' &&
        s.status !== 'assigned' &&
        s.status !== 'on_the_way' &&
        s.status !== 'in_progress'
      ) {
        return false;
      }
      if (filterTab === 'done' && s.status !== 'done') {
        return false;
      }
      return true;
    });
  }, [shifts, filterTab, weekDates, isManager, session?.user.id, shiftsWithReportedProblems]);

  // Keep the replacement panel and ranking in sync with the current shift data.
  const activeReplacementShift = useMemo(
    () => shifts.find((s) => s.id === replacementShiftId) ?? null,
    [shifts, replacementShiftId]
  );

  const replacementCandidates = useMemo(
    () => (activeReplacementShift ? evaluateReplacementCandidates(activeReplacementShift) : []),
    [activeReplacementShift, evaluateReplacementCandidates]
  );

  // Use shifts as the authoritative source for the latest issue report shown to managers.
  const currentIssueReports = useMemo(
    () =>
      shifts
        .filter((shift) => shift.issueReport)
        .sort((a, b) => (b.issueReportedAt ?? '').localeCompare(a.issueReportedAt ?? '')),
    [shifts]
  );

  // An approved overtime assignment is allowed; invalid times and overlaps always block saving.
  const hasBlockingConflict =
    hasInvalidTimeRange ||
    (Boolean(newWorkerId) &&
      (newShiftConflict.hasOverlap ||
        (newShiftConflict.exceedsEightHours && !newOvertimeAllowed)));
  const hasAssignmentWarnings = Boolean(newWorkerId) && newShiftConflict.warnings.length > 0;

  // Wait for auth restoration and the first profile load before choosing the app view.
  if (authLoading || (session && dataLoading && !profile)) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center text-slate-600">
        Ladataan kirjautumista ja jaettuja vuoroja...
      </div>
    );
  }

  // Unauthenticated users see the Supabase login form.
  if (!session) {
    return (
      <div className="min-h-screen bg-slate-100 py-12 px-4">
        {dataError && (
          <p role="alert" className="max-w-sm mx-auto mb-3 text-sm text-rose-700">
            {dataError}
          </p>
        )}
        <LoginForm />
      </div>
    );
  }

  // Explain how to complete the application profile when Auth succeeds without one.
  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center px-4">
        <div className="max-w-lg rounded-xl border border-rose-200 bg-white p-6 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">
            Kirjautuminen onnistui, mutta profiilia ei voitu ladata.
          </h2>
          <p role="alert" className="text-sm text-rose-700">
            {dataError || 'Lisää käyttäjälle oma rivi profiles-tauluun.'}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {signingOut ? 'Kirjaudutaan ulos...' : 'Kirjaudu ulos'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Header: current identity, role, create-shift shortcut, and sign-out. */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shadow-sm">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Siivousvuorojen toiminnanohjaus – Työnjohdon tilannekuva
              </h1>
              <p className="text-xs text-slate-500">
                Helsinki • Poikkeamien hallinta, sijaishaku ja vuorojen päällekkäisyystarkistus
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="text-right">
              <div className="text-sm font-semibold text-slate-800">{profile.full_name}</div>
              <div className="text-xs text-slate-500">
                {isManager ? 'Työnjohtaja' : 'Siivooja'}
              </div>
            </div>
            {isManager && (
              <button
                type="button"
                onClick={openNewShiftForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-blue-700 hover:bg-blue-800 text-white cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Uusi vuoro
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-900 text-white disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              {signingOut ? 'Kirjaudutaan ulos...' : 'Kirjaudu ulos'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {dataError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            Jaetun datan lataaminen epäonnistui: {dataError}
          </div>
        )}
        {/* Weekly totals summarize exceptions, active work, and completed shifts. */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-medium text-slate-500">Viikon vuorot yhteensä</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{kpi.total}</div>
          </div>
          <div className="bg-white rounded-xl border border-rose-200 p-4">
            <div className="text-xs font-medium text-rose-700 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Poikkeamat / Avoimet
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{kpi.exceptions}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-medium text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              Aktiiviset vuorot
            </div>
            <div className="text-2xl font-bold text-blue-700 mt-1">{kpi.active}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-medium text-slate-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Valmiit vuorot
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{kpi.done}</div>
          </div>
        </section>

        {isManager && (
          <ManagerDashboard
            shiftForm={{
              visible: showNewShiftForm,
              editingShiftId,
              title: newTitle,
              setTitle: setNewTitle,
              address: newAddress,
              setAddress: setNewAddress,
              date: newDate,
              setDate: setNewDate,
              startTime: newStartTime,
              setStartTime: setNewStartTime,
              endTime: newEndTime,
              setEndTime: setNewEndTime,
              overtimeAllowed: newOvertimeAllowed,
              setOvertimeAllowed: setNewOvertimeAllowed,
              comment: newShiftComment,
              setComment: setNewShiftComment,
              workerId: newWorkerId,
              setWorkerId: setNewWorkerId,
              projectNames: existingProjectNames,
              addresses: existingAddresses,
              workers,
              shifts,
              getWorkerHours,
              calculatedHours: calculatedShiftHours,
              hasInvalidTimeRange,
              conflict: newShiftConflict,
              hasBlockingConflict,
              hasWarnings: hasAssignmentWarnings,
              busy,
              onClose: () => {
                setShowNewShiftForm(false);
                resetShiftForm();
              },
              onSave: handleSaveShift,
            }}
            formRef={shiftFormRef}
            titleInputRef={shiftTitleInputRef}
            replacement={{
              shift: activeReplacementShift,
              candidates: replacementCandidates,
              onHide: () => setReplacementShiftId(null),
              onAssign: (shiftId, workerId) => {
                void handleAssignReplacement(shiftId, workerId);
              },
            }}
            formatHours={formatHours}
          />
        )}

        <section className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Viikkokalenteri</h2>
              <p className="text-xs text-slate-500">
                {formatDateLabel(calendarWeekStart, { day: 'numeric', month: 'long' })}–{formatDateLabel(weekEnd ?? calendarWeekStart, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCalendarWeekStart((date) => addDays(date, -7))}
              aria-label="Edellinen viikko"
              className="rounded-lg border border-slate-300 p-2 text-slate-700 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              aria-label="Valitse viikko päivämäärän perusteella"
              type="date"
              value={calendarWeekStart}
              onChange={(event) => {
                if (event.target.value) setCalendarWeekStart(getWeekStart(event.target.value));
              }}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => setCalendarWeekStart(getWeekStart(formatLocalDate(new Date())))}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              Tänään
            </button>
            <button
              type="button"
              onClick={() => setCalendarWeekStart((date) => addDays(date, 7))}
              aria-label="Seuraava viikko"
              className="rounded-lg border border-slate-300 p-2 text-slate-700 hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Main dashboard: filtered shift calendar beside workload and activity panels. */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 space-y-4">
            {/* Restrict the calendar to all, exception, active, or completed shifts. */}
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: isManager ? 'Kaikki vuorot' : 'Omat vuorot' },
                    { id: 'exceptions', label: `Poikkeamat / Avoimet (${kpi.exceptions})` },
                    { id: 'active', label: 'Aktiiviset' },
                    { id: 'done', label: 'Valmiit' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      filterTab === tab.id
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

            </div>

            {/* Group visible shifts by day and render their role-specific controls. */}
            <div className="space-y-3">
              {weekDates.map((date) => {
                const dayShifts = visibleShifts.filter((shift) => shift.date === date);

                return (
                  <section key={date} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-800">
                        {formatDateLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}
                      </h3>
                      <span className="text-xs text-slate-500">{dayShifts.length} vuoroa</span>
                    </div>

                    {dayShifts.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-500">
                        Ei vuoroja tälle päivälle.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {dayShifts.map((shift) => {
                          const assignedWorker = workers.find((w) => w.id === shift.assignedWorkerId);
                          const issueReporter = workers.find((w) => w.id === shift.issueReportedBy);
                          const isException = shift.status === 'sick_leave' || shift.status === 'open';
                          const isOwnShift = shift.assignedWorkerId === session.user.id;
                          const hasTimeConflict =
                            Boolean(shift.assignedWorkerId) &&
                            shift.status !== 'sick_leave' &&
                            shifts.some(
                              (otherShift) =>
                                otherShift.id !== shift.id &&
                                otherShift.assignedWorkerId === shift.assignedWorkerId &&
                                otherShift.date === shift.date &&
                                otherShift.status !== 'sick_leave' &&
                                otherShift.status !== 'open' &&
                                overlaps(
                                  shift.startTime,
                                  shift.endTime,
                                  otherShift.startTime,
                                  otherShift.endTime
                                )
                            );

                          return (
                            <div
                              key={shift.id}
                              className={`rounded-xl border bg-white p-4 space-y-3 ${
                                shift.status === 'sick_leave'
                                  ? 'border-rose-300 ring-1 ring-rose-200'
                                  : shift.status === 'open'
                                    ? 'border-amber-300'
                                    : 'border-slate-200'
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="font-semibold text-slate-900">{shift.title}</h4>
                                    {shift.status === 'sick_leave' && (
                                      <span className="rounded-full border border-rose-200 bg-rose-100 px-2.5 py-0.5 text-xs font-medium text-rose-800">
                                        Sairauspoissaolo
                                      </span>
                                    )}
                                    {shift.status === 'open' && (
                                      <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                        Avoin vuoro
                                      </span>
                                    )}
                                    {shift.status === 'assigned' && (
                                      <span className="rounded-full border border-blue-200 bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800">
                                        Määrätty
                                      </span>
                                    )}
                                    {shift.status === 'on_the_way' && (
                                      <span className="rounded-full border border-violet-200 bg-violet-100 px-2.5 py-0.5 text-xs font-medium text-violet-800">
                                        Matkalla
                                      </span>
                                    )}
                                    {shift.status === 'in_progress' && !shift.pausedAt && (
                                      <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                                        Työ käynnissä
                                      </span>
                                    )}
                                    {shift.status === 'in_progress' && shift.pausedAt && (
                                      <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                        Tauolla
                                      </span>
                                    )}
                                    {(shift.status === 'assigned' || shift.status === 'on_the_way') &&
                                      shift.startedAt &&
                                      !shift.pausedAt && (
                                      <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                                        Työ käynnissä
                                      </span>
                                    )}
                                    {(shift.status === 'assigned' || shift.status === 'on_the_way') &&
                                      shift.pausedAt && (
                                      <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                        Tauolla
                                      </span>
                                    )}
                                    {shift.status === 'done' && (
                                      <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                                        Valmis
                                      </span>
                                    )}
                                    {shift.overtimeAllowed && (
                                      <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                                        Ylityö hyväksytty
                                      </span>
                                    )}
                                    {hasTimeConflict && (
                                      <span className="rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                                        Päällekkäinen vuoro – korjattava
                                      </span>
                                    )}
                                    {shift.issueReport && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-800">
                                        <MessageSquareWarning className="h-3.5 w-3.5" />
                                        Ongelmailmoitus
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                                      {shift.address}
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                                      {shift.startTime}–{shift.endTime} ({formatHours(shift.hours)} h)
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <span className="text-xs text-slate-500">
                                      Tekijä:{' '}
                                      <strong className="text-slate-800">
                                        {shift.status === 'sick_leave' && shift.absentWorkerName
                                          ? `Poissa: ${shift.absentWorkerName}`
                                          : assignedWorker
                                          ? assignedWorker.name
                                          : shift.absentWorkerName
                                            ? `Poissa: ${shift.absentWorkerName}`
                                            : 'Ei määrätty'}
                                      </strong>
                                    </span>
                                  </div>
                                  {shift.comment && (
                                    <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
                                      <div className="text-xs font-semibold">Kommentti</div>
                                      <p className="mt-1 whitespace-pre-wrap">{shift.comment}</p>
                                    </div>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {isManager && isException && (
                                    <button
                                      type="button"
                                      onClick={() => setReplacementShiftId(shift.id)}
                                      disabled={busy}
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                    >
                                      <UserCheck className="h-3.5 w-3.5" />
                                      Etsi sijainen
                                    </button>
                                  )}

                                  {!isManager && isOwnShift && (
                                    <CleanerShiftActions
                                      shift={shift}
                                      busy={busy}
                                      onMarkOnTheWay={(target) => {
                                        void handleMarkOnTheWay(target);
                                      }}
                                      onClockAction={(target, action) => {
                                        void handleShiftClockAction(target, action);
                                      }}
                                      onOpenIssueForm={() => {
                                        setIssueFormShiftId(shift.id);
                                        setIssueDraft(shift.issueReport ?? '');
                                      }}
                                    />
                                  )}

                                  {isManager && (
                                    <>
                                      <select
                                        aria-label={`Muuta vuoron tilaa: ${shift.title}`}
                                        value={shift.status}
                                        onChange={(event) => {
                                          const status = event.target.value;
                                          if (
                                            status === 'open' ||
                                            status === 'assigned' ||
                                            status === 'on_the_way' ||
                                            status === 'in_progress' ||
                                            status === 'sick_leave' ||
                                            status === 'done'
                                          ) {
                                            void handleManagerStatusChange(shift, status);
                                          }
                                        }}
                                        disabled={busy}
                                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
                                      >
                                        {(
                                          [
                                            'open',
                                            'assigned',
                                            'on_the_way',
                                            'in_progress',
                                            'sick_leave',
                                            'done',
                                          ] as const
                                        ).map((status) => (
                                          <option
                                            key={status}
                                            value={status}
                                            disabled={
                                              !shift.assignedWorkerId &&
                                              (status === 'assigned' ||
                                                status === 'on_the_way' ||
                                                status === 'in_progress' ||
                                                status === 'sick_leave')
                                            }
                                          >
                                            {SHIFT_STATUS_LABELS[status]}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => openEditShiftForm(shift)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                        Muokkaa
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteShift(shift)}
                                        disabled={busy}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Poista
                                      </button>
                                    </>
                                  )}

                                  {(shift.status === 'assigned' ||
                                    shift.status === 'on_the_way' ||
                                    shift.status === 'in_progress') &&
                                    (isManager || isOwnShift) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleReportSickLeave(shift.id)}
                                        disabled={busy}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                      >
                                        <UserMinus className="h-3.5 w-3.5" />
                                        {isManager ? 'Merkitse poissaolo' : 'Ilmoita sairauspoissaolo'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleMarkDone(shift.id)}
                                        disabled={busy}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        Merkitse valmiiksi
                                      </button>
                                    </>
                                  )}

                                </div>
                              </div>

                              {shift.issueReport && (
                                <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-950">
                                  <div className="text-xs font-semibold">
                                    Ongelmailmoitus{issueReporter ? ` – ${issueReporter.name}` : ''}
                                  </div>
                                  <p className="mt-1 whitespace-pre-wrap">{shift.issueReport}</p>
                                </div>
                              )}

                              {!isManager && isOwnShift && (
                                <CleanerIssueReportForm
                                  shiftId={shift.id}
                                  open={issueFormShiftId === shift.id}
                                  busy={busy}
                                  draft={issueDraft}
                                  setDraft={setIssueDraft}
                                  onCancel={() => {
                                    setIssueFormShiftId(null);
                                    setIssueDraft('');
                                  }}
                                  onSubmit={handleReportIssue}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </section>

          {/* Side panel: cleaner workload and the shared realtime activity log. */}
          <aside className="space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-blue-700" />
                Päivän enimmäiskuormitus tällä viikolla (max 8 h)
              </h2>

              <ul className="space-y-3 text-xs">
                {workers.map((w) => {
                  const hours = Math.max(
                    0,
                    ...weekDates.map((date) => getWorkerHours(w.id, shifts, date))
                  );
                  const pct = Math.min(100, Math.round((hours / 8) * 100));
                  const isSickThisWeek = shifts.some(
                    (s) =>
                      s.absentWorkerName === w.name &&
                      s.status === 'sick_leave' &&
                      weekDates.includes(s.date)
                  );

                  return (
                    <li
                      key={w.id}
                      className="pb-2.5 border-b border-slate-100 last:border-b-0 last:pb-0 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-800">{w.name}</span>
                          {isSickThisWeek && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-medium">
                              Sairauspoissaolo
                            </span>
                          )}
                        </div>
                        <span className="font-semibold text-slate-700">{formatHours(hours)} / 8 h</span>
                      </div>

                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            hours >= 8 ? 'bg-amber-500' : 'bg-blue-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {w.qualifications.map((q) => (
                          <span
                            key={q}
                            className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]"
                          >
                            {q}
                          </span>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Reaaliaikainen tapahtumaloki</h2>
              <ul className="space-y-2.5 text-xs max-h-96 overflow-y-auto pr-1">
                {currentIssueReports.map((shift) => {
                  const reporterName =
                    workers.find((worker) => worker.id === shift.issueReportedBy)?.name ??
                    (shift.issueReportedBy === session.user.id
                      ? profile.full_name
                      : undefined) ??
                    'Siivooja';

                  return (
                    <li
                      key={`issue-report-${shift.id}`}
                      className="space-y-0.5 rounded-lg border border-orange-100 bg-orange-50 p-2.5"
                    >
                      {shift.issueReportedAt && (
                        <div className="text-[11px] font-mono text-slate-400">
                          {new Date(shift.issueReportedAt).toLocaleString('fi-FI', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </div>
                      )}
                      <div className="text-slate-700 leading-relaxed">
                        <strong>Ongelma ilmoitettu</strong> – {reporterName}: {shift.title}
                      </div>
                      <p className="whitespace-pre-wrap text-slate-700">{shift.issueReport}</p>
                    </li>
                  );
                })}
                {shiftClockEvents.map((entry) => {
                  const actorName =
                    workers.find((worker) => worker.id === entry.actorId)?.name ??
                    (entry.actorId === session.user.id ? profile?.full_name : undefined) ??
                    'Siivooja';
                  const shift = shifts.find((item) => item.id === entry.shiftId);
                  const shiftTitle = shift?.title ?? 'Vuoro';
                  const duplicatesCurrentIssueReport =
                    Boolean(
                      shift?.issueReport &&
                        entry.action === 'issue_report' &&
                        entry.actorId === shift.issueReportedBy &&
                        (!entry.details || entry.details === shift.issueReport)
                    );
                  const isIssueReport =
                    entry.action === 'issue_report' || Boolean(entry.details);
                  const issueDetails =
                    entry.details ??
                    (entry.action === 'issue_report' ? shift?.issueReport : undefined);

                  if (duplicatesCurrentIssueReport) return null;

                  return (
                    <li
                      key={`clock-${entry.id}`}
                      className={`p-2.5 rounded-lg border space-y-0.5 ${
                        isIssueReport
                          ? 'bg-orange-50 border-orange-100'
                          : 'bg-indigo-50 border-indigo-100'
                      }`}
                    >
                      <div className="text-[11px] font-mono text-slate-400">
                        {new Date(entry.createdAt).toLocaleString('fi-FI', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </div>
                      <div className="text-slate-700 leading-relaxed">
                        {isIssueReport ? (
                          <>
                            <strong>Ongelma ilmoitettu</strong> – {actorName}: {shiftTitle}
                          </>
                        ) : (
                          <>
                            {actorName} {SHIFT_CLOCK_ACTION_LABELS[entry.action]}: {shiftTitle}
                          </>
                        )}
                      </div>
                      {issueDetails && (
                        <p className="whitespace-pre-wrap text-slate-700">{issueDetails}</p>
                      )}
                    </li>
                  );
                })}
                {logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-0.5"
                  >
                    <div className="text-[11px] font-mono text-slate-400">{entry.time}</div>
                    <div className="text-slate-700 leading-relaxed">{entry.message}</div>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}