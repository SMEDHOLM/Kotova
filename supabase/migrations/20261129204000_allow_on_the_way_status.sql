alter table public.shifts
  drop constraint if exists shifts_status_check;

alter table public.shifts
  add constraint shifts_status_check
  check (status::text in ('open', 'assigned', 'on_the_way', 'sick_leave', 'done'));

notify pgrst, 'reload schema';
