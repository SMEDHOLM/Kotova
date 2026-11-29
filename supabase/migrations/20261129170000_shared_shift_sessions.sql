alter table public.profiles
  add column if not exists qualifications text[] not null default '{}';

alter table public.shifts
  add column if not exists shift_date date not null default current_date,
  add column if not exists start_time time not null default '08:00',
  add column if not exists end_time time not null default '12:00',
  add column if not exists hours integer not null default 4,
  add column if not exists overtime_allowed boolean not null default false,
  add column if not exists absent_worker_name text,
  add column if not exists shift_comment text,
  add column if not exists issue_report text,
  add column if not exists issue_reported_by uuid references auth.users(id) on delete set null,
  add column if not exists issue_reported_at timestamptz;

alter table public.shifts
  alter column hours drop default,
  alter column hours type numeric(5, 2) using hours::numeric;

alter table public.profiles drop column if exists district;
alter table public.shifts drop column if exists district;

alter table public.profiles enable row level security;
alter table public.shifts enable row level security;

grant usage on schema public to authenticated;
grant select on public.profiles, public.shifts to authenticated;
grant insert, update, delete on public.shifts to authenticated;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role::text = 'manager'
  );
$$;

revoke all on function public.is_manager() from public;
grant execute on function public.is_manager() to authenticated;

drop policy if exists "Users read own profile" on public.profiles;
drop policy if exists "Managers read cleaner profiles" on public.profiles;
drop policy if exists "Authenticated users read profiles" on public.profiles;
drop policy if exists "Users read own profile and managers read profiles" on public.profiles;
create policy "Users read own profile and managers read profiles"
on public.profiles
for select
to authenticated
using ((select public.is_manager()) or id = (select auth.uid()));

drop policy if exists "Enforce profile visibility" on public.profiles;
create policy "Enforce profile visibility"
on public.profiles
as restrictive
for select
to authenticated
using ((select public.is_manager()) or id = (select auth.uid()));

drop policy if exists "Users read shared shifts" on public.shifts;
drop policy if exists "Managers read all and cleaners read own shifts" on public.shifts;
drop policy if exists "Managers manage shifts" on public.shifts;
drop policy if exists "Managers insert shifts" on public.shifts;
drop policy if exists "Managers update shifts" on public.shifts;
drop policy if exists "Managers delete shifts" on public.shifts;
create policy "Managers read all and cleaners read own shifts"
on public.shifts
for select
to authenticated
using (
  (select public.is_manager())
  or assigned_to = (select auth.uid())
);

drop policy if exists "Enforce shift read scope" on public.shifts;
create policy "Enforce shift read scope"
on public.shifts
as restrictive
for select
to authenticated
using (
  (select public.is_manager())
  or assigned_to = (select auth.uid())
);

create policy "Managers insert shifts"
on public.shifts
for insert
to authenticated
with check ((select public.is_manager()));

drop policy if exists "Enforce shift insert scope" on public.shifts;
create policy "Enforce shift insert scope"
on public.shifts
as restrictive
for insert
to authenticated
with check ((select public.is_manager()));

create policy "Managers update shifts"
on public.shifts
for update
to authenticated
using ((select public.is_manager()))
with check ((select public.is_manager()));

drop policy if exists "Enforce shift update scope" on public.shifts;
create policy "Enforce shift update scope"
on public.shifts
as restrictive
for update
to authenticated
using ((select public.is_manager()))
with check ((select public.is_manager()));

create policy "Managers delete shifts"
on public.shifts
for delete
to authenticated
using ((select public.is_manager()));

drop policy if exists "Enforce shift delete scope" on public.shifts;
create policy "Enforce shift delete scope"
on public.shifts
as restrictive
for delete
to authenticated
using ((select public.is_manager()));

create or replace function public.update_own_shift_status(
  p_shift_id uuid,
  p_status text,
  p_absent_worker_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status_schema text;
  v_status_type text;
  v_updated_count integer;
begin
  if p_status is null or p_status not in (
    'done',
    'sick_leave'
  ) then
    raise exception 'Unsupported shift status';
  end if;

  select n.nspname, t.typname
  into v_status_schema, v_status_type
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  where a.attrelid = 'public.shifts'::regclass
    and a.attname = 'status'
    and not a.attisdropped;

  if v_status_type is null then
    raise exception 'Could not determine the type of public.shifts.status';
  end if;

  execute format(
    $query$
     update public.shifts s
     set status = $1::%I.%I,
         absent_worker_name = case
           when $1 = 'sick_leave' then
             coalesce(
               nullif($2, ''),
               (select p.full_name from public.profiles p where p.id = (select auth.uid()))
             )
           else null
         end
     where s.id = $3
       and s.assigned_to = (select auth.uid())
       and exists (
         select 1
         from public.profiles p
         where p.id = (select auth.uid())
           and p.role::text = 'cleaner'
       )
    $query$,
    v_status_schema,
    v_status_type
  )
  using p_status, p_absent_worker_name, p_shift_id;

  get diagnostics v_updated_count = row_count;

  if v_updated_count = 0 then
    raise exception 'No shift assigned to the current cleaner was updated';
  end if;
end;
$$;

revoke all on function public.update_own_shift_status(uuid, text, text) from public;
grant execute on function public.update_own_shift_status(uuid, text, text) to authenticated;

create or replace function public.report_own_shift_issue(
  p_shift_id uuid,
  p_issue_report text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_issue_report), '') is null then
    raise exception 'Issue report cannot be empty';
  end if;

  update public.shifts s
  set issue_report = btrim(p_issue_report),
      issue_reported_by = (select auth.uid()),
      issue_reported_at = now()
  where s.id = p_shift_id
    and s.assigned_to = (select auth.uid())
    and s.status::text = 'assigned'
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role::text = 'cleaner'
    );

  if not found then
    raise exception 'No active shift assigned to the current cleaner was updated';
  end if;
end;
$$;

revoke all on function public.report_own_shift_issue(uuid, text) from public;
grant execute on function public.report_own_shift_issue(uuid, text) to authenticated;

create or replace function public.calculate_shift_hours()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.end_time <= new.start_time then
    raise exception using
      errcode = '23514',
      message = 'Shift end time must be after its start time';
  end if;

  new.hours := round(
    extract(epoch from (new.end_time - new.start_time))::numeric / 3600,
    2
  );
  return new;
end;
$$;

drop trigger if exists calculate_shift_hours on public.shifts;
create trigger calculate_shift_hours
before insert or update of start_time, end_time, hours
on public.shifts
for each row
execute function public.calculate_shift_hours();

drop trigger if exists prevent_assigned_shift_overlap on public.shifts;
update public.shifts
set hours = hours;

create or replace function public.prevent_assigned_shift_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assigned_to is null or new.status::text in ('open', 'sick_leave') then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.assigned_to::text || ':' || new.shift_date::text, 0)
  );

  if not new.overtime_allowed and (
    coalesce((
      select sum(s.hours)
      from public.shifts s
      where s.assigned_to = new.assigned_to
        and s.shift_date = new.shift_date
        and coalesce(s.status::text, '') not in ('open', 'sick_leave')
        and s.id is distinct from new.id
    ), 0) + new.hours > 8
  ) then
    raise exception using
      errcode = '23514',
      message = 'Daily hours exceed 8; enable overtime approval to assign this shift';
  end if;

  if exists (
    select 1
    from public.shifts s
    where s.assigned_to = new.assigned_to
      and s.shift_date = new.shift_date
      and coalesce(s.status::text, '') not in ('open', 'sick_leave')
      and s.id is distinct from new.id
      and new.start_time < s.end_time
      and s.start_time < new.end_time
  ) then
    raise exception using
      errcode = '23514',
      message = 'Cleaner already has an overlapping shift on this date';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_assigned_shift_overlap on public.shifts;
create trigger prevent_assigned_shift_overlap
before insert or update of assigned_to, shift_date, start_time, end_time, hours, overtime_allowed
on public.shifts
for each row
execute function public.prevent_assigned_shift_overlap();

notify pgrst, 'reload schema';

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'shifts'
    )
  then
    alter publication supabase_realtime add table public.shifts;
  end if;
end;
$$;
