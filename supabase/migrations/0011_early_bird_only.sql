-- 0011_early_bird_only.sql
-- While the Early Bird offer is open, students see ONLY Early Bird plans. When it is switched off, or the seats are
-- full, they see only the normal plans. If no plan is marked Early Bird, the offer counts as closed. Run after 0010.
-- Safe to run more than once.

set search_path = public, extensions;

create or replace function public._public_plans() returns setof public.membership_plans
language sql stable security definer set search_path = public, pg_temp as $$
  with listed as (select * from public.membership_plans where is_active and btrim(age_group) <> '' and price > 0),
       offer as (select s.early_bird_on and public._early_bird_used() < s.early_bird_limit
                        and exists (select 1 from listed where is_early_bird) as open
                   from public.academy_settings s where s.id)
  select l.* from listed l cross join offer o where l.is_early_bird = o.open
$$;
revoke all on function public._public_plans() from public, anon, authenticated;
