-- NAES-OAU Phase 3-7 migration: finance, communication, student portal.
-- Run once in the Supabase SQL Editor, AFTER event-ticketing-update.sql and event-ticketing-phase2.sql.
-- Additive only: creates new naes_* tables and functions. Existing tables/functions are not altered.
--
-- ASSUMPTIONS (checked against how your site code uses the database):
--   my_access() returns a row with role (text) and perms (text[] or jsonb array)
--   registrations(reg_no, phone, full_name, level, email, amount_due)
--   payments(id, reg_no, session, status['pending'|'approved'|'rejected'], amount_due, method, sender_name, created_at, reviewed_at)
--   app_settings(key, value) with key = 'session'
--   naes_events(id, title, event_date, ...) and naes_event_tickets(... amount, payment_status, created_at ...)
-- If anything below errors on a column name, tell me the error and I will adjust it.

BEGIN;

-- ---------- Permission helpers (use your existing my_access()) ----------
CREATE OR REPLACE FUNCTION public.naes_has_perm(p text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (SELECT 1 FROM public.my_access() m WHERE to_jsonb(m.perms) ? p);
$f$;

CREATE OR REPLACE FUNCTION public.naes_my_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT m.role::text FROM public.my_access() m LIMIT 1;
$f$;

CREATE OR REPLACE FUNCTION public.naes_finance_read_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.naes_has_perm('admins') OR public.naes_has_perm('payments_read') OR public.naes_my_role() = 'treasurer';
$f$;

CREATE OR REPLACE FUNCTION public.naes_finance_write_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.naes_has_perm('admins') OR public.naes_my_role() = 'treasurer';
$f$;

CREATE OR REPLACE FUNCTION public.naes_comms_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.naes_has_perm('admins') OR public.naes_my_role() IN ('pro', 'generals', 'socials');
$f$;

-- ---------- Finance tables ----------
CREATE TABLE IF NOT EXISTS public.naes_finance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type text NOT NULL CHECK (entry_type IN ('income', 'expense')),
  category text NOT NULL,
  description text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  event_id uuid REFERENCES public.naes_events(id) ON DELETE SET NULL,
  entry_date date NOT NULL DEFAULT current_date,
  recorded_by uuid DEFAULT auth.uid(),
  voided boolean NOT NULL DEFAULT false,
  void_reason text,
  voided_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS naes_finance_entries_date_idx ON public.naes_finance_entries (entry_date DESC);
CREATE INDEX IF NOT EXISTS naes_finance_entries_event_idx ON public.naes_finance_entries (event_id);

CREATE TABLE IF NOT EXISTS public.naes_finance_reconciliations (
  ref_type text NOT NULL CHECK (ref_type IN ('dues', 'ticket')),
  ref_id text NOT NULL,
  reconciled_by uuid DEFAULT auth.uid(),
  reconciled_at timestamptz NOT NULL DEFAULT now(),
  note text,
  PRIMARY KEY (ref_type, ref_id)
);

-- ---------- Communication + portal tables ----------
CREATE TABLE IF NOT EXISTS public.naes_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 150),
  body text NOT NULL CHECK (char_length(body) BETWEEN 3 AND 2000),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'members', 'event')),
  event_id uuid REFERENCES public.naes_events(id) ON DELETE CASCADE,
  pinned boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  publish_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (audience <> 'event' OR event_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.naes_portal_attempts (
  key text PRIMARY KEY,
  fails integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.naes_finance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.naes_finance_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.naes_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.naes_portal_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.naes_finance_entries, public.naes_finance_reconciliations,
              public.naes_announcements, public.naes_portal_attempts FROM anon, authenticated;

-- ---------- Finance functions ----------
CREATE OR REPLACE FUNCTION public.naes_finance_overview(p_session text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE
  v_session text; v_dues jsonb; v_events jsonb; v_entries jsonb; v_monthly jsonb; v_recon jsonb;
BEGIN
  IF NOT public.naes_finance_read_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_session := coalesce(nullif(trim(p_session), ''),
    (SELECT trim(both '"' from s.value::text) FROM public.app_settings s WHERE s.key = 'session' LIMIT 1));

  SELECT jsonb_build_object(
    'session', v_session,
    'registered', (SELECT count(*) FROM public.registrations),
    'total_due', (SELECT coalesce(sum(amount_due), 0) FROM public.registrations),
    'approved_count', count(*) FILTER (WHERE p.status = 'approved'),
    'approved_amount', coalesce(sum(p.amount_due) FILTER (WHERE p.status = 'approved'), 0),
    'pending_count', count(*) FILTER (WHERE p.status = 'pending'),
    'pending_amount', coalesce(sum(p.amount_due) FILTER (WHERE p.status = 'pending'), 0)
  ) INTO v_dues
  FROM public.payments p JOIN public.registrations r ON r.reg_no = p.reg_no
  WHERE p.session = v_session;

  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_events FROM (
    SELECT e.id AS event_id, e.title, e.event_date,
      coalesce(sum(t.amount) FILTER (WHERE t.payment_status = 'approved'), 0) AS approved_amount,
      count(t.id) FILTER (WHERE t.payment_status = 'approved') AS approved_count,
      coalesce(sum(t.amount) FILTER (WHERE t.payment_status = 'pending'), 0) AS pending_amount,
      (SELECT coalesce(sum(x.amount), 0) FROM public.naes_finance_entries x
        WHERE x.event_id = e.id AND x.entry_type = 'income' AND NOT x.voided) AS other_income,
      (SELECT coalesce(sum(x.amount), 0) FROM public.naes_finance_entries x
        WHERE x.event_id = e.id AND x.entry_type = 'expense' AND NOT x.voided) AS expenses
    FROM public.naes_events e LEFT JOIN public.naes_event_tickets t ON t.event_id = e.id
    GROUP BY e.id ORDER BY e.event_date DESC LIMIT 50
  ) s;

  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_entries FROM (
    SELECT entry_type, category, sum(amount) AS total, count(*) AS n
    FROM public.naes_finance_entries WHERE NOT voided GROUP BY 1, 2 ORDER BY 1, 3 DESC
  ) s;

  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.month), '[]'::jsonb) INTO v_monthly FROM (
    SELECT to_char(u.m, 'YYYY-MM') AS month, sum(u.dues) AS dues, sum(u.events) AS events,
           sum(u.oi) AS other_income, sum(u.ex) AS expenses
    FROM (
      SELECT date_trunc('month', coalesce(p.reviewed_at, p.created_at)) AS m, p.amount_due::numeric AS dues,
             0::numeric AS events, 0::numeric AS oi, 0::numeric AS ex
      FROM public.payments p JOIN public.registrations r ON r.reg_no = p.reg_no WHERE p.status = 'approved'
      UNION ALL
      SELECT date_trunc('month', t.created_at), 0, t.amount::numeric, 0, 0
      FROM public.naes_event_tickets t WHERE t.payment_status = 'approved'
      UNION ALL
      SELECT date_trunc('month', x.entry_date::timestamp), 0, 0,
             CASE WHEN x.entry_type = 'income' THEN x.amount ELSE 0 END,
             CASE WHEN x.entry_type = 'expense' THEN x.amount ELSE 0 END
      FROM public.naes_finance_entries x WHERE NOT x.voided
    ) u
    WHERE u.m >= date_trunc('month', now()) - interval '11 months'
    GROUP BY u.m
  ) s;

  v_recon := jsonb_build_object(
    'dues_unreconciled', (SELECT count(*) FROM public.payments p WHERE p.status = 'approved'
      AND NOT EXISTS (SELECT 1 FROM public.naes_finance_reconciliations c WHERE c.ref_type = 'dues' AND c.ref_id = p.id::text)),
    'tickets_unreconciled', (SELECT count(*) FROM public.naes_event_tickets t WHERE t.payment_status = 'approved' AND t.amount > 0
      AND NOT EXISTS (SELECT 1 FROM public.naes_finance_reconciliations c WHERE c.ref_type = 'ticket' AND c.ref_id = t.id::text))
  );

  RETURN jsonb_build_object('dues', coalesce(v_dues, '{}'::jsonb), 'events', v_events, 'entries', v_entries,
                            'monthly', v_monthly, 'reconciliation', v_recon);
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_finance_list_entries(p_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v jsonb;
BEGIN
  IF NOT public.naes_finance_read_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v FROM (
    SELECT x.id, x.entry_type, x.category, x.description, x.amount, x.entry_date, x.voided, x.void_reason,
           x.event_id, e.title AS event_title, x.created_at
    FROM public.naes_finance_entries x LEFT JOIN public.naes_events e ON e.id = x.event_id
    ORDER BY x.entry_date DESC, x.created_at DESC LIMIT greatest(1, least(coalesce(p_limit, 200), 1000))
  ) s;
  RETURN v;
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_finance_add_entry(
  p_type text, p_category text, p_description text, p_amount numeric, p_event_id uuid DEFAULT NULL, p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.naes_finance_write_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_type NOT IN ('income', 'expense') THEN RETURN jsonb_build_object('ok', false, 'message', 'Choose income or expense.'); END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RETURN jsonb_build_object('ok', false, 'message', 'Enter an amount greater than zero.'); END IF;
  IF length(trim(coalesce(p_category, ''))) < 2 OR length(trim(coalesce(p_description, ''))) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Category and description are required.'); END IF;
  IF p_event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.naes_events WHERE id = p_event_id) THEN
    RETURN jsonb_build_object('ok', false, 'message', 'That event no longer exists.'); END IF;
  INSERT INTO public.naes_finance_entries (entry_type, category, description, amount, event_id, entry_date)
  VALUES (p_type, left(trim(p_category), 60), left(trim(p_description), 300), p_amount, p_event_id, coalesce(p_date, current_date));
  RETURN jsonb_build_object('ok', true, 'message', 'Entry recorded.');
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_finance_void_entry(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.naes_finance_write_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'message', 'Give a reason for voiding.'); END IF;
  UPDATE public.naes_finance_entries SET voided = true, void_reason = left(trim(p_reason), 200), voided_by = auth.uid()
  WHERE id = p_id AND NOT voided;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'message', 'Entry not found or already voided.'); END IF;
  RETURN jsonb_build_object('ok', true, 'message', 'Entry voided. It stays on record for audit.');
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_finance_reconciliation_list(p_kind text, p_open_only boolean DEFAULT true, p_limit integer DEFAULT 300)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v jsonb; v_limit integer := greatest(1, least(coalesce(p_limit, 300), 1000));
BEGIN
  IF NOT public.naes_finance_read_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_kind = 'dues' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v FROM (
      SELECT p.id::text AS ref_id, r.full_name AS name, p.reg_no, p.amount_due AS amount, p.method, p.sender_name,
             coalesce(p.reviewed_at, p.created_at) AS paid_at, (c.ref_id IS NOT NULL) AS reconciled, c.note
      FROM public.payments p JOIN public.registrations r ON r.reg_no = p.reg_no
      LEFT JOIN public.naes_finance_reconciliations c ON c.ref_type = 'dues' AND c.ref_id = p.id::text
      WHERE p.status = 'approved' AND (NOT coalesce(p_open_only, true) OR c.ref_id IS NULL)
      ORDER BY coalesce(p.reviewed_at, p.created_at) DESC LIMIT v_limit) s;
  ELSIF p_kind = 'ticket' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v FROM (
      SELECT t.id::text AS ref_id, t.member_name AS name, t.reg_no, t.amount, 'transfer' AS method, e.title AS sender_name,
             t.created_at AS paid_at, (c.ref_id IS NOT NULL) AS reconciled, c.note
      FROM public.naes_event_tickets t JOIN public.naes_events e ON e.id = t.event_id
      LEFT JOIN public.naes_finance_reconciliations c ON c.ref_type = 'ticket' AND c.ref_id = t.id::text
      WHERE t.payment_status = 'approved' AND t.amount > 0 AND (NOT coalesce(p_open_only, true) OR c.ref_id IS NULL)
      ORDER BY t.created_at DESC LIMIT v_limit) s;
  ELSE
    RAISE EXCEPTION 'INVALID_KIND';
  END IF;
  RETURN v;
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_finance_set_reconciled(p_kind text, p_ref_id text, p_reconciled boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.naes_finance_write_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_kind NOT IN ('dues', 'ticket') THEN RAISE EXCEPTION 'INVALID_KIND'; END IF;
  IF p_kind = 'dues' AND NOT EXISTS (SELECT 1 FROM public.payments WHERE id::text = p_ref_id AND status = 'approved') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Approved dues payment not found.'); END IF;
  IF p_kind = 'ticket' AND NOT EXISTS (SELECT 1 FROM public.naes_event_tickets WHERE id::text = p_ref_id AND payment_status = 'approved') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Approved ticket payment not found.'); END IF;
  IF coalesce(p_reconciled, true) THEN
    INSERT INTO public.naes_finance_reconciliations (ref_type, ref_id, note) VALUES (p_kind, p_ref_id, left(trim(coalesce(p_note, '')), 200))
    ON CONFLICT (ref_type, ref_id) DO UPDATE SET note = EXCLUDED.note, reconciled_by = auth.uid(), reconciled_at = now();
  ELSE
    DELETE FROM public.naes_finance_reconciliations WHERE ref_type = p_kind AND ref_id = p_ref_id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END; $f$;

-- ---------- Announcement functions ----------
CREATE OR REPLACE FUNCTION public.naes_announcement_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v jsonb;
BEGIN
  IF NOT public.naes_comms_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v FROM (
    SELECT a.id, a.title, a.body, a.audience, a.event_id, e.title AS event_title, a.pinned, a.status,
           a.publish_at, a.expires_at, a.created_at
    FROM public.naes_announcements a LEFT JOIN public.naes_events e ON e.id = a.event_id
    ORDER BY (a.status = 'published') DESC, a.created_at DESC LIMIT 200) s;
  RETURN v;
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_announcement_save(
  p_id uuid, p_title text, p_body text, p_audience text, p_event_id uuid, p_pinned boolean, p_status text, p_expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.naes_comms_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_audience NOT IN ('all', 'members', 'event') OR p_status NOT IN ('draft', 'published', 'archived') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Invalid audience or status.'); END IF;
  IF p_audience = 'event' AND p_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Choose the event this update is for.'); END IF;
  IF char_length(trim(coalesce(p_title, ''))) < 3 OR char_length(trim(coalesce(p_body, ''))) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Title and message are required.'); END IF;
  IF p_expires_at IS NOT NULL AND p_expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Expiry must be in the future.'); END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.naes_announcements (title, body, audience, event_id, pinned, status, expires_at)
    VALUES (left(trim(p_title), 150), left(trim(p_body), 2000), p_audience,
            CASE WHEN p_audience = 'event' THEN p_event_id END, coalesce(p_pinned, false), p_status, p_expires_at);
  ELSE
    UPDATE public.naes_announcements SET title = left(trim(p_title), 150), body = left(trim(p_body), 2000),
      audience = p_audience, event_id = CASE WHEN p_audience = 'event' THEN p_event_id END,
      pinned = coalesce(p_pinned, false), status = p_status, expires_at = p_expires_at, updated_at = now()
    WHERE id = p_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'message', 'Announcement not found.'); END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'message', CASE WHEN p_status = 'published' THEN 'Announcement published.' ELSE 'Announcement saved.' END);
END; $f$;

CREATE OR REPLACE FUNCTION public.naes_announcement_set_status(p_id uuid, p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.naes_comms_allowed() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_status NOT IN ('draft', 'published', 'archived') THEN RETURN jsonb_build_object('ok', false, 'message', 'Invalid status.'); END IF;
  UPDATE public.naes_announcements SET status = p_status, updated_at = now(),
    publish_at = CASE WHEN p_status = 'published' THEN now() ELSE publish_at END WHERE id = p_id;
  RETURN jsonb_build_object('ok', FOUND);
END; $f$;

-- Public, read-only: published announcements for everyone, plus any aimed at one event page.
CREATE OR REPLACE FUNCTION public.naes_public_announcements(p_event_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) FROM (
    SELECT a.id, a.title, a.body, a.pinned, a.audience, a.publish_at
    FROM public.naes_announcements a
    WHERE a.status = 'published' AND a.publish_at <= now() AND (a.expires_at IS NULL OR a.expires_at > now())
      AND (a.audience = 'all' OR (a.audience = 'event' AND p_event_id IS NOT NULL AND a.event_id = p_event_id))
    ORDER BY a.pinned DESC, a.publish_at DESC LIMIT 10) s;
$f$;

-- ---------- Student portal (own record only; wrong guesses are rate limited per matric number) ----------
CREATE OR REPLACE FUNCTION public.naes_student_portal(p_reg_no text, p_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE
  v_key text := upper(regexp_replace(coalesce(p_reg_no, ''), '\s+', '', 'g'));
  v_phone text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  v_att public.naes_portal_attempts%rowtype;
  v_reg public.registrations%rowtype;
  v_session text; v_pay jsonb; v_tickets jsonb; v_ann jsonb; v_dues_status text;
BEGIN
  IF v_key = '' OR length(v_phone) <> 10 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Enter your matric number and the WhatsApp number you registered with.');
  END IF;
  SELECT * INTO v_att FROM public.naes_portal_attempts WHERE key = v_key;
  IF FOUND AND v_att.fails >= 5 AND now() - v_att.window_start < interval '15 minutes' THEN
    RAISE EXCEPTION 'TOO_MANY_ATTEMPTS';
  END IF;

  SELECT * INTO v_reg FROM public.registrations
  WHERE upper(regexp_replace(reg_no, '\s+', '', 'g')) = v_key
    AND right(regexp_replace(phone, '\D', '', 'g'), 10) = v_phone LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO public.naes_portal_attempts (key, fails, window_start) VALUES (v_key, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      fails = CASE WHEN now() - naes_portal_attempts.window_start >= interval '15 minutes' THEN 1 ELSE naes_portal_attempts.fails + 1 END,
      window_start = CASE WHEN now() - naes_portal_attempts.window_start >= interval '15 minutes' THEN now() ELSE naes_portal_attempts.window_start END;
    RETURN jsonb_build_object('ok', false, 'message', 'No registration matches those details.');
  END IF;
  DELETE FROM public.naes_portal_attempts WHERE key = v_key;

  v_session := (SELECT trim(both '"' from s.value::text) FROM public.app_settings s WHERE s.key = 'session' LIMIT 1);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'payment_id', p.id, 'session', p.session, 'status', p.status, 'method', p.method,
      'amount', p.amount_due, 'submitted_at', p.created_at, 'reviewed_at', p.reviewed_at
    ) ORDER BY p.created_at DESC), '[]'::jsonb) INTO v_pay
  FROM public.payments p WHERE p.reg_no = v_reg.reg_no;

  SELECT p.status INTO v_dues_status FROM public.payments p WHERE p.reg_no = v_reg.reg_no AND p.session = v_session LIMIT 1;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'ticket_id', t.id, 'event_id', e.id, 'event_title', e.title, 'event_date', e.event_date, 'venue', e.venue,
      'amount', t.amount, 'payment_status', t.payment_status, 'ticket_code', t.ticket_code, 'checked_in_at', t.checked_in_at
    ) ORDER BY e.event_date DESC), '[]'::jsonb) INTO v_tickets
  FROM public.naes_event_tickets t JOIN public.naes_events e ON e.id = t.event_id
  WHERE upper(regexp_replace(t.reg_no, '\s+', '', 'g')) = v_key;

  SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_ann FROM (
    SELECT a.id, a.title, a.body, a.pinned, a.audience, a.publish_at, a.event_id
    FROM public.naes_announcements a
    WHERE a.status = 'published' AND a.publish_at <= now() AND (a.expires_at IS NULL OR a.expires_at > now())
      AND (a.audience IN ('all', 'members')
           OR (a.audience = 'event' AND EXISTS (SELECT 1 FROM public.naes_event_tickets t
                 WHERE t.event_id = a.event_id AND upper(regexp_replace(t.reg_no, '\s+', '', 'g')) = v_key)))
    ORDER BY a.pinned DESC, a.publish_at DESC LIMIT 20) s;

  RETURN jsonb_build_object('ok', true,
    'profile', jsonb_build_object('full_name', v_reg.full_name, 'reg_no', v_reg.reg_no, 'level', v_reg.level,
                                  'email', v_reg.email, 'phone_hint', '•••••' || right(v_phone, 4)),
    'dues', jsonb_build_object('session', v_session, 'amount_due', v_reg.amount_due, 'status', coalesce(v_dues_status, 'unpaid')),
    'payments', v_pay, 'tickets', v_tickets, 'announcements', v_ann);
END; $f$;

-- ---------- Grants ----------
REVOKE ALL ON FUNCTION public.naes_has_perm(text), public.naes_my_role(), public.naes_finance_read_allowed(),
  public.naes_finance_write_allowed(), public.naes_comms_allowed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.naes_finance_overview(text), public.naes_finance_list_entries(integer),
  public.naes_finance_add_entry(text, text, text, numeric, uuid, date), public.naes_finance_void_entry(uuid, text),
  public.naes_finance_reconciliation_list(text, boolean, integer), public.naes_finance_set_reconciled(text, text, boolean, text),
  public.naes_announcement_list(), public.naes_announcement_save(uuid, text, text, text, uuid, boolean, text, timestamptz),
  public.naes_announcement_set_status(uuid, text), public.naes_public_announcements(uuid),
  public.naes_student_portal(text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.naes_finance_overview(text), public.naes_finance_list_entries(integer),
  public.naes_finance_add_entry(text, text, text, numeric, uuid, date), public.naes_finance_void_entry(uuid, text),
  public.naes_finance_reconciliation_list(text, boolean, integer), public.naes_finance_set_reconciled(text, text, boolean, text),
  public.naes_announcement_list(), public.naes_announcement_save(uuid, text, text, text, uuid, boolean, text, timestamptz),
  public.naes_announcement_set_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.naes_public_announcements(uuid), public.naes_student_portal(text, text) TO anon, authenticated;

COMMIT;
