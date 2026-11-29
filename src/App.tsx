import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { supabase } from './supabaseClient';
import LoginForm from './LoginForm';
import type {
  CleanerProfile,
  CleanerWorkloadItem,
  FilterTab,
  LogEntry,
  Profile,
  Shift,
  ShiftStatus,
} from './types/shifts';

interface StatusMeta {
  label: string;
  badgeClass: string;
  isException: boolean;
}

const STATUS_META: Record<ShiftStatus, StatusMeta> = {
  sick_leave: {
    label: 'Poikkeus / Sairastunut',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    isException: true,
  },
  open: {
    label: 'Avoin (ei tekijää)',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    isException: true,
  },
  assigned: {
    label: 'Määrätty',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    isException: false,
  },
  done: {
    label: 'Valmis',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    isException: false,
  },
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string>('');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [cleaners, setCleaners] = useState<CleanerProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [toast, setToast] = useState<string>('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeShiftForReplacement, setActiveShiftForReplacement] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [title, setTitle] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [selectedCleaner, setSelectedCleaner] = useState<string>('');

  const pushLog = useCallback((message: string) => {
    const time = new Date().toLocaleTimeString('fi-FI', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      time,
      message,
    };
    setLogs((prev) => [entry, ...prev].slice(0, 12));
  }, []);

  const notify = useCallback(
    (message: string) => {
      setToast(message);
      pushLog(message);
      setTimeout(() => {
        setToast((curr) => (curr === message ? '' : curr));
      }, 3500);
    },
    [pushLog]
  );

  const loadAllData = useCallback(
    async (currentSession: Session | null, silent = false) => {
      if (!currentSession?.user) {
        setProfile(null);
        setProfileError('');
        setShifts([]);
        setCleaners([]);
        setLoading(false);
        return;
      }

      if (!silent) {
        setLoading(true);
      }

      const { data: prof, error: profError } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', currentSession.user.id)
        .single<Profile>();

      if (profError) {
        setProfileError(profError.message);
        notify(`Profiilin haku epäonnistui: ${profError.message}`);
        setLoading(false);
        return;
      }

      setProfileError('');
      setProfile(prof);

      const { data: shiftRows, error: shiftError } = await supabase
        .from('shifts')
        .select('id, title, address, assigned_to, status, created_at')
        .order('created_at', { ascending: false })
        .returns<Shift[]>();

      if (shiftError) {
        notify(`Vuorojen haku epäonnistui: ${shiftError.message}`);
      } else {
        setShifts(shiftRows ?? []);
      }

      if (prof.role === 'manager') {
        const { data: cleanerRows, error: cleanerError } = await supabase
          .from('profiles')
          .select('id, full_name')
          .eq('role', 'cleaner')
          .order('full_name', { ascending: true })
          .returns<CleanerProfile[]>();

        if (cleanerError) {
          notify(`Siivoojien haku epäonnistui: ${cleanerError.message}`);
        } else {
          setCleaners(cleanerRows ?? []);
        }
      } else {
        setCleaners([]);
      }

      setLoading(false);
    },
    [notify]
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        notify(`Istunnon haku epäonnistui: ${error.message}`);
        setLoading(false);
        return;
      }
      setSession(data.session);
      void loadAllData(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      void loadAllData(nextSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadAllData, notify]);

  useEffect(() => {
    if (!session?.user) return;

    const channel = supabase
      .channel('shifts-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shifts' },
        () => {
          void loadAllData(session, true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session, loadAllData]);

  const isManager = profile?.role === 'manager';

  const cleanerNameById = useMemo<Record<string, string>>(
    () => Object.fromEntries(cleaners.map((c) => [c.id, c.full_name])),
    [cleaners]
  );

  const cleanerWorkload = useMemo<CleanerWorkloadItem[]>(() => {
    const counts: Record<string, number> = {};
    for (const c of cleaners) {
      counts[c.id] = 0;
    }
    for (const s of shifts) {
      if (s.assigned_to && s.status === 'assigned' && counts[s.assigned_to] !== undefined) {
        counts[s.assigned_to] += 1;
      }
    }
    return cleaners.map((c) => ({
      ...c,
      activeShiftsCount: counts[c.id] ?? 0,
    }));
  }, [cleaners, shifts]);

  const kpi = useMemo(() => {
    const total = shifts.length;
    const exceptions = shifts.filter((s) => STATUS_META[s.status].isException).length;
    const active = shifts.filter((s) => s.status === 'assigned').length;
    const done = shifts.filter((s) => s.status === 'done').length;
    return { total, exceptions, active, done };
  }, [shifts]);

  const filteredShifts = useMemo<Shift[]>(() => {
    return shifts.filter((s) => {
      const meta = STATUS_META[s.status];
      if (filterTab === 'exceptions' && !meta.isException) return false;
      if (filterTab === 'active' && s.status !== 'assigned') return false;
      if (filterTab === 'done' && s.status !== 'done') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const assigneeName = (s.assigned_to ? cleanerNameById[s.assigned_to] : '')?.toLowerCase() || '';
        const match =
          s.title.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q) ||
          assigneeName.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [shifts, filterTab, searchQuery, cleanerNameById]);

  async function handleCreateShift(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim() || !address.trim()) return;

    setBusy(true);
    const assignedId = selectedCleaner || null;
    const status: ShiftStatus = assignedId ? 'assigned' : 'open';

    const { error } = await supabase.from('shifts').insert({
      title: title.trim(),
      address: address.trim(),
      assigned_to: assignedId,
      status,
    });

    setBusy(false);

    if (error) {
      notify(`Vuoron luonti epäonnistui: ${error.message}`);
      return;
    }

    setTitle('');
    setAddress('');
    setSelectedCleaner('');
    notify(`Luotu uusi vuoro: "${title.trim()}"`);
    await loadAllData(session, true);
  }

  async function handleAssignCleaner(shiftId: string, cleanerId: string, shiftTitle = '') {
    setBusy(true);
    const nextCleaner = cleanerId || null;
    const nextStatus: ShiftStatus = nextCleaner ? 'assigned' : 'open';

    const { error } = await supabase
      .from('shifts')
      .update({ assigned_to: nextCleaner, status: nextStatus })
      .eq('id', shiftId);

    setBusy(false);

    if (error) {
      notify(`Päivitys epäonnistui: ${error.message}`);
      return;
    }

    const who = nextCleaner ? cleanerNameById[nextCleaner] || 'valittu tekijä' : 'ei tekijää';
    notify(`Vuoro "${shiftTitle}" -> ${who}`);
    setActiveShiftForReplacement(null);
    await loadAllData(session, true);
  }

  async function handleStatusChange(shift: Shift, nextStatus: ShiftStatus) {
    setBusy(true);
    const { error } = await supabase
      .from('shifts')
      .update({ status: nextStatus })
      .eq('id', shift.id);

    setBusy(false);

    if (error) {
      notify(`Tilan päivitys epäonnistui: ${error.message}`);
      return;
    }

    notify(`Vuoron "${shift.title}" tila: ${nextStatus}`);
    if (nextStatus === 'sick_leave' && isManager) {
      setActiveShiftForReplacement(shift.id);
    }
    await loadAllData(session, true);
  }

  async function handleSignOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      notify(`Uloskirjautuminen epäonnistui: ${error.message}`);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600">
        Ladataan toiminnanohjausnäkymää...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 py-12 px-4">
        <LoginForm />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="max-w-lg rounded-xl border border-rose-200 bg-white p-6 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">
            Kirjautuminen onnistui, mutta profiilia ei voitu ladata.
          </h2>
          <p role="alert" className="text-sm text-rose-700">
            {profileError || 'Profiilia ei löytynyt.'}
          </p>
          <p className="text-sm text-slate-600">
            Tarkista, että kirjautuneella käyttäjäroolilla on SELECT-oikeus ja sopiva RLS-käytäntö
            profiles-tauluun. Jos kysely ei löydä riviä, varmista että sen id vastaa käyttäjän id:tä.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Kirjaudu ulos
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">
                Siivousvuorojen toiminnanohjaus
              </h1>
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>{profile.full_name}</span>
                <span>•</span>
                <span className="font-medium text-slate-700">
                  {isManager ? 'Työnjohtaja (Manager)' : 'Siivooja (Cleaner)'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAllData(session)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              Päivitä data
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Kirjaudu ulos
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {toast && (
          <div className="rounded-xl bg-indigo-950 text-white px-4 py-2.5 text-sm flex items-center justify-between shadow-sm">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast('')}
              className="text-indigo-200 hover:text-white text-xs cursor-pointer"
            >
              Sulje
            </button>
          </div>
        )}

        <section className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500">Vuoroja yhteensä</div>
            <div className="text-2xl font-bold mt-1">{kpi.total}</div>
          </div>
          <div className="bg-white rounded-xl border border-rose-200 p-4">
            <div className="text-xs text-rose-700 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Poikkeamat / Avoimet
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{kpi.exceptions}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-600" />
              Aktiiviset vuorot
            </div>
            <div className="text-2xl font-bold text-sky-700 mt-1">{kpi.active}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Valmiit vuorot
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{kpi.done}</div>
          </div>
        </section>

        {isManager && (
          <section className="bg-white rounded-xl border border-slate-200 p-4">
            <h2 className="text-sm font-semibold text-slate-800 mb-3 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-indigo-600" />
              Lisää uusi siivousvuoro
            </h2>
            <form onSubmit={(e) => void handleCreateShift(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Vuoron nimi, esim. Porrassiivous"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Osoite, esim. Hämeenkatu 10"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <select
                value={selectedCleaner}
                onChange={(e) => setSelectedCleaner(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Ei tekijää (Avoin / Open)</option>
                {cleaners.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 cursor-pointer disabled:opacity-50"
              >
                Tallenna vuoro
              </button>
            </form>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Kaikki' },
                    { id: 'exceptions', label: 'Poikkeamat' },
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
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Hae kohteella tai osoitteella..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs w-full sm:w-56"
              />
            </div>

            <div className="space-y-3">
              {filteredShifts.map((shift) => {
                const meta = STATUS_META[shift.status];
                const needsReplacement =
                  isManager && (shift.status === 'sick_leave' || shift.status === 'open');
                const isPickingReplacement = activeShiftForReplacement === shift.id;

                return (
                  <div
                    key={shift.id}
                    className={`bg-white rounded-xl border p-4 space-y-3 ${
                      shift.status === 'sick_leave'
                        ? 'border-rose-300 ring-1 ring-rose-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-slate-900">{shift.title}</h3>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full border font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-sm text-slate-600 flex items-center gap-1 mt-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {shift.address}
                        </p>
                        {isManager && (
                          <p className="text-xs text-slate-500 mt-1">
                            Tekijä:{' '}
                            <strong className="text-slate-700">
                              {shift.assigned_to
                                ? cleanerNameById[shift.assigned_to] || shift.assigned_to
                                : 'Ei määrätty'}
                            </strong>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isManager ? (
                          <>
                            {needsReplacement && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveShiftForReplacement(
                                    isPickingReplacement ? null : shift.id
                                  )
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                {isPickingReplacement ? 'Piilota sijaiset' : 'Etsi sijainen'}
                              </button>
                            )}
                            <select
                              value={shift.assigned_to ?? ''}
                              onChange={(e) =>
                                void handleAssignCleaner(shift.id, e.target.value, shift.title)
                              }
                              disabled={busy}
                              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                            >
                              <option value="">Ei tekijää</option>
                              {cleaners.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.full_name}
                                </option>
                              ))}
                            </select>
                            {shift.status !== 'done' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(shift, 'done')}
                                disabled={busy}
                                className="px-2.5 py-1.5 rounded-lg text-xs border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                              >
                                Merkitse valmiiksi
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {shift.status !== 'sick_leave' && shift.status !== 'done' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(shift, 'sick_leave')}
                                disabled={busy}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                              >
                                Ilmoita sairastuminen
                              </button>
                            )}
                            {shift.status !== 'done' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(shift, 'done')}
                                disabled={busy}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                              >
                                Kuittaa valmiiksi
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {isPickingReplacement && (
                      <div className="pt-3 border-t border-rose-100 bg-rose-50/60 -mx-4 -mb-4 px-4 py-3 rounded-b-xl">
                        <div className="text-xs font-semibold text-rose-900 mb-2">
                          Valitse sijainen (aktiiviset vuorot tänään):
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {cleanerWorkload.map((cw) => (
                            <button
                              key={cw.id}
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleAssignCleaner(shift.id, cw.id, shift.title)
                              }
                              className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 hover:border-rose-400 text-xs text-slate-800 flex items-center gap-2 cursor-pointer"
                            >
                              <span className="font-medium">{cw.full_name}</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {cw.activeShiftsCount} vuoroa
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredShifts.length === 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                  Valituilla suodattimilla ei löytynyt vuoroja.
                </div>
              )}
            </div>
          </section>

          <aside className="space-y-6">
            {isManager && (
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h2 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-indigo-600" />
                  Siivoojien kuormitus
                </h2>
                <ul className="space-y-2 text-sm">
                  {cleanerWorkload.map((cw) => (
                    <li
                      key={cw.id}
                      className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-b-0"
                    >
                      <span className="text-slate-700">{cw.full_name}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                        {cw.activeShiftsCount} aktiivista
                      </span>
                    </li>
                  ))}
                  {cleanerWorkload.length === 0 && (
                    <li className="text-xs text-slate-500">Ei siivoojaprofiileja.</li>
                  )}
                </ul>
              </div>
            )}

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-800">Tapahtumaloki</h2>
              {logs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Toimenpiteet kirjautuvat tähän istunnon aikana.
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {logs.map((item) => (
                    <li key={item.id} className="text-slate-700 flex gap-2">
                      <span className="text-slate-400 shrink-0">{item.time}</span>
                      <span>{item.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}