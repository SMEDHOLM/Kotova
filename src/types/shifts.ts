export type Qualification = 'Avainkohde' | 'Työturvallisuuskortti' | 'Elintarvikehygienia';

export type UserRole = 'manager' | 'cleaner';

export type ShiftStatus =
  | 'sick_leave'
  | 'open'
  | 'assigned'
  | 'on_the_way'
  | 'in_progress'
  | 'done';
export type ShiftClockAction = 'start' | 'pause' | 'resume';
export type ShiftClockEventAction = ShiftClockAction | 'on_the_way' | 'issue_report';

export type FilterTab = 'all' | 'exceptions' | 'active' | 'done';

export interface Worker {
  id: string;
  name: string;
  qualifications: Qualification[];
  shiftIds: string[];
}

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
}

export interface Shift {
  id: string;
  title: string;
  address: string;
  date: string;
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  hours: number;
  overtimeAllowed: boolean;
  assignedWorkerId: string | null;
  comment?: string;
  absentWorkerName?: string;
  issueReport?: string;
  issueReportedBy?: string;
  issueReportedAt?: string;
  startedAt: string | null;
  pausedAt: string | null;
  status: ShiftStatus;
}

export interface ShiftClockEvent {
  id: number;
  shiftId: string;
  actorId: string;
  action: ShiftClockEventAction;
  details: string | null;
  createdAt: string;
}

export interface ReplacementCandidate {
  worker: Worker;
  score: number;
  dailyHoursAfter: number;
  hasOverlap: boolean;
  reasons: string[];
}

export interface ConflictCheckResult {
  hasOverlap: boolean;
  dailyHoursAfter: number;
  exceedsEightHours: boolean;
  warnings: string[];
}

export interface LogEntry {
  id: string;
  time: string;
  message: string;
}