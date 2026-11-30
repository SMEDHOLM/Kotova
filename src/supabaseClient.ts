import { createClient } from '@supabase/supabase-js';
import type {
  ShiftClockAction,
  ShiftClockEventAction,
  ShiftStatus,
  UserRole,
} from './types/shifts.ts';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: UserRole;
          qualifications: string[];
          created_at?: string;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: UserRole;
          qualifications?: string[];
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          role?: UserRole;
          qualifications?: string[];
          created_at?: string;
        };
        Relationships: [];
      };
      shifts: {
        Row: {
          id: string;
          title: string;
          address: string;
          shift_date: string;
          start_time: string;
          end_time: string;
          hours: number;
          overtime_allowed: boolean;
          shift_comment: string | null;
          assigned_to: string | null;
          absent_worker_name: string | null;
          issue_report: string | null;
          issue_reported_by: string | null;
          issue_reported_at: string | null;
          started_at: string | null;
          paused_at: string | null;
          status: ShiftStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          address: string;
          shift_date: string;
          start_time: string;
          end_time: string;
          overtime_allowed?: boolean;
          shift_comment?: string | null;
          assigned_to?: string | null;
          absent_worker_name?: string | null;
          issue_report?: string | null;
          issue_reported_by?: string | null;
          issue_reported_at?: string | null;
          status?: ShiftStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          address?: string;
          shift_date?: string;
          start_time?: string;
          end_time?: string;
          overtime_allowed?: boolean;
          shift_comment?: string | null;
          assigned_to?: string | null;
          absent_worker_name?: string | null;
          issue_report?: string | null;
          issue_reported_by?: string | null;
          issue_reported_at?: string | null;
          status?: ShiftStatus;
          created_at?: string;
        };
        Relationships: [];
      };
      shift_clock_events: {
        Row: {
          id: number;
          shift_id: string;
          actor_id: string;
          action: ShiftClockEventAction;
          details: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          shift_id: string;
          actor_id: string;
          action?: ShiftClockEventAction;
          details?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          shift_id?: string;
          actor_id?: string;
          action?: ShiftClockEventAction;
          details?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      update_own_shift_status: {
        Args: {
          p_shift_id: string;
          p_status: ShiftStatus;
          p_absent_worker_name?: string | null;
        };
        Returns: undefined;
      };
      report_own_shift_issue: {
        Args: {
          p_shift_id: string;
          p_issue_report: string;
        };
        Returns: undefined;
      };
      control_own_shift: {
        Args: {
          p_shift_id: string;
          p_action: ShiftClockAction;
        };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: UserRole;
      shift_status: ShiftStatus;
    };
  };
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in environment variables.');
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey);
