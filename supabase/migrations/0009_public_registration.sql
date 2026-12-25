-- 0009_public_registration.sql
-- Public self-registration (link shared on Instagram). Anyone, without signing in, may ADD a student record through
-- ONE function. anon still has no access to any table: it cannot read, edit or delete anything, and cannot create
-- memberships or payments (the admin does that after the student comes in).
-- Safe to run more than once.

set search_path = public, extensions;

-- where the record came from: 'admin' (added in the app) or 'online' (public form)
alter table public.students add column if not exists source text not null default 'admin';
alter table public.students drop constraint if exists students_source_check;
alter table public.students add constraint students_source_check check (source in ('admin', 'online'));

create or replace function public.public_register_student(
  p_full_name text, p_mobile text, p_gender text default null, p_date_of_birth date default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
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

  perform pg_advisory_xact_lock(hashtext('public_register_student'));   -- makes the checks below race-free

  -- already registered (same mobile + name): answer as success, so a double tap adds nothing and the form
  -- cannot be used to find out who is a student
  if exists (select 1 from public.students s where s.mobile = p_mobile and lower(s.full_name) = lower(v_name) and s.status <> 'purged') then
    return;
  end if;

  -- spam limits: up to 5 students on one mobile (siblings), 40 online registrations an hour in total
  if (select count(*) from public.students s where s.mobile = p_mobile) >= 5 then
    raise exception 'This mobile number cannot register more students. Please contact the academy.' using errcode = '23514';
  end if;
  if (select count(*) from public.students s where s.source = 'online' and s.created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many registrations right now. Please try again after some time.' using errcode = '23514';
  end if;

  insert into public.students (full_name, mobile, gender, date_of_birth, source)
  values (v_name, p_mobile, nullif(p_gender, ''), p_date_of_birth, 'online');
end $$;

revoke all on function public.public_register_student(text, text, text, date) from public;
grant usage on schema public to anon;
grant execute on function public.public_register_student(text, text, text, date) to anon, authenticated;
