-- 0009_public_registration.sql
-- Public student page (/student, shared on Instagram): register, pick an age group, pay by UPI, enter the UTR.
-- A UPI payment cannot be verified by the app, so it is saved as a PENDING request; the admin checks the bank and
-- approves it, and only then do the membership and payment exist. anon gets no table access, only two functions.
-- Safe to run more than once.

set search_path = public, extensions;

-- ---------- age group: the admin sets it on each plan, so every group has its own fees ----------
alter table public.membership_plans add column if not exists age_group text not null default '';
drop index if exists public.membership_plans_name_key;
create unique index membership_plans_name_key on public.membership_plans (lower(btrim(name)), lower(btrim(age_group)));

alter table public.students add column if not exists age_group text not null default '';
-- where the record came from: 'admin' (added in the app) or 'online' (public page)
alter table public.students add column if not exists source text not null default 'admin';
alter table public.students drop constraint if exists students_source_check;
alter table public.students add constraint students_source_check check (source in ('admin', 'online'));

-- ---------- payments reported by students, waiting for the admin ----------
create table if not exists public.registration_payments (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  plan_id    uuid not null references public.membership_plans(id) on delete cascade,
  plan_name  text not null,
  amount     numeric(12,2) not null check (amount > 0),
  utr        text not null check (utr ~ '^[0-9]{12}$'),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create unique index if not exists registration_payments_utr on public.registration_payments (utr) where status <> 'rejected';
create unique index if not exists registration_payments_one_pending on public.registration_payments (student_id) where status = 'pending';

alter table public.registration_payments enable row level security;
revoke all on public.registration_payments from anon, authenticated;
grant select on public.registration_payments to authenticated;           -- writes: functions only
drop policy if exists admin_select on public.registration_payments;
create policy admin_select on public.registration_payments for select to authenticated using (public.is_admin());

-- ---------- what the public page is allowed to see ----------
create or replace function public.public_registration_info() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'name', s.name,
    'upi_id', s.upi_id,
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'age_group', btrim(p.age_group),
                                'duration_months', p.duration_months, 'price', p.price) order by p.age_group, p.duration_months)
                         from public.membership_plans p where p.is_active and btrim(p.age_group) <> '' and p.price > 0), '[]'::jsonb))
  from public.academy_settings s where s.id
$$;

-- ---------- register (+ report a payment) ----------
drop function if exists public.public_register_student(text, text, text, date);
create or replace function public.public_register_student(
  p_full_name text, p_mobile text, p_gender text default null, p_date_of_birth date default null,
  p_plan_id uuid default null, p_utr text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_utr  text := nullif(btrim(coalesce(p_utr, '')), '');
  v_plan public.membership_plans;
  v_student uuid;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter the student name (2 to 80 characters).' using errcode = '22023';
  end if;
  if p_mobile is null or p_mobile !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit mobile number.' using errcode = '22023';
  end if;
  if p_date_of_birth is not null and (p_date_of_birth > public.ist_today() or p_date_of_birth < date '1940-01-01') then
    raise exception 'Enter a valid date of birth.' using errcode = '22023';
  end if;

  if p_plan_id is not null then
    select * into v_plan from public.membership_plans where id = p_plan_id and is_active and btrim(age_group) <> '' and price > 0;
    if not found then raise exception 'That plan is not available. Reload the page.' using errcode = '22023'; end if;
    if (select upi_id <> '' from public.academy_settings where id) then
      if v_utr is null or v_utr !~ '^[0-9]{12}$' then
        raise exception 'Enter the 12-digit UTR number of your payment.' using errcode = '22023';
      end if;
    end if;
  elsif exists (select 1 from public.membership_plans where is_active and btrim(age_group) <> '' and price > 0) then
    raise exception 'Select your age group and plan.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('public_register_student'));   -- makes the checks below race-free

  select s.id into v_student from public.students s
   where s.mobile = p_mobile and lower(s.full_name) = lower(v_name) and s.status = 'active' limit 1;

  if v_student is null then
    -- spam limits: up to 5 students on one mobile (siblings), 40 online registrations an hour in total
    if (select count(*) from public.students s where s.mobile = p_mobile) >= 5 then
      raise exception 'This mobile number cannot register more students. Please contact the academy.' using errcode = '23514';
    end if;
    if (select count(*) from public.students s where s.source = 'online' and s.created_at > now() - interval '1 hour') >= 40 then
      raise exception 'Too many registrations right now. Please try again after some time.' using errcode = '23514';
    end if;
    insert into public.students (full_name, mobile, gender, date_of_birth, source, age_group)
    values (v_name, p_mobile, nullif(p_gender, ''), p_date_of_birth, 'online', coalesce(btrim(v_plan.age_group), ''))
    returning id into v_student;
  end if;

  -- an already registered student (renewal or double tap) gets at most one pending payment
  if v_plan.id is not null and v_utr is not null
     and not exists (select 1 from public.registration_payments r where r.student_id = v_student and r.status = 'pending') then
    if exists (select 1 from public.registration_payments r where r.utr = v_utr and r.status <> 'rejected') then
      raise exception 'This UTR number is already submitted.' using errcode = '23514';
    end if;
    insert into public.registration_payments (student_id, plan_id, plan_name, amount, utr)
    values (v_student, v_plan.id, v_plan.name, v_plan.price, v_utr);
  end if;
end $$;

-- ---------- admin decision ----------
create or replace function public.decide_registration_payment(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.registration_payments; v_start date;
begin
  perform public.require_admin();
  select * into v from public.registration_payments where id = p_id for update;
  if not found or v.status <> 'pending' then raise exception 'This request is already handled.' using errcode = '23514'; end if;
  if p_approve then
    if not exists (select 1 from public.students where id = v.student_id and status = 'active') then
      raise exception 'This student is deleted. Restore the student first.' using errcode = '23514';
    end if;
    select greatest(public.ist_today(), coalesce(max(end_date) + 1, public.ist_today())) into v_start
      from public.memberships where student_id = v.student_id;
    perform public._create_membership(v.student_id, v.plan_id, v_start, v.amount, 'upi', v.utr);
  end if;
  update public.registration_payments
     set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = auth.uid()
   where id = v.id;
end $$;

revoke all on function public.public_registration_info(), public.public_register_student(text, text, text, date, uuid, text),
  public.decide_registration_payment(uuid, boolean) from public, anon;
grant usage on schema public to anon;
grant execute on function public.public_registration_info(), public.public_register_student(text, text, text, date, uuid, text)
  to anon, authenticated;
grant execute on function public.decide_registration_payment(uuid, boolean) to authenticated;
