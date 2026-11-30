import type { Shift, ShiftClockEvent } from './types/shifts';

type ReportedShift = Pick<Shift, 'id' | 'issueReport'>;
type IssueEvent = Pick<ShiftClockEvent, 'shiftId' | 'action'>;
type WeeklyShift = Pick<Shift, 'id' | 'date' | 'status'>;
type ExceptionShift = Pick<Shift, 'id' | 'status'>;

export function getReportedProblemShiftIds(
  shifts: readonly ReportedShift[],
  events: readonly IssueEvent[]
): ReadonlySet<string> {
  const shiftIds = new Set(
    shifts.filter((shift) => shift.issueReport).map((shift) => shift.id)
  );
  for (const event of events) {
    if (event.action === 'issue_report') shiftIds.add(event.shiftId);
  }
  return shiftIds;
}

export function isShiftException(
  shift: ExceptionShift,
  reportedProblemShiftIds: ReadonlySet<string>
): boolean {
  return (
    shift.status === 'sick_leave' ||
    shift.status === 'open' ||
    reportedProblemShiftIds.has(shift.id)
  );
}

export function countWeeklyExceptions(
  shifts: readonly WeeklyShift[],
  weekDates: readonly string[],
  reportedProblemShiftIds: ReadonlySet<string>
): number {
  const selectedDates = new Set(weekDates);
  return shifts.filter(
    (shift) =>
      selectedDates.has(shift.date) && isShiftException(shift, reportedProblemShiftIds)
  ).length;
}
