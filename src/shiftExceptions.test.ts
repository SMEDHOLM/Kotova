import { describe, expect, it } from 'vitest';
import {
  countWeeklyExceptions,
  getReportedProblemShiftIds,
  isShiftException,
} from './shiftExceptions';

describe('shift exception handling', () => {
  it('treats a persistent issue event as an exception even without a shift summary', () => {
    const reportedShiftIds = getReportedProblemShiftIds(
      [{ id: 'shift-1', issueReport: undefined }],
      [{ shiftId: 'shift-1', action: 'issue_report' }]
    );

    expect(isShiftException({ id: 'shift-1', status: 'assigned' }, reportedShiftIds)).toBe(true);
    expect(
      countWeeklyExceptions(
        [{ id: 'shift-1', date: '2026-11-30', status: 'assigned' }],
        ['2026-11-30'],
        reportedShiftIds
      )
    ).toBe(1);
  });

  it('counts a reported shift once when both the shift and event contain the report', () => {
    const reportedShiftIds = getReportedProblemShiftIds(
      [
        { id: 'shift-1', issueReport: 'Broken equipment' },
        { id: 'shift-2', issueReport: 'Access issue' },
      ],
      [
        { shiftId: 'shift-1', action: 'issue_report' },
        { shiftId: 'shift-1', action: 'issue_report' },
      ]
    );

    expect(
      countWeeklyExceptions(
        [
          { id: 'shift-1', date: '2026-11-30', status: 'assigned' },
          { id: 'shift-2', date: '2026-11-30', status: 'assigned' },
        ],
        ['2026-11-30'],
        reportedShiftIds
      )
    ).toBe(2);
  });

  it('counts open and sick shifts only within the selected week', () => {
    const reportedShiftIds = getReportedProblemShiftIds([], []);
    const shifts = [
      { id: 'open', date: '2026-11-30', status: 'open' as const },
      { id: 'sick', date: '2026-12-01', status: 'sick_leave' as const },
      { id: 'done', date: '2026-11-30', status: 'done' as const },
      { id: 'next-week', date: '2026-12-07', status: 'open' as const },
    ];

    expect(countWeeklyExceptions(shifts, ['2026-11-30', '2026-12-01'], reportedShiftIds)).toBe(2);
    expect(isShiftException(shifts[2], reportedShiftIds)).toBe(false);
  });
});
