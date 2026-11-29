alter table public.shifts
  add column if not exists started_at timestamptz,
  add column if not exists paused_at timestamptz,
  add column if not exists finished_at timestamptz,
  add column if not exists total_paused_seconds integer not null default 0;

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
      end,
      total_paused_seconds = case
        when p_action = 'resume' then
          s.total_paused_seconds + greatest(
            0,
            floor(extract(epoch from (clock_timestamp() - s.paused_at)))::integer
          )
        else s.total_paused_seconds
      end
  where s.id = p_shift_id
    and s.assigned_to = (select auth.uid())
    and s.status::text = 'assigned'
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role::text = 'cleaner'
    )
    and (
      (
        p_action = 'start'
        and s.started_at is null
        and s.paused_at is null
        and s.finished_at is null
      )
      or (
        p_action = 'pause'
        and s.started_at is not null
        and s.paused_at is null
        and s.finished_at is null
      )
      or (
        p_action = 'resume'
        and s.started_at is not null
        and s.paused_at is not null
        and s.finished_at is null
      )
    );

  if not found then
    raise exception 'No eligible shift assigned to the current cleaner was updated';
  end if;
end;
$$;

revoke all on function public.control_own_shift(uuid, text) from public;
grant execute on function public.control_own_shift(uuid, text) to authenticated;

create or replace function public.maintain_shift_clock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to then
    new.started_at := null;
    new.paused_at := null;
    new.finished_at := null;
    new.total_paused_seconds := 0;
    return new;
  end if;

  if new.status::text in ('done', 'sick_leave')
    and old.status::text = 'assigned'
    and old.started_at is not null
  then
    if old.paused_at is not null then
      new.total_paused_seconds := old.total_paused_seconds + greatest(
        0,
        floor(extract(epoch from (clock_timestamp() - old.paused_at)))::integer
      );
      new.paused_at := null;
    end if;
    new.finished_at := coalesce(old.finished_at, clock_timestamp());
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
