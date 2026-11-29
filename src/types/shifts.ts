export type UserRole = 'manager' | 'cleaner';

export type ShiftStatus = 'open' | 'assigned' | 'sick_leave' | 'done';

export type FilterTab = 'all' | 'exceptions' | 'active' | 'done';

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
}

export interface CleanerProfile {
  id: string;
  full_name: string;
}

export interface Shift {
  id: string;
  title: string;
  address: string;
  assigned_to: string | null;
  status: ShiftStatus;
  created_at: string;
}

export interface LogEntry {
  id: string;
  time: string;
  message: string;
}

export interface CleanerWorkloadItem extends CleanerProfile {
  activeShiftsCount: number;
}