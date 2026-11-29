import { createClient } from '@supabase/supabase-js';
import type { ShiftStatus, UserRole } from './types/shifts.ts';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: UserRole;
          created_at?: string;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: UserRole;
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          role?: UserRole;
          created_at?: string;
        };
        Relationships: [];
      };
      shifts: {
        Row: {
          id: string;
          title: string;
          address: string;
          assigned_to: string | null;
          status: ShiftStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          address: string;
          assigned_to?: string | null;
          status?: ShiftStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          address?: string;
          assigned_to?: string | null;
          status?: ShiftStatus;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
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