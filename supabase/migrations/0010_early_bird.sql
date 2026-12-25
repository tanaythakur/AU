-- 0010_early_bird.sql
-- Early Bird offer: the admin marks plans as Early Bird and switches the offer on. The first N students (default 30,
-- all age groups together) see the Early Bird price; after that the normal plan shows again. Run after 0009.
-- Safe to run more than once.

set search_path = public, extensions;

alter table public.membership_plans add column if not exists is_early_bird boolean not null default false;
alter table public.academy_settings add column if not exists early_bird_on boolean not null default false;
alter table public.academy_settings add column if not exists early_bird_limit integer not null default 30 check (early_bird_limit >= 0);

-- a normal and an Early Bird plan may share name + age group
drop index if exists public.membership_plans_name_key;
create unique index membership_plans_name_key on public.membership_plans (lower(btrim(name)), lower(btrim(age_group)), is_early_bird);

-- seats taken: every student with an Early Bird membership, or an Early Bird payment waiting for approval.
-- A rejected payment frees its seat.
create or replace function public._early_bird_used() returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from (
    select m.student_id from public.memberships m join public.membership_plans p on p.id = m.plan_id where p.is_early_bird
    union
    select r.student_id from public.registration_payments r join public.membership_plans p on p.id = r.plan_id
     where p.is_early_bird and r.status in ('pending', 'approved')
  ) t
$$;

-- the plans a student may pick right now. While the offer is open, an Early Bird plan replaces the normal plan of the
-- same age group and duration.
create or replace function public._public_plans() returns setof public.membership_plans
language sql stable security definer set search_path = public, pg_temp as $$
  with offer as (select s.early_bird_on and public._early_bird_used() < s.early_bird_limit as open from public.academy_settings s where s.id),
       listed as (select p.*, upper(regexp_replace(p.age_group, '\s+', '', 'g')) as grp
                    from public.membership_plans p where p.is_active and btrim(p.age_group) <> '' and p.price > 0)
  select p.* from public.membership_plans p join listed l on l.id = p.id cross join offer o
   where case when l.is_early_bird then o.open
              else not (o.open and exists (select 1 from listed e where e.is_early_bird and e.grp = l.grp and e.duration_months = l.duration_months)) end
$$;
revoke all on function public._early_bird_used(), public._public_plans() from public, anon, authenticated;

create or replace function public.public_registration_info() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'name', s.name,
    'upi_id', s.upi_id,
    'early_bird_left', greatest(s.early_bird_limit - public._early_bird_used(), 0),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'age_group', btrim(p.age_group),
                                'duration_months', p.duration_months, 'price', p.price, 'early_bird', p.is_early_bird)
                                order by p.age_group, p.duration_months)
                         from public._public_plans() p), '[]'::jsonb))
  from public.academy_settings s where s.id
$$;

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

  perform pg_advisory_xact_lock(hashtext('public_register_student'));   -- makes the 30-seat limit and the checks below race-free

  if p_plan_id is not null then
    select * into v_plan from public._public_plans() where id = p_plan_id;
    if not found then raise exception 'That plan is not available. Reload the page.' using errcode = '22023'; end if;
    if (select upi_id <> '' from public.academy_settings where id) then
      if v_utr is null or v_utr !~ '^[0-9]{12}$' then
        raise exception 'Enter the 12-digit UTR number of your payment.' using errcode = '22023';
      end if;
    end if;
  elsif exists (select 1 from public._public_plans()) then
    raise exception 'Select your age group and plan.' using errcode = '22023';
  end if;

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
