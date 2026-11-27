-- 0007_corrections_and_trash.sql
-- 1. Correct a payment / membership after it was created (every change is audited with before + after + a reason).
-- 2. "Delete" a student = move to a 30-day trash. Restorable. After 30 days personal details are removed permanently,
--    while that student's money records stay in the books (so reports and the Excel sheet never mismatch).
-- Safe to run whether or not 0001-0006 were applied before (create or replace / if not exists).

set search_path = public, extensions;

-- =====================================================================
-- Students: trash
-- =====================================================================
alter table public.students drop constraint if exists students_status_check;
alter table public.students add constraint students_status_check check (status in ('active', 'archived', 'deleted', 'purged'));
alter table public.students add column if not exists deleted_at timestamptz;
alter table public.students drop constraint if exists students_deleted_stamp;
alter table public.students add constraint students_deleted_stamp check (status = 'purged' or ((status = 'deleted') = (deleted_at is not null)));
create index if not exists students_deleted_idx on public.students (deleted_at) where status = 'deleted';

create or replace function public.delete_student(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.students;
begin
  perform public.require_admin();
  select * into v from public.students where id = p_student_id for update;
  if not found then raise exception 'Student not found.' using errcode = '23503'; end if;
  if v.status in ('deleted', 'purged') then raise exception 'This student is already deleted.' using errcode = '23514'; end if;
  update public.students set status = 'deleted', deleted_at = now() where id = p_student_id;
  return jsonb_build_object('student_id', p_student_id, 'purge_after', now() + interval '30 days');
end $$;

create or replace function public.restore_student(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.students;
begin
  perform public.require_admin();
  select * into v from public.students where id = p_student_id for update;
  if not found then raise exception 'Student not found.' using errcode = '23503'; end if;
  if v.status = 'purged' then raise exception 'This student was permanently deleted and cannot be restored.' using errcode = '23514'; end if;
  if v.status <> 'deleted' then raise exception 'This student is not deleted.' using errcode = '23514'; end if;
  update public.students set status = 'active', deleted_at = null where id = p_student_id;
  return jsonb_build_object('student_id', p_student_id);
end $$;

-- After 30 days in the trash:
--   no memberships  -> the row is removed completely
--   has memberships -> personal details are erased, the row stays as "Deleted student XXXX" so payments/reports still add up
create or replace function public._purge_deleted_students() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n_removed int; n_anonymised int;
begin
  with gone as (
    delete from public.students s
     where s.status = 'deleted' and s.deleted_at < now() - interval '30 days'
       and not exists (select 1 from public.memberships m where m.student_id = s.id)
    returning 1)
  select count(*) into n_removed from gone;
  with anon as (
    update public.students
       set status = 'purged', full_name = 'Deleted student ' || upper(left(id::text, 4)), mobile = '9000000000', gender = null, date_of_birth = null
     where status = 'deleted' and deleted_at < now() - interval '30 days'
    returning 1)
  select count(*) into n_anonymised from anon;
  return jsonb_build_object('removed', n_removed, 'anonymised', n_anonymised);
end $$;

-- called by the app after the admin signs in (works even without pg_cron)
create or replace function public.purge_deleted_students() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return public._purge_deleted_students();
end $$;

-- optional daily schedule at 03:00 India time (needs the pg_cron extension; skipped quietly if it is not available)
do $$
begin
  create extension if not exists pg_cron with schema extensions;
  perform cron.schedule('purge-deleted-students', '30 21 * * *', 'select public._purge_deleted_students()');
exception when others then
  raise notice 'pg_cron is not available (%). The app purges old deleted students when the admin signs in instead.', sqlerrm;
end $$;

-- =====================================================================
-- Payments: audited correction (amount / method / reference / date)
-- =====================================================================
alter table public.payments add column if not exists correction_reason text not null default '';
alter table public.payments add column if not exists corrected_at timestamptz;

create or replace function public.payments_guard_update() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- (a) completed -> refunded; nothing else may change
  if old.status = 'completed' and new.status = 'refunded'
     and (new.id, new.receipt_number, new.membership_id, new.arena_booking_id, new.amount, new.payment_method,
          new.reference_number, new.payment_date, new.created_by, new.gateway_txn_id)
         is not distinct from
         (old.id, old.receipt_number, old.membership_id, old.arena_booking_id, old.amount, old.payment_method,
          old.reference_number, old.payment_date, old.created_by, old.gateway_txn_id) then
    new.refunded_at := coalesce(new.refunded_at, now());
    return new;
  end if;
  -- (b) a correction made through correct_payment(): only amount, method, reference, date and the reason may change
  if current_setting('app.payment_correction', true) = 'on' and old.status = 'completed' and new.status = 'completed'
     and (new.id, new.receipt_number, new.membership_id, new.arena_booking_id, new.created_by, new.gateway_txn_id, new.refunded_at, new.refund_reason)
         is not distinct from
         (old.id, old.receipt_number, old.membership_id, old.arena_booking_id, old.created_by, old.gateway_txn_id, old.refunded_at, old.refund_reason) then
    return new;
  end if;
  raise exception 'Payments cannot be edited directly. Use "Correct payment" (recorded in the audit log) or mark it refunded.' using errcode = '23514';
end $$;

create or replace function public.correct_payment(
  p_payment_id uuid, p_amount numeric, p_method text, p_reference text default '', p_date date default null, p_reason text default ''
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.payments; v_total numeric; v_other numeric; v_bstatus text;
begin
  perform public.require_admin();
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Write a short reason for the correction.' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount greater than zero.' using errcode = '22023'; end if;
  if p_method is null or p_method not in ('upi', 'cash', 'bank_transfer', 'card') then raise exception 'Choose a payment method.' using errcode = '22023'; end if;
  if p_date is not null and p_date > public.ist_today() then raise exception 'The payment date cannot be in the future.' using errcode = '22023'; end if;

  select * into v from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found.' using errcode = '23503'; end if;
  if v.status <> 'completed' then raise exception 'Only a completed payment can be corrected. Refunded payments are final.' using errcode = '23514'; end if;

  -- lock the parent and make sure the corrected amount still fits the balance
  if v.membership_id is not null then
    select m.price into v_total from public.memberships m where m.id = v.membership_id for update;
    select coalesce(sum(p.amount), 0) into v_other from public.payments p where p.membership_id = v.membership_id and p.status = 'completed' and p.id <> v.id;
    if v_other + p_amount > v_total then
      raise exception 'Amount is more than the balance due (INR %).', to_char(v_total - v_other, 'FM999999990.00') using errcode = '23514';
    end if;
  else
    select b.total_amount, b.status into v_total, v_bstatus from public.arena_bookings b where b.id = v.arena_booking_id for update;
    if v_bstatus <> 'cancelled' then
      select coalesce(sum(p.amount), 0) into v_other from public.payments p where p.arena_booking_id = v.arena_booking_id and p.status = 'completed' and p.id <> v.id;
      if v_other + p_amount > v_total then
        raise exception 'Amount is more than the balance due (INR %).', to_char(v_total - v_other, 'FM999999990.00') using errcode = '23514';
      end if;
    end if;
  end if;

  perform set_config('app.payment_correction', 'on', true);          -- transaction-local; only this function sets it
  update public.payments
     set amount = p_amount, payment_method = p_method, reference_number = coalesce(p_reference, ''),
         payment_date = case when p_date is null then payment_date
                        else ((p_date::timestamp + (payment_date at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata') end,
         correction_reason = btrim(p_reason), corrected_at = now()
   where id = v.id;
  perform set_config('app.payment_correction', 'off', true);
  return jsonb_build_object('payment_id', v.id);
end $$;

-- =====================================================================
-- Memberships: audited correction (plan / start date)
-- =====================================================================
create or replace function public.correct_membership(p_membership_id uuid, p_plan_id uuid, p_start_date date, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.memberships; v_plan public.membership_plans; v_paid numeric; v_name text; v_months smallint; v_price numeric;
begin
  perform public.require_admin();
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Write a short reason for the correction.' using errcode = '22023'; end if;
  if p_start_date is null then raise exception 'Pick a start date.' using errcode = '22023'; end if;
  select * into v from public.memberships where id = p_membership_id for update;
  if not found then raise exception 'Membership not found.' using errcode = '23503'; end if;

  if p_plan_id is not null and p_plan_id is distinct from v.plan_id then
    select * into v_plan from public.membership_plans where id = p_plan_id and is_active;
    if not found then raise exception 'That plan is not available.' using errcode = '23503'; end if;
    v_name := v_plan.name; v_months := v_plan.duration_months; v_price := v_plan.price;
  else                                                   -- same plan: keep the original price/duration snapshot
    v_name := v.plan_name; v_months := v.duration_months; v_price := v.price;
  end if;

  select coalesce(sum(p.amount), 0) into v_paid from public.payments p where p.membership_id = v.id and p.status = 'completed';
  if v_paid > v_price then
    raise exception 'Already paid INR % is more than the new price INR %. Correct the payment first.',
      to_char(v_paid, 'FM999999990.00'), to_char(v_price, 'FM999999990.00') using errcode = '23514';
  end if;

  update public.memberships
     set plan_id = coalesce(p_plan_id, plan_id), plan_name = v_name, duration_months = v_months, price = v_price, start_date = p_start_date,
         end_date = (p_start_date + make_interval(months => v_months))::date - 1,
         notes = btrim(notes || case when notes = '' then '' else ' | ' end || 'Corrected: ' || btrim(p_reason))
   where id = v.id;
  return jsonb_build_object('membership_id', v.id);
end $$;

-- =====================================================================
-- privileges
-- =====================================================================
revoke all on function public.payments_guard_update(), public._purge_deleted_students() from public, anon, authenticated;
revoke all on function
  public.delete_student(uuid), public.restore_student(uuid), public.purge_deleted_students(),
  public.correct_payment(uuid, numeric, text, text, date, text), public.correct_membership(uuid, uuid, date, text)
from public, anon;
grant execute on function
  public.delete_student(uuid), public.restore_student(uuid), public.purge_deleted_students(),
  public.correct_payment(uuid, numeric, text, text, date, text), public.correct_membership(uuid, uuid, date, text)
to authenticated;
