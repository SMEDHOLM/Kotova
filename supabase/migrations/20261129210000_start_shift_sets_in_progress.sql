do $$
declare
  v_status_schema text;
  v_status_type text;
begin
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
    'update public.shifts set status = %L::%I.%I where started_at is not null and status::text in (%L, %L)',
    'in_progress',
    v_status_schema,
    v_status_type,
    'assigned',
    'on_the_way'
  );
end;
$$;

create or replace function public.control_own_shift(
  p_shift_id uuid,
  p_action text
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
  if p_action is null or p_action not in ('start', 'pause', 'resume') then
    raise exception 'Unsupported shift clock action';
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
     set started_at = case
           when $1 = 'start' then clock_timestamp()
           else s.started_at
         end,
         paused_at = case
           when $1 = 'pause' then clock_timestamp()
           when $1 = 'resume' then null
           else s.paused_at
         end,
         status = case
           when $1 = 'start' then 'in_progress'::%I.%I
           else s.status
         end
     where s.id = $2
       and s.assigned_to = (select auth.uid())
       and exists (
         select 1
         from public.profiles p
         where p.id = (select auth.uid())
           and p.role::text = 'cleaner'
       )
       and (
         (
           $1 = 'start'
           and s.status::text in ('assigned', 'on_the_way')
           and s.started_at is null
           and s.paused_at is null
         )
         or (
           $1 = 'pause'
           and s.status::text = 'in_progress'
           and s.started_at is not null
           and s.paused_at is null
         )
         or (
           $1 = 'resume'
           and s.status::text = 'in_progress'
           and s.started_at is not null
           and s.paused_at is not null
         )
       )
    $query$,
    v_status_schema,
    v_status_type
  )
  using p_action, p_shift_id;

  get diagnostics v_updated_count = row_count;

  if v_updated_count = 0 then
    raise exception 'No eligible shift assigned to the current cleaner was updated';
  end if;

  insert into public.shift_clock_events (shift_id, actor_id, action)
  values (p_shift_id, (select auth.uid()), p_action);
end;
$$;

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
    'on_the_way',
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
       and (
         ($1 = 'on_the_way' and s.status::text = 'assigned')
         or (
           $1 in ('done', 'sick_leave')
           and s.status::text in ('assigned', 'on_the_way', 'in_progress')
         )
       )
    $query$,
    v_status_schema,
    v_status_type
  )
  using p_status, p_absent_worker_name, p_shift_id;

  get diagnostics v_updated_count = row_count;

  if v_updated_count = 0 then
    raise exception 'No eligible shift assigned to the current cleaner was updated';
  end if;

  if p_status = 'on_the_way' then
    insert into public.shift_clock_events (shift_id, actor_id, action)
    values (p_shift_id, (select auth.uid()), 'on_the_way');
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
      issue_reported_at = clock_timestamp()
  where s.id = p_shift_id
    and s.assigned_to = (select auth.uid())
    and s.status::text in ('assigned', 'on_the_way', 'in_progress')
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

create or replace function public.maintain_shift_clock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to then
    if new.status::text = 'in_progress' then
      new.started_at := clock_timestamp();
    else
      new.started_at := null;
    end if;
    new.paused_at := null;
    return new;
  end if;

  if new.status::text in ('assigned', 'on_the_way')
    and old.status::text in ('done', 'sick_leave', 'in_progress')
  then
    new.started_at := null;
    new.paused_at := null;
    return new;
  end if;

  if new.status::text = 'in_progress' and old.status::text <> 'in_progress' then
    if old.status::text in ('done', 'sick_leave') then
      new.started_at := clock_timestamp();
    else
      new.started_at := coalesce(new.started_at, clock_timestamp());
    end if;
    new.paused_at := null;
  elsif new.status::text in ('done', 'sick_leave') then
    new.paused_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists maintain_shift_clock on public.shifts;
create trigger maintain_shift_clock
before update of assigned_to, status
on public.shifts
for each row
execute function public.maintain_shift_clock();

notify pgrst, 'reload schema';
