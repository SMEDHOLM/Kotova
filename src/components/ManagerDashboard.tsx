import type { FormEventHandler, RefObject } from 'react';
import { Pencil, Plus, ShieldAlert, Sparkles, UserCheck } from 'lucide-react';
import type {
  ConflictCheckResult,
  ReplacementCandidate,
  Shift,
  Worker,
} from '../types/shifts';

type WorkerHourCalculator = (
  workerId: string,
  shiftList?: Shift[],
  shiftDate?: string,
  excludedShiftId?: string
) => number;

interface ManagerDashboardProps {
  shiftForm: {
    visible: boolean;
    editingShiftId: string | null;
    title: string;
    setTitle: (value: string) => void;
    address: string;
    setAddress: (value: string) => void;
    date: string;
    setDate: (value: string) => void;
    startTime: string;
    setStartTime: (value: string) => void;
    endTime: string;
    setEndTime: (value: string) => void;
    overtimeAllowed: boolean;
    setOvertimeAllowed: (value: boolean) => void;
    comment: string;
    setComment: (value: string) => void;
    workerId: string;
    setWorkerId: (value: string) => void;
    projectNames: string[];
    addresses: string[];
    workers: Worker[];
    shifts: Shift[];
    getWorkerHours: WorkerHourCalculator;
    calculatedHours: number;
    hasInvalidTimeRange: boolean;
    conflict: ConflictCheckResult;
    hasBlockingConflict: boolean;
    hasWarnings: boolean;
    busy: boolean;
    onClose: () => void;
    onSave: FormEventHandler<HTMLFormElement>;
  };
  formRef: RefObject<HTMLElement | null>;
  titleInputRef: RefObject<HTMLInputElement | null>;
  replacement: {
    shift: Shift | null;
    candidates: ReplacementCandidate[];
    onHide: () => void;
    onAssign: (shiftId: string, workerId: string) => void;
  };
  formatHours: (hours: number) => string;
}

export default function ManagerDashboard({
  shiftForm,
  formRef,
  titleInputRef,
  replacement,
  formatHours,
}: ManagerDashboardProps) {
  const replacementShift = replacement.shift;

  return (
    <>
      {shiftForm.visible && (
        <section
          ref={formRef}
          className="scroll-mt-24 bg-white rounded-xl border border-blue-200 p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              {shiftForm.editingShiftId ? (
                <Pencil className="w-4 h-4 text-blue-700" />
              ) : (
                <Plus className="w-4 h-4 text-blue-700" />
              )}
              {shiftForm.editingShiftId ? 'Muokkaa siivousvuoroa' : 'Uusi siivousvuoro'}
            </h2>
            <button
              type="button"
              onClick={shiftForm.onClose}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Sulje lomake
            </button>
          </div>

          <form onSubmit={shiftForm.onSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Kohteen / vuoron nimi</span>
                <input
                  ref={titleInputRef}
                  type="text"
                  required
                  list="existing-project-names"
                  value={shiftForm.title}
                  onChange={(event) => shiftForm.setTitle(event.target.value)}
                  placeholder="Valitse aiempi kohde tai kirjoita uusi"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="existing-project-names">
                  {shiftForm.projectNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Kohteen osoite</span>
                <input
                  type="text"
                  required
                  list="existing-shift-addresses"
                  value={shiftForm.address}
                  onChange={(event) => shiftForm.setAddress(event.target.value)}
                  placeholder="Valitse aiempi osoite tai kirjoita uusi"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="existing-shift-addresses">
                  {shiftForm.addresses.map((address) => (
                    <option key={address} value={address} />
                  ))}
                </datalist>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Päivämäärä</span>
                <input
                  type="date"
                  required
                  value={shiftForm.date}
                  onChange={(event) => shiftForm.setDate(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Alkuaika</span>
                <input
                  type="time"
                  required
                  value={shiftForm.startTime}
                  onChange={(event) => shiftForm.setStartTime(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Loppuaika</span>
                <input
                  type="time"
                  required
                  value={shiftForm.endTime}
                  onChange={(event) => shiftForm.setEndTime(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="block text-xs font-medium text-slate-700">
                  Työaika (lasketaan ajoista)
                </span>
                <span className="block pt-1 text-sm font-semibold text-slate-900">
                  {shiftForm.hasInvalidTimeRange
                    ? 'Tarkista alku- ja loppuaika'
                    : `${formatHours(shiftForm.calculatedHours)} h`}
                </span>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Määrättävä työntekijä</span>
                <select
                  value={shiftForm.workerId}
                  onChange={(event) => shiftForm.setWorkerId(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Jätä avoimeksi</option>
                  {shiftForm.workers.map((worker) => (
                    <option key={worker.id} value={worker.id}>
                      {worker.name} (
                      {formatHours(
                        shiftForm.getWorkerHours(
                          worker.id,
                          shiftForm.shifts,
                          shiftForm.date,
                          shiftForm.editingShiftId ?? undefined
                        )
                      )}
                      /8 h)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {shiftForm.hasInvalidTimeRange && (
              <p role="alert" className="text-sm text-rose-700">
                Loppuajan tulee olla alkuaikaa myöhemmin samana päivänä.
              </p>
            )}

            <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <input
                type="checkbox"
                checked={shiftForm.overtimeAllowed}
                onChange={(event) => shiftForm.setOvertimeAllowed(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="block font-semibold">Salli ylityö yli 8 tuntia päivässä</span>
                <span className="block text-xs">
                  Vaatii hyväksynnän tälle vuorolle. Päällekkäisiä työaikoja ei sallita.
                </span>
              </span>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Kommentti</span>
              <textarea
                value={shiftForm.comment}
                onChange={(event) => shiftForm.setComment(event.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="Vuoroa koskeva lisätieto näkyy työnjohdolle ja vuoroon määrätylle siivoojalle."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            {shiftForm.workerId && (
              <div
                className={`rounded-lg border p-3 text-xs space-y-1 ${
                  shiftForm.hasBlockingConflict
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : shiftForm.hasWarnings
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                }`}
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Työaika valittuna päivänä vuoron jälkeen:{' '}
                  {formatHours(shiftForm.conflict.dailyHoursAfter)} h
                </div>
                {shiftForm.hasWarnings ? (
                  <ul className="list-disc list-inside space-y-0.5">
                    {shiftForm.conflict.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <div>Ei päällekkäisyyksiä. Yli 8 h/päivä vaatii ylityöluvan.</div>
                )}
                {shiftForm.hasWarnings && !shiftForm.hasBlockingConflict && (
                  <div>
                    Ylityö on hyväksytty tälle vuorolle; päällekkäisiä työaikoja ei sallita.
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={shiftForm.busy || shiftForm.hasBlockingConflict}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-700 hover:bg-blue-800 text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {shiftForm.editingShiftId ? 'Tallenna muutokset' : 'Luo siivousvuoro'}
              </button>
            </div>
          </form>
        </section>
      )}

      {replacementShift && (
        <section className="bg-white rounded-xl border border-rose-300 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-rose-700">
                <Sparkles className="w-3.5 h-3.5" />
                Älykäs sijaishaku
              </div>
              <h2 className="text-base font-bold text-slate-900 mt-0.5">
                {replacementShift.title} — {replacementShift.address} (
                {replacementShift.date}, {replacementShift.startTime}–
                {replacementShift.endTime}, {formatHours(replacementShift.hours)} h)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Poissaolon syy: sairastuminen
                {replacementShift.absentWorkerName
                  ? ` (${replacementShift.absentWorkerName})`
                  : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={replacement.onHide}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Piilota sijaishaku
            </button>
          </div>

          {replacement.candidates.length === 0 ? (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
              Sopivaa sijaista ei löytynyt (päällekkäisyys tai 8 h päiväraja). Jos ylityö on
              tarpeen, muokkaa vuoroa ja hyväksy ylityö valintaruudusta.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {replacement.candidates.map((candidate, index) => (
                <div
                  key={candidate.worker.id}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                    index === 0
                      ? 'border-emerald-400 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {candidate.worker.name}
                      </span>
                      <span
                        title="Sijaisehdokkaan soveltuvuuspisteet – eivät euroja"
                        className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800"
                      >
                        {candidate.score} pistettä
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {candidate.worker.qualifications.map((qualification) => (
                        <span
                          key={qualification}
                          className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700"
                        >
                          {qualification}
                        </span>
                      ))}
                    </div>

                    <ul className="text-xs text-slate-600 space-y-1 pt-1">
                      {candidate.reasons.map((reason) => (
                        <li key={reason}>• {reason}</li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => replacement.onAssign(replacementShift.id, candidate.worker.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Määritä sijaiseksi
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
