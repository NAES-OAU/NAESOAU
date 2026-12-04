-- NAES-OAU Treasurer portal migration. Run in the Supabase SQL Editor.
-- PART 1 is additive and safe to run first. Deploy treasurer.html, treasurer.js
-- and the new admin.js, test, and only then run PART 2.

-- ===== PART 1: new functions =====
create or replace function public.treasurer_payments()
returns table(id uuid, full_name text, reg_no text, level text, amount_due integer,
              method text, status text, created_at timestamptz, reviewed_at timestamptz,
              reviewed_by text, receipt_path text)
language sql stable security definer set search_path = public as $$
  select p.id, r.full_name, p.reg_no, r.level, p.amount_due, p.method, p.status,
         p.created_at, p.reviewed_at, p.reviewed_by, p.receipt_path
  from public.payments p
  left join public.registrations r on r.reg_no = p.reg_no
  where public.has_perm('payments_read')
    and p.session = coalesce((select value from public.app_settings where key = 'session'), '')
  order by p.created_at desc;
$$;

create or replace function public.review_payment(p_id uuid, p_decision text)
returns table(pay_id uuid, new_status text, by_email text, at_time timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('payments_write') then raise exception 'FORBIDDEN'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'BAD_DECISION'; end if;
  return query
    update public.payments p set status = p_decision
     where p.id = p_id and p.status = 'pending'
    returning p.id, p.status, p.reviewed_by, p.reviewed_at;   -- stamp_review fills reviewer + date
  if not found then raise exception 'NOT_PENDING'; end if;
end $$;

create or replace function public.record_cash_payment(p_reg_no text, p_confirm boolean default false)
returns table(out_name text, out_reg text, out_level text, out_amount integer, out_recorded boolean)
language plpgsql security definer set search_path = public as $$
declare r public.registrations%rowtype;
begin
  if not public.has_perm('payments_write') then raise exception 'FORBIDDEN'; end if;
  select * into r from public.registrations x where x.reg_no = upper(trim(p_reg_no));
  if not found then raise exception 'REG_NOT_FOUND'; end if;
  if p_confirm then
    insert into public.payments(reg_no, method, status) values (r.reg_no, 'cash', 'approved');
  end if;
  return query select r.full_name, r.reg_no, r.level, r.amount_due, p_confirm;
end $$;

revoke all on function public.treasurer_payments() from public, anon;
revoke all on function public.review_payment(uuid, text) from public, anon;
revoke all on function public.record_cash_payment(text, boolean) from public, anon;
grant execute on function public.treasurer_payments() to authenticated;
grant execute on function public.review_payment(uuid, text) to authenticated;
grant execute on function public.record_cash_payment(text, boolean) to authenticated;

-- ===== PART 2: lock down (run after the new files are live and tested) =====
begin;
-- Any active admin could read, add and update every payment. Permissions now decide.
drop policy if exists "admins add payments"    on public.payments;
drop policy if exists "admins read payments"   on public.payments;
drop policy if exists "admins review payments" on public.payments;
-- Status changes now go only through review_payment (pending rows only, reviewer stamped).
drop policy if exists role_pay_update on public.payments;
revoke update, delete on public.payments from anon;
-- Treasurer no longer needs member contact details.
update public.role_access set perms = array['event_payments_review','payments_read','payments_write']
 where role = 'treasurer';
commit;

-- ===== ROLLBACK for Part 2 (only if something breaks) =====
-- create policy "admins add payments"    on public.payments for insert with check (is_admin());
-- create policy "admins read payments"   on public.payments for select using (is_admin());
-- create policy "admins review payments" on public.payments for update using (is_admin()) with check (is_admin());
-- create policy role_pay_update on public.payments for update
--   using ((select has_perm('payments_write'))) with check ((select has_perm('payments_write')));
-- update public.role_access set perms = array['event_payments_review','payments_read','payments_write','students_read'] where role='treasurer';
