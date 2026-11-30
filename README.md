# Kotova Shift Manager

Kotova is a browser demo for planning cleaning shifts and coordinating daily work. A manager can
create and assign shifts, check workload and find replacements. A cleaner can view assigned
shifts, record work-clock actions, report an absence or submit a problem. Problem reports are
stored in the shift activity log and appear in **Poikkeamat / Avoimet** with an updated count.

The app uses Supabase for authentication, shared persistence and realtime updates. Use a separate
Supabase project for this demo. All accounts, locations and shifts must be fictional; do not
connect the app to a real company system or use personal or confidential data.

## Requirements

- Node.js compatible with Vite 8 and npm
- A Supabase project created only for this demo
- Demo Auth users with matching rows in `public.profiles`

## Local setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the project root with the Supabase project URL and public anon key:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_DEMO_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_DEMO_PROJECT_ANON_KEY
   ```

   Never use a service-role key in the browser or commit `.env.local`.

3. Apply the migrations to the demo project, in this order:

   - [`supabase/migrations/20261129170000_shared_shift_sessions.sql`](./supabase/migrations/20261129170000_shared_shift_sessions.sql)
   - [`supabase/migrations/20261129192300_cleaner_shift_time_tracking.sql`](./supabase/migrations/20261129192300_cleaner_shift_time_tracking.sql)
   - [`supabase/migrations/20261129194600_shift_clock_event_log.sql`](./supabase/migrations/20261129194600_shift_clock_event_log.sql)
   - [`supabase/migrations/20261129203000_shift_workflow_status.sql`](./supabase/migrations/20261129203000_shift_workflow_status.sql)
   - [`supabase/migrations/20261129204000_allow_on_the_way_status.sql`](./supabase/migrations/20261129204000_allow_on_the_way_status.sql)
   - [`supabase/migrations/20261129205000_add_in_progress_shift_status.sql`](./supabase/migrations/20261129205000_add_in_progress_shift_status.sql)
   - [`supabase/migrations/20261129210000_start_shift_sets_in_progress.sql`](./supabase/migrations/20261129210000_start_shift_sets_in_progress.sql)
   - [`supabase/migrations/20261130121800_realtime_issue_report_events.sql`](./supabase/migrations/20261130121800_realtime_issue_report_events.sql)

   The first migration removes the unused `district` columns from `profiles` and `shifts`. This
   deletes any values stored in those columns; use a new demo project rather than a production
   database.

4. Create fictional users in Supabase Auth, for example `manager@kotova.test` and
   `cleaner1@kotova.test`. Add a `public.profiles` row for each user. The profile `id` must match
   the Auth user ID; set `role` to `manager` or `cleaner`, and provide cleaner qualifications.
   Choose demo-only passwords in Supabase Auth; credentials are not embedded in this source.
5. Start the development server:

   ```sh
   npm run dev
   ```

   Sign in with a manager and cleaner in separate browser profiles to try both roles at once.

Optionally run [`supabase/seed-december-2026.sql`](./supabase/seed-december-2026.sql) to add
fictional shifts for December 2026. The seed references five cleaner profile UUIDs directly; make
sure they match the demo cleaner users, or update those IDs in the seed before running it.

## Features and workflows

- **Manager:** create, assign, edit and delete shifts; view a weekly calendar; update shift status;
  inspect workload and find replacement workers.
- **Cleaner:** view assigned shifts; report an absence or a problem; mark travel status; start,
  pause, resume and complete work.
- **Scheduling checks:** same-day shift duration is calculated automatically; overlapping
  assignments are blocked; more than eight hours in a day requires explicit overtime approval.
- **Problem reporting:** the report text is stored on the shift and as an `issue_report` activity
  event. Managers see it in the shift card, at the top of the activity log and in the exception
  filter/count.
- **Realtime:** changes to shifts, profiles and activity events refresh connected dashboards
  without reloading the page. A successful action also refreshes its initiating dashboard.

## Realtime and access control

The migrations add the relevant tables to the `supabase_realtime` publication. Confirm that
Realtime is enabled for `shifts`, `profiles` and `shift_clock_events` in the demo project.
Database row-level security limits which profiles, shifts and events each role can read or change.
Database functions validate cleaner status changes, work-clock transitions and problem reports.
The browser uses only the public anon key; Supabase Auth, RLS policies and database functions are
the authorization boundary.

## Project structure

```text
src/
  App.tsx                    Authentication, data loading, realtime and shared dashboard state
  components/
    ManagerDashboard.tsx     Manager shift form and replacement search
    CleanerShiftActions.tsx  Cleaner work controls and problem-report form
  LoginForm.tsx              Supabase email/password sign-in
  shiftExceptions.ts         Shared exception filtering and weekly count logic
  shiftExceptions.test.ts    Unit tests for issue reports and exception counts
  supabaseClient.ts          Supabase client and TypeScript database types
  types/shifts.ts            Shared application types
supabase/
  migrations/                Schema, row-level security and workflow functions
  seed-december-2026.sql     Optional fictional example shifts
```

## Development commands

```sh
npm run dev       # Start Vite in development mode
npm run build     # Type-check and create a production build
npm run lint      # Run ESLint
npm test          # Run the focused shift exception tests
npm run preview   # Serve the production build locally
```
