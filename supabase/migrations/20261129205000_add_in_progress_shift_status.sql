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
      'in_progress'
    );
  end if;
end;
$$;

alter table public.shifts
  drop constraint if exists shifts_status_check;
alter table public.shifts
  add constraint shifts_status_check
  check (status::text in ('open', 'assigned', 'on_the_way', 'in_progress', 'sick_leave', 'done'));

notify pgrst, 'reload schema';
