-- NAES-OAU Event Ticketing - Phase 2
-- Run AFTER event-ticketing-update.sql. Safe to re-run.
-- Adds: (1) reviewer payment history, (2) check-in that names the attendee and rejects
-- tickets for a different event. Existing functions are not changed.

BEGIN;

-- 1. Full payment history for an event, for its appointed reviewer or an event administrator.
--    Ticket codes are deliberately NOT returned: reviewers decide payments, they do not check people in.
CREATE OR REPLACE FUNCTION public.naes_event_payment_history(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
  IF p_event_id IS NULL OR NOT public.naes_event_payment_reviewer_allowed(p_event_id) THEN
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
    'has_ticket', (t.ticket_code IS NOT NULL),
    'checked_in_at', t.checked_in_at,
    'created_at', t.created_at
  ) ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM public.naes_event_tickets t
  JOIN public.naes_events e ON e.id = t.event_id
  WHERE t.event_id = p_event_id;
  RETURN v_result;
END;
$function$;

-- 2. Check-in that returns who was admitted, and refuses tickets from another event.
CREATE OR REPLACE FUNCTION public.naes_event_checkin_details(p_ticket_code text, p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ticket public.naes_event_tickets%rowtype;
  v_title text;
BEGIN
  IF NOT public.naes_event_admin_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF trim(coalesce(p_ticket_code, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EMPTY', 'message', 'Enter or scan a ticket code.');
  END IF;

  SELECT * INTO v_ticket
  FROM public.naes_event_tickets
  WHERE ticket_code = trim(p_ticket_code)
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Ticket code not recognised.');
  END IF;

  SELECT title INTO v_title FROM public.naes_events WHERE id = v_ticket.event_id;

  IF p_event_id IS NOT NULL AND v_ticket.event_id <> p_event_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WRONG_EVENT',
      'message', 'This ticket is for a different event: ' || coalesce(v_title, 'unknown event') || '.',
      'member_name', v_ticket.member_name);
  END IF;
  IF v_ticket.payment_status NOT IN ('free', 'approved') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_PAID',
      'message', 'This ticket is not valid (payment status: ' || v_ticket.payment_status || ').',
      'member_name', v_ticket.member_name);
  END IF;
  IF v_ticket.checked_in_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_IN',
      'message', v_ticket.member_name || ' was already checked in.',
      'member_name', v_ticket.member_name, 'checked_in_at', v_ticket.checked_in_at);
  END IF;

  UPDATE public.naes_event_tickets SET checked_in_at = now() WHERE id = v_ticket.id;

  RETURN jsonb_build_object('ok', true, 'code', 'CHECKED_IN',
    'message', 'Checked in: ' || v_ticket.member_name,
    'member_name', v_ticket.member_name,
    'reg_no', v_ticket.reg_no,
    'is_member', v_ticket.is_member,
    'event_title', v_title);
END;
$function$;

REVOKE ALL ON FUNCTION public.naes_event_payment_history(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_event_checkin_details(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_payment_history(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_event_checkin_details(text, uuid) TO authenticated;

COMMIT;
