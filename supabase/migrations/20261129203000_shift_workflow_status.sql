do $$
declare
  v_enum_schema text;
  v_enum_type text;
  v_type_kind text;
  v_base_type_kind text;
begin
  select
    case
      when t.typtype = 'e' then n.nspname
      when bt.typtype = 'e' then bn.nspname
    end,
    case
      when t.typtype = 'e' then t.typname
      when bt.typtype = 'e' then bt.typname
    end,
    t.typtype::text,
    bt.typtype::text
  into v_enum_schema, v_enum_type, v_type_kind, v_base_type_kind
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  left join pg_type bt on bt.oid = t.typbasetype
  left join pg_namespace bn on bn.oid = bt.typnamespace
  where a.attrelid = 'public.shifts'::regclass
    and a.attname = 'status'
    and not a.attisdropped;

  if v_type_kind = 'e' or (v_type_kind = 'd' and v_base_type_kind = 'e') then
    execute format(
      'alter type %I.%I add value if not exists %L',
      v_enum_schema,
      v_enum_type,
      'on_the_way'
    );
  end if;
end;
$$;

alter table public.shift_clock_events
  drop constraint if exists shift_clock_events_action_check;
alter table public.shift_clock_events
  add constraint shift_clock_events_action_check
  check (action in ('start', 'pause', 'resume', 'on_the_way'));

create or replace function public.control_own_shift(
  p_shift_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action is null or p_action not in ('start', 'pause', 'resume') then
    raise exception 'Unsupported shift clock action';
  end if;

  update public.shifts s
  set started_at = case
        when p_action = 'start' then clock_timestamp()
        else s.started_at
      end,
      paused_at = case
        when p_action = 'pause' then clock_timestamp()
        when p_action = 'resume' then null
        else s.paused_at
      end
  where s.id = p_shift_id
    and s.assigned_to = (select auth.uid())
    and s.status::text in ('assigned', 'on_the_way')
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role::text = 'cleaner'
    )
    and (
      (p_action = 'start' and s.started_at is null and s.paused_at is null)
      or (
        p_action = 'pause'
        and s.started_at is not null
        and s.paused_at is null
      )
      or (
        p_action = 'resume'
        and s.started_at is not null
        and s.paused_at is not null
      )
    );

  if not found then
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
         (
           $1 = 'on_the_way'
           and s.status::text = 'assigned'
           and s.started_at is null
           and s.paused_at is null
         )
         or (
           $1 in ('done', 'sick_leave')
           and s.status::text in ('assigned', 'on_the_way')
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
    and s.status::text in ('assigned', 'on_the_way')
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
  if new.assigned_to is distinct from old.assigned_to
    or (
      old.status::text in ('done', 'sick_leave')
      and new.status::text in ('assigned', 'on_the_way')
    )
  then
    new.started_at := null;
    new.paused_at := null;
    return new;
  end if;

  if new.status::text in ('done', 'sick_leave') then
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
