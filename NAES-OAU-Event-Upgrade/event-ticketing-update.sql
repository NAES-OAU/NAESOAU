-- NAES-OAU Event Tickets: guest registration + event-specific payment reviewers
-- Run this entire script in the Supabase SQL Editor.
-- Existing membership/dues tables and dues permissions are not changed.

BEGIN;

-- 1. Extend ticket records to distinguish members from guests and retain an optional email.
ALTER TABLE public.naes_event_tickets
  ADD COLUMN IF NOT EXISTS is_member boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS contact_email text;

-- 2. Event-specific reviewer appointments. An appointment grants access only to that event.
CREATE TABLE IF NOT EXISTS public.naes_event_payment_reviewers (
  event_id uuid NOT NULL REFERENCES public.naes_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.admins(user_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
ALTER TABLE public.naes_event_payment_reviewers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.naes_event_payment_reviewers FROM anon, authenticated;

-- Existing role permissions are left intact. The event-scoped helper below
-- requires an explicit appointment even for Socials/Treasurer reviewer roles.

-- 3. Helper: only an event administrator or the executive appointed to this event can review it.
CREATE OR REPLACE FUNCTION public.naes_event_payment_reviewer_allowed(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.naes_event_admin_allowed()
    OR EXISTS (
      SELECT 1
      FROM public.naes_event_payment_reviewers r
      JOIN public.admins a ON a.user_id = r.user_id AND a.active = true
      WHERE r.event_id = p_event_id
        AND r.user_id = auth.uid()
        AND r.active = true
    );
$function$;

-- Keep any legacy no-argument caller appointment-based too; it no longer trusts a global role flag.
CREATE OR REPLACE FUNCTION public.naes_event_payment_reviewer_allowed()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.naes_event_admin_allowed()
    OR EXISTS (
      SELECT 1 FROM public.naes_event_payment_reviewers r
      JOIN public.admins a ON a.user_id = r.user_id AND a.active = true
      WHERE r.user_id = auth.uid() AND r.active = true
    );
$function$;

-- 4. Admin-only list of active executive accounts and their assignment for a selected event.
DROP FUNCTION IF EXISTS public.naes_event_list_payment_reviewers(uuid);
CREATE FUNCTION public.naes_event_list_payment_reviewers(p_event_id uuid)
RETURNS TABLE(user_id uuid, email text, role text, active boolean, assigned boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.naes_event_admin_allowed() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.naes_events e WHERE e.id = p_event_id) THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND';
  END IF;
  RETURN QUERY
  SELECT a.user_id,
         COALESCE(u.email::text, a.email),
         a.role,
         a.active,
         EXISTS (
           SELECT 1 FROM public.naes_event_payment_reviewers r
           WHERE r.event_id = p_event_id AND r.user_id = a.user_id AND r.active
         ) AS assigned
  FROM public.admins a
  LEFT JOIN auth.users u ON u.id = a.user_id
  ORDER BY a.active DESC, a.role, COALESCE(u.email::text, a.email);
END;
$function$;

-- 5. Admin-only appointment and removal actions.
CREATE OR REPLACE FUNCTION public.naes_event_assign_payment_reviewer(p_event_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.naes_event_admin_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.naes_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admins WHERE user_id = p_user_id AND active = true) THEN
    RAISE EXCEPTION 'EXECUTIVE_NOT_ACTIVE';
  END IF;
  INSERT INTO public.naes_event_payment_reviewers(event_id, user_id, assigned_by, active)
  VALUES (p_event_id, p_user_id, auth.uid(), true)
  ON CONFLICT (event_id, user_id)
  DO UPDATE SET assigned_by = EXCLUDED.assigned_by, active = true, created_at = now();
  RETURN jsonb_build_object('ok', true, 'message', 'Payment reviewer appointed for this event.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.naes_event_unassign_payment_reviewer(p_event_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.naes_event_admin_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  UPDATE public.naes_event_payment_reviewers
  SET active = false
  WHERE event_id = p_event_id AND user_id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'message', 'Reviewer appointment removed.');
END;
$function$;

-- 6. List only events assigned to the signed-in executive.
CREATE OR REPLACE FUNCTION public.naes_event_my_assigned_events()
RETURNS TABLE(event_id uuid, title text, event_date text, venue text, ticket_price numeric, pending_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT e.id, e.title, e.event_date::text, e.venue, e.ticket_price::numeric,
         (SELECT count(*) FROM public.naes_event_tickets t
          WHERE t.event_id = e.id AND t.payment_status = 'pending'
            AND t.receipt_path IS NOT NULL AND trim(t.receipt_path) <> '') AS pending_count
  FROM public.naes_event_payment_reviewers r
  JOIN public.admins a ON a.user_id = r.user_id AND a.active = true
  JOIN public.naes_events e ON e.id = r.event_id
  WHERE r.user_id = auth.uid() AND r.active = true
  ORDER BY e.event_date DESC;
$function$;

-- 7. Replace the global payment queue with an event-scoped queue.
DROP FUNCTION IF EXISTS public.naes_event_payment_queue();
DROP FUNCTION IF EXISTS public.naes_event_payment_queue(uuid);
CREATE FUNCTION public.naes_event_payment_queue(p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
  IF p_event_id IS NOT NULL AND NOT public.naes_event_payment_reviewer_allowed(p_event_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_event_id IS NULL AND NOT public.naes_event_admin_allowed()
     AND NOT EXISTS (
       SELECT 1 FROM public.naes_event_payment_reviewers r
       JOIN public.admins a ON a.user_id = r.user_id AND a.active = true
       WHERE r.user_id = auth.uid() AND r.active = true
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ticket_id', t.id,
    'event_id', t.event_id,
    'event_title', e.title,
    'member_name', t.member_name,
    'reg_no', t.reg_no,
    'phone', t.phone,
    'contact_email', t.contact_email,
    'is_member', t.is_member,
    'amount', t.amount,
    'payment_status', t.payment_status,
    'receipt_path', t.receipt_path,
    'ticket_code', t.ticket_code,
    'checked_in_at', t.checked_in_at,
    'created_at', t.created_at
  ) ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM public.naes_event_tickets t
  JOIN public.naes_events e ON e.id = t.event_id
  WHERE t.payment_status = 'pending'
    AND t.receipt_path IS NOT NULL
    AND trim(t.receipt_path) <> ''
    AND (p_event_id IS NULL OR t.event_id = p_event_id)
    AND public.naes_event_payment_reviewer_allowed(t.event_id);
  RETURN v_result;
END;
$function$;

-- 8. Payment review is allowed only to the event admin or that event's appointed reviewer.
CREATE OR REPLACE FUNCTION public.naes_event_review_payment(p_ticket_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ticket public.naes_event_tickets%rowtype;
BEGIN
  IF p_approve IS NULL THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  SELECT * INTO v_ticket
  FROM public.naes_event_tickets
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Ticket not found.');
  END IF;
  IF NOT public.naes_event_payment_reviewer_allowed(v_ticket.event_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_ticket.payment_status <> 'pending'
     OR v_ticket.receipt_path IS NULL
     OR trim(v_ticket.receipt_path) = '' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Ticket is not awaiting review or has no receipt.');
  END IF;
  UPDATE public.naes_event_tickets
  SET payment_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      ticket_code = CASE WHEN p_approve THEN gen_random_uuid()::text ELSE NULL END
  WHERE id = p_ticket_id;
  RETURN jsonb_build_object(
    'ok', true,
    'message', CASE WHEN p_approve THEN 'Payment approved. Ticket issued.' ELSE 'Payment rejected.' END
  );
END;
$function$;

-- 9. Allow non-members and members to reserve tickets. A member is recognised when
-- their optional matric number AND phone match registrations; everyone else is a guest.
DROP FUNCTION IF EXISTS public.naes_event_register(uuid, text, text);
DROP FUNCTION IF EXISTS public.naes_event_register(uuid, text, text, text, text);
CREATE FUNCTION public.naes_event_register(
  p_event_id uuid,
  p_full_name text,
  p_reg_no text,
  p_phone text,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_event public.naes_events%rowtype;
  v_member public.registrations%rowtype;
  v_ticket public.naes_event_tickets%rowtype;
  v_reg text;
  v_phone text;
  v_name text;
  v_is_member boolean := false;
  v_lookup text;
  v_count integer;
BEGIN
  v_name := trim(coalesce(p_full_name, ''));
  v_phone := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  IF length(v_name) < 2 OR length(v_phone) <> 10 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Enter your full name and a valid phone number.');
  END IF;

  v_reg := upper(regexp_replace(coalesce(p_reg_no, ''), '\s+', '', 'g'));
  IF v_reg <> '' THEN
    SELECT * INTO v_member
    FROM public.registrations
    WHERE upper(regexp_replace(reg_no, '\s+', '', 'g')) = v_reg
      AND right(regexp_replace(phone, '\D', '', 'g'), 10) = v_phone
    LIMIT 1;
    IF FOUND THEN
      v_is_member := true;
      v_name := v_member.full_name;
      v_reg := v_member.reg_no;
    END IF;
  END IF;

  IF NOT v_is_member THEN
    v_reg := 'GUEST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  END IF;
  v_lookup := v_reg;

  SELECT * INTO v_event
  FROM public.naes_events
  WHERE id = p_event_id AND status = 'published'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This event is unavailable for registration.');
  END IF;
  IF v_event.registration_deadline IS NOT NULL AND now() > v_event.registration_deadline THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Registration for this event has closed.');
  END IF;
  IF v_event.event_date <= now() THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Registration for this event is closed.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.naes_event_tickets WHERE event_id = p_event_id AND reg_no = v_reg) THEN
    RETURN jsonb_build_object('ok', false, 'message', 'A ticket reservation already exists for these details.');
  END IF;
  IF v_event.ticket_limit IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM public.naes_event_tickets
    WHERE event_id = p_event_id AND payment_status IN ('free', 'pending', 'approved');
    IF v_count >= v_event.ticket_limit THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Tickets for this event are sold out.');
    END IF;
  END IF;

  INSERT INTO public.naes_event_tickets (
    event_id, reg_no, member_name, phone, amount, payment_status,
    ticket_code, is_member, contact_email
  ) VALUES (
    p_event_id, v_reg, v_name, trim(p_phone), v_event.ticket_price,
    CASE WHEN v_event.ticket_price = 0 THEN 'free' ELSE 'pending' END,
    CASE WHEN v_event.ticket_price = 0 THEN gen_random_uuid()::text ELSE NULL END,
    v_is_member, NULLIF(trim(coalesce(p_email, '')), '')
  ) RETURNING * INTO v_ticket;

  RETURN jsonb_build_object(
    'ok', true,
    'message', CASE WHEN v_event.ticket_price = 0
      THEN 'Registration successful. Your ticket is ready.'
      ELSE 'Reservation created. Transfer the ticket fee and upload your receipt for approval.' END,
    'ticket_id', v_ticket.id,
    'ticket_code', v_ticket.ticket_code,
    'payment_status', v_ticket.payment_status,
    'event_title', v_event.title,
    'member_name', v_ticket.member_name,
    'is_member', v_is_member,
    'lookup_code', v_lookup
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'message', 'A ticket reservation already exists for these details.');
END;
$function$;

-- 10. Ticket retrieval now accepts either a member matric number or the guest booking code.
CREATE OR REPLACE FUNCTION public.naes_event_my_tickets(p_reg_no text, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_lookup text;
  v_phone text;
  v_result jsonb;
BEGIN
  v_lookup := upper(regexp_replace(coalesce(p_reg_no, ''), '\s+', '', 'g'));
  v_phone := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  IF v_lookup = '' OR length(v_phone) <> 10 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Enter a valid matric number or guest booking code and phone number.', 'tickets', '[]'::jsonb);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ticket_id', t.id,
    'event_id', e.id,
    'event_title', e.title,
    'event_date', e.event_date,
    'venue', e.venue,
    'member_name', t.member_name,
    'is_member', t.is_member,
    'amount', t.amount,
    'payment_status', t.payment_status,
    'ticket_code', t.ticket_code,
    'checked_in_at', t.checked_in_at
  ) ORDER BY e.event_date DESC), '[]'::jsonb)
  INTO v_result
  FROM public.naes_event_tickets t
  JOIN public.naes_events e ON e.id = t.event_id
  WHERE upper(regexp_replace(t.reg_no, '\s+', '', 'g')) = v_lookup
    AND right(regexp_replace(t.phone, '\D', '', 'g'), 10) = v_phone;
  RETURN jsonb_build_object('ok', true, 'tickets', v_result);
END;
$function$;

-- 11. Receipt attachment compares normalised phone and accepts guest booking codes.
CREATE OR REPLACE FUNCTION public.naes_event_attach_receipt(
  p_ticket_id uuid, p_reg_no text, p_phone text, p_receipt_path text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage'
AS $function$
DECLARE v_ticket public.naes_event_tickets%rowtype;
BEGIN
  SELECT * INTO v_ticket
  FROM public.naes_event_tickets
  WHERE id = p_ticket_id
    AND upper(regexp_replace(reg_no, '\s+', '', 'g')) = upper(regexp_replace(trim(coalesce(p_reg_no, '')), '\s+', '', 'g'))
    AND right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    AND payment_status = 'pending'
    AND amount > 0
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket or contact details could not be verified.'; END IF;
  IF split_part(p_receipt_path, '/', 1) <> p_ticket_id::text
     OR split_part(p_receipt_path, '/', 2) = ''
     OR position('..' IN p_receipt_path) > 0 THEN
    RAISE EXCEPTION 'Invalid receipt file path.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'event-payment-proofs' AND name = p_receipt_path
  ) THEN RAISE EXCEPTION 'Uploaded receipt file was not found.'; END IF;
  UPDATE public.naes_event_tickets SET receipt_path = p_receipt_path WHERE id = p_ticket_id;
  RETURN 'Receipt uploaded. Awaiting executive verification.';
END;
$function$;

-- 12. Restrict private receipt reads to admins and executives assigned to the ticket's event.
-- The security-definer helper resolves the ticket UUID from the private object path,
-- so the storage policy does not depend on direct SELECT access to ticket rows.
CREATE OR REPLACE FUNCTION public.naes_event_receipt_read_allowed(p_object_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.naes_event_tickets t
    WHERE t.id::text = split_part(p_object_name, '/', 1)
      AND public.naes_event_payment_reviewer_allowed(t.event_id)
  );
$function$;

DO $block$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd = 'SELECT'
      AND coalesce(qual, '') ILIKE '%event-payment-proofs%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', p.policyname);
  END LOOP;
END;
$block$;
DROP POLICY IF EXISTS "event payment receipt reads are event-scoped" ON storage.objects;
CREATE POLICY "event payment receipt reads are event-scoped"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'event-payment-proofs'
  AND public.naes_event_receipt_read_allowed(name)
);

-- 13. Explicit function privileges. Internal helpers and reviewer controls are not public RPCs.
REVOKE ALL ON FUNCTION public.naes_event_payment_reviewer_allowed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_payment_reviewer_allowed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_list_payment_reviewers(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_assign_payment_reviewer(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_unassign_payment_reviewer(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_my_assigned_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_payment_queue(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_review_payment(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_receipt_read_allowed(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_register(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_my_tickets(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_attach_receipt(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- 14. Grants for the authenticated portal and public ticket-holder actions.
GRANT EXECUTE ON FUNCTION public.naes_event_list_payment_reviewers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_assign_payment_reviewer(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_unassign_payment_reviewer(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_my_assigned_events() TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_payment_queue(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_review_payment(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_receipt_read_allowed(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_register(uuid, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_my_tickets(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_attach_receipt(uuid, text, text, text) TO anon, authenticated;

COMMIT;

-- After running this script, upload the new student and executive event files.
-- Test with one member and one non-member guest, then assign an active executive
-- to a test event and verify they cannot see any other event's payment queue.
