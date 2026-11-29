with days as (
  select
    day::date as shift_date,
    row_number() over (order by day)::integer as day_number
  from generate_series(
    date '2026-12-01',
    date '2026-12-31',
    interval '1 day'
  ) as generated(day)
),
sample_shifts as (
  select
    md5('kotova-december-2026-' || shift_date::text)::uuid as id,
    'Joulukuun esimerkkivuoro ' || lpad(day_number::text, 2, '0') as title,
    'Esimerkkikatu ' || day_number || ', Helsinki' as address,
    shift_date,
    time '07:00' + ((day_number - 1) % 5) * interval '1 hour' as start_time,
    time '11:00' + ((day_number - 1) % 5) * interval '1 hour' as end_time,
    (array[
      'e27018ea-3c1c-4647-838f-4aa0904b7500'::uuid,
      'd56cd121-f009-4e14-ba4e-030afdd40eae'::uuid,
      '48e629d6-6449-43ad-adc8-b6a409e86f2c'::uuid,
      '6ebab1d4-8427-4923-a46e-ae7ced6ca667'::uuid,
      '96e593a5-8a68-4507-ab71-96ba69ba9b0f'::uuid
    ])[(day_number - 1) % 5 + 1] as assigned_to
  from days
)
insert into public.shifts as existing_shift (
  id,
  title,
  address,
  shift_date,
  start_time,
  end_time,
  overtime_allowed,
  shift_comment,
  assigned_to,
  status
)
select
  id,
  title,
  address,
  shift_date,
  start_time,
  end_time,
  false,
  'Esimerkkidata: muokkaa tai poista tämä vuoro.',
  assigned_to,
  'assigned'
from sample_shifts
on conflict (id) do update
set
  assigned_to = excluded.assigned_to,
  status = excluded.status
where existing_shift.assigned_to is null
  and existing_shift.status::text = 'open';
