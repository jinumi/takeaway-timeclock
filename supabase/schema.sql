-- Shiftline attendance schema for Supabase.
-- Run this in the Supabase SQL Editor before connecting the website.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.employees (
  user_id uuid primary key references auth.users(id) on delete cascade,
  login_name text not null unique,
  display_name text not null,
  role text not null default 'employee' check (role in ('employee', 'manager')),
  hourly_rate numeric(8,2) not null default 0 check (hourly_rate >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.clock_terminals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shift_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(user_id),
  clock_in timestamptz not null default now(),
  clock_out timestamptz,
  hourly_rate numeric(8,2) not null check (hourly_rate >= 0),
  terminal_id uuid not null references public.clock_terminals(id),
  created_at timestamptz not null default now(),
  constraint shift_clock_order check (clock_out is null or clock_out >= clock_in)
);
create unique index if not exists one_open_shift_per_employee on public.shift_records(employee_id) where clock_out is null;
create index if not exists shift_records_clock_in_idx on public.shift_records(clock_in desc);

create table if not exists public.shift_corrections (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shift_records(id),
  manager_id uuid not null references public.employees(user_id),
  corrected_clock_in timestamptz not null,
  corrected_clock_out timestamptz,
  corrected_hourly_rate numeric(8,2) not null check (corrected_hourly_rate >= 0),
  reason text not null check (length(trim(reason)) >= 5),
  created_at timestamptz not null default now(),
  constraint corrected_clock_order check (corrected_clock_out is null or corrected_clock_out >= corrected_clock_in)
);
create index if not exists shift_corrections_shift_idx on public.shift_corrections(shift_id, created_at desc);

create or replace function public.is_manager()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.employees e
    where e.user_id = (select auth.uid()) and e.role = 'manager' and e.active
  );
$$;

alter table public.employees enable row level security;
alter table public.clock_terminals enable row level security;
alter table public.shift_records enable row level security;
alter table public.shift_corrections enable row level security;

drop policy if exists "employees read own or manager reads all" on public.employees;
create policy "employees read own or manager reads all" on public.employees
for select to authenticated using (user_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "shifts read own or manager reads all" on public.shift_records;
create policy "shifts read own or manager reads all" on public.shift_records
for select to authenticated using (employee_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "corrections read own or manager reads all" on public.shift_corrections;
create policy "corrections read own or manager reads all" on public.shift_corrections
for select to authenticated using (
  (select public.is_manager()) or exists (
    select 1 from public.shift_records s where s.id = shift_id and s.employee_id = (select auth.uid())
  )
);

-- No client may directly insert, update, or delete attendance or correction rows.
revoke all on public.clock_terminals from anon, authenticated;
revoke insert, update, delete on public.shift_records from anon, authenticated;
revoke insert, update, delete on public.shift_corrections from anon, authenticated;
grant select on public.employees, public.shift_records, public.shift_corrections to authenticated;

create or replace function public.clock_action(p_terminal_token text)
returns table(action text, recorded_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_terminal uuid;
  v_shift uuid;
  v_rate numeric(8,2);
  v_time timestamptz := now();
begin
  if v_user is null then raise exception 'Sign in is required.'; end if;
  if not exists (select 1 from public.employees e where e.user_id = v_user and e.active and e.role = 'employee') then
    raise exception 'An active employee account is required.';
  end if;
  select t.id into v_terminal from public.clock_terminals t
   where t.active and t.token_hash = extensions.crypt(p_terminal_token, t.token_hash) limit 1;
  if v_terminal is null then raise exception 'This device is not an authorized clock terminal.'; end if;
  select e.hourly_rate into v_rate from public.employees e where e.user_id=v_user;
  select s.id into v_shift from public.shift_records s where s.employee_id = v_user and s.clock_out is null for update;
  if v_shift is null then
    insert into public.shift_records(employee_id, clock_in, terminal_id, hourly_rate) values (v_user, v_time, v_terminal, v_rate);
    return query select 'clocked_in'::text, v_time;
  else
    update public.shift_records set clock_out = v_time where id = v_shift;
    return query select 'clocked_out'::text, v_time;
  end if;
end;
$$;

create or replace function public.terminal_roster(p_terminal_token text)
returns table(user_id uuid, display_name text, login_name text)
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.clock_terminals t
    where t.active and t.token_hash = extensions.crypt(p_terminal_token, t.token_hash)
  ) then raise exception 'This device is not an authorized clock terminal.'; end if;
  return query select e.user_id, e.display_name, e.login_name
    from public.employees e where e.active and e.role = 'employee' order by e.display_name;
end;
$$;

create or replace function public.terminal_today(p_terminal_token text)
returns table(id uuid, employee_id uuid, display_name text, clock_in timestamptz, clock_out timestamptz)
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.clock_terminals t
    where t.active and t.token_hash = extensions.crypt(p_terminal_token, t.token_hash)
  ) then raise exception 'This device is not an authorized clock terminal.'; end if;
  return query
  select s.id, s.employee_id, e.display_name,
         coalesce(c.corrected_clock_in, s.clock_in), coalesce(c.corrected_clock_out, s.clock_out)
  from public.shift_records s
  join public.employees e on e.user_id=s.employee_id
  left join lateral (select sc.* from public.shift_corrections sc where sc.shift_id=s.id order by sc.created_at desc limit 1) c on true
  where (coalesce(c.corrected_clock_in,s.clock_in) at time zone 'Europe/London')::date = (now() at time zone 'Europe/London')::date
  order by coalesce(c.corrected_clock_in,s.clock_in);
end;
$$;

create or replace function public.terminal_server_time(p_terminal_token text)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.clock_terminals t
    where t.active and t.token_hash = extensions.crypt(p_terminal_token, t.token_hash)
  ) then raise exception 'This device is not an authorized clock terminal.'; end if;
  return now();
end;
$$;

create or replace function public.manager_correct_shift(
  p_shift_id uuid,
  p_clock_in time,
  p_clock_out time,
  p_hourly_rate numeric,
  p_reason text
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_shift public.shift_records%rowtype;
  v_correction uuid;
  v_clock_in timestamptz;
  v_clock_out timestamptz;
begin
  if (select auth.uid()) is null or not (select public.is_manager()) then raise exception 'Manager access is required.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Add a reason for the correction.'; end if;
  select * into v_shift from public.shift_records s where s.id = p_shift_id;
  if v_shift.id is null then raise exception 'No original shift exists for that employee and date.'; end if;
  v_clock_in := ((v_shift.clock_in at time zone 'Europe/London')::date + p_clock_in) at time zone 'Europe/London';
  v_clock_out := (((v_shift.clock_in at time zone 'Europe/London')::date + p_clock_out)
      + case when p_clock_out < p_clock_in then interval '1 day' else interval '0 days' end) at time zone 'Europe/London';
  if p_hourly_rate < 0 or v_clock_out < v_clock_in then raise exception 'Check the correction values.'; end if;
  insert into public.shift_corrections(shift_id, manager_id, corrected_clock_in, corrected_clock_out, corrected_hourly_rate, reason)
  values (v_shift.id, (select auth.uid()), v_clock_in, v_clock_out, p_hourly_rate, trim(p_reason)) returning id into v_correction;
  return v_correction;
end;
$$;

revoke all on function public.is_manager() from public, anon;
grant execute on function public.is_manager() to authenticated;
revoke all on function public.clock_action(text) from public, anon;
grant execute on function public.clock_action(text) to authenticated;
revoke all on function public.terminal_roster(text) from public;
grant execute on function public.terminal_roster(text) to anon, authenticated;
revoke all on function public.terminal_today(text) from public;
grant execute on function public.terminal_today(text) to anon, authenticated;
revoke all on function public.terminal_server_time(text) from public;
grant execute on function public.terminal_server_time(text) to anon, authenticated;
revoke all on function public.manager_correct_shift(uuid,time,time,numeric,text) from public, anon;
grant execute on function public.manager_correct_shift(uuid,time,time,numeric,text) to authenticated;

create or replace view public.effective_shifts
with (security_invoker = true)
as
select s.id, s.employee_id, e.display_name,
       coalesce(c.corrected_clock_in, s.clock_in) as clock_in,
       coalesce(c.corrected_clock_out, s.clock_out) as clock_out,
       coalesce(c.corrected_hourly_rate, s.hourly_rate) as hourly_rate,
       s.created_at,
       (c.id is not null) as corrected,
       c.reason as correction_reason
from public.shift_records s
join public.employees e on e.user_id = s.employee_id
left join lateral (
  select sc.* from public.shift_corrections sc where sc.shift_id = s.id order by sc.created_at desc limit 1
) c on true;

grant select on public.effective_shifts to authenticated;

create or replace view public.manager_audit
with (security_invoker = true)
as
select sc.id, e.display_name as employee_name, m.display_name as manager_name,
       s.clock_in as original_clock_in, s.clock_out as original_clock_out,
       sc.corrected_clock_in, sc.corrected_clock_out, sc.corrected_hourly_rate,
       sc.reason, sc.created_at
from public.shift_corrections sc
join public.shift_records s on s.id = sc.shift_id
join public.employees e on e.user_id = s.employee_id
join public.employees m on m.user_id = sc.manager_id;

grant select on public.manager_audit to authenticated;

create or replace function public.manager_set_employee_active(p_employee_id uuid, p_active boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select public.is_manager()) then
    raise exception 'Manager access is required.';
  end if;
  if not exists (select 1 from public.employees e where e.user_id=p_employee_id and e.role='employee') then
    raise exception 'Employee not found.';
  end if;
  if not p_active and exists (select 1 from public.shift_records s where s.employee_id=p_employee_id and s.clock_out is null) then
    raise exception 'Clock the employee out before removing them from the roster.';
  end if;
  update public.employees set active=p_active where user_id=p_employee_id and role='employee';
end;
$$;
revoke all on function public.manager_set_employee_active(uuid,boolean) from public, anon;
grant execute on function public.manager_set_employee_active(uuid,boolean) to authenticated;
