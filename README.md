# React + TypeScript + Vite

## Shared manager and cleaner accounts

The app authenticates with Supabase and stores dated shifts in the shared `public.shifts` table.
Managers can view, create, edit, assign, and delete shifts. Cleaners can view only shifts assigned
to their account, report sick leave or a shift problem, and mark their shifts completed. The
dashboard includes a navigable weekly calendar. Overtime above 8 hours per day requires the
manager to enable overtime approval on the shift. Overlapping assigned shifts are rejected and
flagged for correction. Shift duration is calculated automatically from its same-day start and
end times, without subtracting breaks; existing durations are recalculated when the migration
runs. Managers can change shift status; cleaners can mark an assigned shift as on the way, then
start, pause, and resume their work. Starting sets the status to in progress; pausing and resuming
are logged without calculating elapsed time. These actions appear in the shared event log for the
cleaner and manager. When creating a shift, managers can select project names and addresses from
existing shifts or enter new ones. Managers can add a shift comment visible to the manager and
assigned cleaner.

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your local `.env.local` file.
2. In the Supabase SQL Editor, run these migrations in order:
   - [`supabase/migrations/20261129170000_shared_shift_sessions.sql`](./supabase/migrations/20261129170000_shared_shift_sessions.sql)
   - [`supabase/migrations/20261129192300_cleaner_shift_time_tracking.sql`](./supabase/migrations/20261129192300_cleaner_shift_time_tracking.sql)
   - [`supabase/migrations/20261129194600_shift_clock_event_log.sql`](./supabase/migrations/20261129194600_shift_clock_event_log.sql)
   - [`supabase/migrations/20261129203000_shift_workflow_status.sql`](./supabase/migrations/20261129203000_shift_workflow_status.sql)
   - [`supabase/migrations/20261129204000_allow_on_the_way_status.sql`](./supabase/migrations/20261129204000_allow_on_the_way_status.sql)
   - [`supabase/migrations/20261129205000_add_in_progress_shift_status.sql`](./supabase/migrations/20261129205000_add_in_progress_shift_status.sql)
   - [`supabase/migrations/20261129210000_start_shift_sets_in_progress.sql`](./supabase/migrations/20261129210000_start_shift_sets_in_progress.sql)
   The first migration removes the unused `district` columns from `profiles` and `shifts`; any
   values stored in those columns will be deleted.
3. Ensure each Supabase Auth user has a matching `public.profiles` row. The profile `id` must
   equal the Auth user ID, and `role` must be `manager` or `cleaner`.
4. Ensure manager and cleaner profiles use their own Auth user IDs and correct roles.
5. Sign in as the manager, create and assign a dated shift. It appears in that week's calendar;
   the cleaner sees only their own assigned shifts, and manager-visible reports/status changes
   update in realtime.
6. Optionally run [`supabase/seed-december-2026.sql`](./supabase/seed-december-2026.sql) to add
   one example shift for each day in December 2026, distributed across the five cleaner accounts.
   Ensure those cleaner profiles exist first. Re-running the seed does not duplicate rows and
   assigns any matching example shifts that are still open and unassigned.

To test both accounts simultaneously, use separate browser profiles (or a normal window and a
private window). Supabase keeps a session per browser profile, so signing out is required before
switching accounts in the same profile.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
