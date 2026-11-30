alter table public.shift_clock_events
  add column if not exists details text;

alter table public.shift_clock_events
  drop constraint if exists shift_clock_events_action_check;
alter table public.shift_clock_events
  add constraint shift_clock_events_action_check
  check (action in ('start', 'pause', 'resume', 'on_the_way', 'issue_report'));

create or replace function public.report_own_shift_issue(
  p_shift_id uuid,
  p_issue_report text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report text := btrim(p_issue_report);
begin
  if nullif(v_report, '') is null then
    raise exception 'Issue report cannot be empty';
  end if;

  update public.shifts s
  set issue_report = v_report,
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

  insert into public.shift_clock_events (shift_id, actor_id, action, details)
  values (p_shift_id, (select auth.uid()), 'issue_report', v_report);
end;
$$;

revoke all on function public.report_own_shift_issue(uuid, text) from public;
grant execute on function public.report_own_shift_issue(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'profiles'
    ) then
      alter publication supabase_realtime add table public.profiles;
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'shift_clock_events'
    ) then
      alter publication supabase_realtime add table public.shift_clock_events;
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
