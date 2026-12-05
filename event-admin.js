/* NAES-OAU Event & Ticket Management
   Admins manage events and appoint event-specific reviewers.
   Appointed reviewers can only view and decide receipts for their assigned events.
*/
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const show = (id, yes) => { const el = $(id); if (el) el.classList.toggle("hidden", !yes); };
  let selectedEvent = null;
  let events = [];
  let tickets = [];
  let editingId = null;
  let scanner = null;
  let scanRunning = false;
  let access = { role: "", perms: [], isAdmin: false, isReviewer: false };
  let assignedEvents = [];
  let historyAvailable = true;
  let keepScanning = false;

  const money = n => "₦" + Number(n || 0).toLocaleString("en-NG");
  const msg = (id, text, kind = "") => { const el = $(id); if (el) { el.textContent = text || ""; el.className = "msg" + (kind ? " " + kind : ""); } };
  const safe = value => String(value ?? "");
  const dateText = value => value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const localInput = value => { if (!value) return ""; const d = new Date(value); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
  const errorText = error => String(error?.message || error || "Something went wrong.");
  const safeError = error => {
    const value = errorText(error);
    if (/row-level security|permission denied|42501|FORBIDDEN/i.test(value)) return "This action is not permitted. Check the event-ticketing SQL and your event assignment.";
    return value;
  };
  const setBusy = (id, busy, label) => {
    const button = $(id);
    if (!button) return;
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? label : button.dataset.label;
  };
  function addText(parent, tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = safe(text);
    if (className) element.className = className;
    parent.appendChild(element);
    return element;
  }
  function asArray(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch (_) { return []; } }
    if (value && Array.isArray(value.tickets)) return value.tickets;
    if (value && Array.isArray(value.data)) return value.data;
    return [];
  }
  function eventId(event) { return event?.id || event?.event_id || ""; }

  async function needsMfa() {
    try {
      const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      return !!data && data.nextLevel === "aal2" && data.currentLevel !== "aal2";
    } catch (_) { return false; }
  }

  async function verifyAccess() {
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    show("mfaPanel", false);
    if (!sessionData.session) {
      show("loginPanel", true); show("deniedPanel", false); show("workspace", false);
      $("who").textContent = "Executive sign-in required";
      return false;
    }

    if (await needsMfa()) {
      show("loginPanel", false); show("deniedPanel", false); show("workspace", false); show("mfaPanel", true);
      $("who").textContent = "Two-step verification required";
      return false;
    }

    const { data, error } = await sb.rpc("my_access");
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row || !Array.isArray(row.perms)) {
      await sb.auth.signOut();
      show("loginPanel", true); show("deniedPanel", false); show("workspace", false);
      msg("loginMsg", "Could not verify your executive access. Please sign in again.", "err");
      return false;
    }

    access = { role: row.role || "", perms: row.perms, isAdmin: row.perms.includes("admins"), isReviewer: false };
    const { data: userData } = await sb.auth.getUser();
    const email = userData?.user?.email || "Executive";

    if (access.isAdmin) {
      access.isReviewer = true;
      $("who").textContent = email + " · Event administrator";
      show("loginPanel", false); show("deniedPanel", false); show("workspace", true);
      show("adminOnlyArea", true); show("reviewerWorkspace", false); show("ticketPanel", true);
      show("qrCheckinBox", true);
      return true;
    }

    const assigned = await sb.rpc("naes_event_my_assigned_events");
    if (assigned.error) {
      show("loginPanel", false); show("deniedPanel", true); show("workspace", false);
      $("who").textContent = "Access restricted";
      return false;
    }
    assignedEvents = asArray(assigned.data).map(item => ({
      id: item.event_id || item.id,
      title: item.title,
      event_date: item.event_date,
      venue: item.venue,
      ticket_price: item.ticket_price,
      pending_count: item.pending_count
    })).filter(item => item.id);

    if (!assignedEvents.length) {
      show("loginPanel", false); show("deniedPanel", true); show("workspace", false);
      $("who").textContent = "No event review appointment";
      return false;
    }

    access.isReviewer = true;
    $("who").textContent = email + " · Appointed payment reviewer";
    show("loginPanel", false); show("deniedPanel", false); show("workspace", true);
    show("adminOnlyArea", false); show("reviewerWorkspace", true); show("ticketPanel", true);
    show("qrCheckinBox", false);
    populateAssignedEvents();
    $("ticketFilter").value = "pending";
    return true;
  }

  function populateAssignedEvents() {
    const select = $("assignedEventSelect");
    select.textContent = "";
    assignedEvents.forEach(event => {
      const option = new Option(`${event.title} · ${Number(event.pending_count || 0)} pending`, event.id);
      select.add(option);
    });
    if (!assignedEvents.length) {
      select.add(new Option("No assigned events", ""));
      selectedEvent = null;
      renderTickets();
      return;
    }
    const current = assignedEvents.find(event => event.id === selectedEvent?.id) || assignedEvents[0];
    select.value = current.id;
    selectedEvent = current;
    loadTickets();
  }

  async function refreshAssignedEvents() {
    msg("reviewerWorkspaceMsg", "Refreshing your event assignments…");
    const { data, error } = await sb.rpc("naes_event_my_assigned_events");
    if (error) { msg("reviewerWorkspaceMsg", safeError(error), "err"); return; }
    assignedEvents = asArray(data).map(item => ({
      id: item.event_id || item.id, title: item.title, event_date: item.event_date,
      venue: item.venue, ticket_price: item.ticket_price, pending_count: item.pending_count
    })).filter(item => item.id);
    populateAssignedEvents();
    msg("reviewerWorkspaceMsg", assignedEvents.length ? "Your assigned events are up to date." : "You currently have no assigned events.", "ok");
  }

  async function refreshAll() {
    if (!access.isAdmin) return refreshAssignedEvents();
    msg("eventMsg", "Loading events and ticket records…");
    const [eventResult, ticketResult] = await Promise.all([
      sb.from("naes_events").select("*").order("created_at", { ascending: false }),
      sb.from("naes_event_tickets").select("*").order("created_at", { ascending: false })
    ]);
    if (eventResult.error) { msg("eventMsg", safeError(eventResult.error), "err"); return; }
    events = eventResult.data || [];
    if (ticketResult.error) {
      tickets = [];
      msg("eventMsg", "Events loaded, but ticket totals could not be read: " + safeError(ticketResult.error), "err");
    } else tickets = ticketResult.data || [];
    renderStats();
    renderEvents();
    if (selectedEvent) {
      const still = events.find(event => event.id === selectedEvent.id);
      if (still) { selectedEvent = still; await loadTickets(); await loadReviewers(); }
      else { selectedEvent = null; renderTickets(); renderReviewersEmpty(); }
    } else {
      renderTickets();
      renderReviewersEmpty();
    }
    msg("eventMsg", events.length ? "Events loaded. Select an event to view registrations and payments." : "No events yet. Create your first event.", "ok");
  }

  function renderStats() {
    $("statEvents").textContent = events.length;
    $("statPublished").textContent = events.filter(event => event.status === "published").length;
    $("statTickets").textContent = tickets.length;
    $("statPending").textContent = tickets.filter(ticket => ticket.payment_status === "pending").length;
  }

  function renderEvents() {
    const root = $("eventList");
    root.textContent = "";
    if (!events.length) { addText(root, "div", "No events created yet.", "empty"); return; }
    events.forEach(event => {
      const card = document.createElement("article");
      card.className = "event-item" + (selectedEvent?.id === event.id ? " active" : "");
      const head = document.createElement("div"); head.className = "panel-head";
      addText(head, "div", event.title, "event-title");
      const status = addText(head, "span", event.status || "draft", "pill " + (event.status || "draft"));
      card.appendChild(head);
      const meta = document.createElement("div"); meta.className = "event-meta";
      [event.venue || "Venue not set", dateText(event.event_date), money(event.ticket_price), tickets.filter(ticket => ticket.event_id === event.id).length + " registrations"].forEach(value => addText(meta, "span", value));
      card.appendChild(meta);
      const actions = document.createElement("div"); actions.className = "actions";
      const pick = document.createElement("button"); pick.className = "btn"; pick.type = "button"; pick.textContent = "View registrations & payments";
      pick.onclick = async () => { selectedEvent = event; renderEvents(); await loadTickets(); await loadReviewers(); };
      actions.appendChild(pick);
      const edit = document.createElement("button"); edit.className = "btn alt"; edit.type = "button"; edit.textContent = "Edit"; edit.onclick = () => fillForm(event); actions.appendChild(edit);
      if (event.status !== "published") { const publish = document.createElement("button"); publish.className = "btn gold"; publish.type = "button"; publish.textContent = "Publish"; publish.onclick = () => setEventStatus(event, "published"); actions.appendChild(publish); }
      if (event.status === "published") { const cancel = document.createElement("button"); cancel.className = "btn danger"; cancel.type = "button"; cancel.textContent = "Cancel event"; cancel.onclick = () => setEventStatus(event, "cancelled"); actions.appendChild(cancel); }
      if (event.status === "cancelled") { const republish = document.createElement("button"); republish.className = "btn gold"; republish.type = "button"; republish.textContent = "Republish"; republish.onclick = () => setEventStatus(event, "published"); actions.appendChild(republish); }
      card.appendChild(actions); root.appendChild(card);
    });
  }

  function resetForm() {
    editingId = null; $("eventForm").reset(); $("evPrice").value = "0";
    $("formHeading").textContent = "Create an event"; $("saveDraft").textContent = "Save as Draft"; $("publishEvent").textContent = "Save & Publish"; msg("eventMsg", "");
  }
  function fillForm(event) {
    editingId = event.id; $("evTitle").value = event.title || ""; $("evDescription").value = event.description || "";
    $("evVenue").value = event.venue || ""; $("evDate").value = localInput(event.event_date); $("evDeadline").value = localInput(event.registration_deadline);
    $("evPrice").value = event.ticket_price ?? 0; $("evLimit").value = event.ticket_limit ?? ""; $("evFlyer").value = "";
    $("formHeading").textContent = "Edit event"; $("saveDraft").textContent = "Update Draft"; $("publishEvent").textContent = "Update & Publish";
    msg("eventMsg", "Editing: " + event.title, "ok"); $("eventForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function uploadFlyer(file) {
    if (!file) return null;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Flyer must be JPG, PNG or WebP.");
    if (file.size > 1024 * 1024) throw new Error("Flyer must not exceed 1 MB.");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = "event-flyers/" + crypto.randomUUID() + "." + ext;
    const { error } = await sb.storage.from("event-flyers").upload(path, file, { upsert: false, contentType: file.type, cacheControl: "3600" });
    if (error) throw error;
    return sb.storage.from("event-flyers").getPublicUrl(path).data.publicUrl;
  }

  async function saveEvent(status) {
    const title = $("evTitle").value.trim(), venue = $("evVenue").value.trim(), date = $("evDate").value;
    const deadline = $("evDeadline").value, price = Number($("evPrice").value), limit = Number($("evLimit").value);
    if (!title || !venue || !date || !deadline || !Number.isFinite(price) || price < 0 || !Number.isInteger(limit) || limit < 1) {
      msg("eventMsg", "Complete the required fields. Ticket price must be ₦0 or more and ticket limit must be at least 1.", "err"); return;
    }
    if (new Date(deadline) > new Date(date)) { msg("eventMsg", "The registration deadline must be on or before the event date.", "err"); return; }
    if (new Date(date) <= new Date()) { msg("eventMsg", "Choose a future event date.", "err"); return; }
    const buttonId = status === "published" ? "publishEvent" : "saveDraft";
    setBusy(buttonId, true, "Saving…");
    try {
      const old = editingId ? events.find(event => event.id === editingId) : null;
      const flyer = await uploadFlyer($("evFlyer").files[0]);
      const payload = {
        title, description: $("evDescription").value.trim(), venue,
        event_date: new Date(date).toISOString(), registration_deadline: new Date(deadline).toISOString(),
        ticket_price: price, ticket_limit: limit, status, flyer_url: flyer || old?.flyer_url || null
      };
      const result = editingId
        ? await sb.from("naes_events").update(payload).eq("id", editingId).select().single()
        : await sb.from("naes_events").insert(payload).select().single();
      if (result.error) throw result.error;
      msg("eventMsg", status === "published" ? "Event saved and published. It is now visible to students and guests." : "Event saved as a draft.", "ok");
      resetForm(); await refreshAll();
    } catch (error) { msg("eventMsg", safeError(error), "err"); }
    finally { setBusy(buttonId, false); }
  }

  async function setEventStatus(event, status) {
    const prompt = status === "published"
      ? "Publish " + event.title + "? Students and guests will be able to reserve tickets."
      : "Cancel " + event.title + "? New ticket reservations will stop.";
    if (!confirm(prompt)) return;
    const { error } = await sb.from("naes_events").update({ status }).eq("id", event.id);
    if (error) { msg("eventMsg", safeError(error), "err"); return; }
    msg("eventMsg", "Event status updated to " + status + ".", "ok"); await refreshAll();
  }

  async function loadTickets() {
    if (!selectedEvent) { $("ticketHeading").textContent = "Ticket registrations"; tickets = []; renderTickets(); return; }
    $("ticketHeading").textContent = (access.isReviewer && !access.isAdmin ? "Payment receipts · " : "Registrations & payments · ") + selectedEvent.title;
    msg("ticketMsg", access.isReviewer && !access.isAdmin ? "Loading assigned event payment receipts…" : "Loading registrations for this event…");
    if (access.isAdmin) {
      const { data, error } = await sb.from("naes_event_tickets").select("*").eq("event_id", selectedEvent.id).order("created_at", { ascending: false });
      if (error) { msg("ticketMsg", safeError(error), "err"); return; }
      tickets = tickets.filter(ticket => ticket.event_id !== selectedEvent.id).concat(data || []);
    } else {
      let result = historyAvailable ? await sb.rpc("naes_event_payment_history", { p_event_id: selectedEvent.id }) : null;
      if (result && result.error && /PGRST202|42883|could not find the function/i.test(result.error.code + " " + result.error.message)) {
        historyAvailable = false; result = null;
      }
      if (!result) result = await sb.rpc("naes_event_payment_queue", { p_event_id: selectedEvent.id });
      if (result.error) { msg("ticketMsg", safeError(result.error), "err"); return; }
      tickets = asArray(result.data);
      $("ticketFilter").disabled = !historyAvailable;
      if (!historyAvailable) $("ticketFilter").value = "pending";
    }
    renderTickets();
    renderStats();
    msg("ticketMsg", tickets.filter(ticket => ticket.event_id === selectedEvent.id && ticket.payment_status === "pending").length + " payment(s) awaiting review.", "ok");
  }

  function currentList() {
    if (!selectedEvent) return [];
    const query = $("ticketSearch").value.trim().toLowerCase();
    const filter = access.isReviewer && !access.isAdmin && !historyAvailable ? "pending" : $("ticketFilter").value;
    return tickets.filter(ticket => ticket.event_id === selectedEvent.id).filter(ticket => {
      const status = ticket.checked_in_at ? "checked" : ticket.payment_status;
      if (filter !== "all" && status !== filter) return false;
      return !query || [ticket.member_name, ticket.reg_no, ticket.phone, ticket.contact_email, ticket.ticket_code].some(value => safe(value).toLowerCase().includes(query));
    });
  }

  function renderSummary() {
    const root = $("eventSummary"); if (!root) return;
    root.textContent = "";
    if (!selectedEvent) return;
    const all = tickets.filter(ticket => ticket.event_id === selectedEvent.id);
    const sum = list => list.reduce((total, ticket) => total + Number(ticket.amount || 0), 0);
    const approved = all.filter(ticket => ticket.payment_status === "approved");
    const pending = all.filter(ticket => ticket.payment_status === "pending");
    const valid = all.filter(ticket => ["approved", "free"].includes(ticket.payment_status));
    const checked = valid.filter(ticket => ticket.checked_in_at);
    const limit = Number(selectedEvent.ticket_limit || 0);
    const items = [
      ["Confirmed revenue", money(sum(approved))],
      ["Pending (unconfirmed)", money(sum(pending))],
      ["Valid tickets", valid.length + (limit ? " / " + limit : "")],
      ["Guests", String(all.filter(ticket => ticket.is_member === false || safe(ticket.reg_no).startsWith("GUEST-")).length)],
      ["Checked in", checked.length + (valid.length ? " (" + Math.round(checked.length / valid.length * 100) + "%)" : "")],
      ["Rejected", String(all.filter(ticket => ticket.payment_status === "rejected").length)]
    ];
    items.forEach(([label, value]) => { const box = document.createElement("div"); addText(box, "span", label); addText(box, "b", value); root.appendChild(box); });
  }

  function csvCell(value) {
    let text = safe(value).replace(/\r?\n/g, " ");
    if (/^[=+\-@\t\r]/.test(text) && !/^\+?\d[\d\s-]*$/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    if (!selectedEvent) { msg("ticketMsg", "Select an event first.", "err"); return; }
    const list = currentList();
    if (!list.length) { msg("ticketMsg", "There are no rows in the current view to export.", "err"); return; }
    const head = ["Name", "Matric / Booking code", "Phone", "Email", "Type", "Amount (NGN)", "Payment status", "Checked in", "Check-in time", "Registered"];
    const rows = list.map(ticket => [
      ticket.member_name, ticket.reg_no, ticket.phone, ticket.contact_email || "",
      ticket.is_member === false || safe(ticket.reg_no).startsWith("GUEST-") ? "Guest" : "Member",
      Number(ticket.amount || 0), ticket.payment_status, ticket.checked_in_at ? "Yes" : "No",
      ticket.checked_in_at ? dateText(ticket.checked_in_at) : "", dateText(ticket.created_at)
    ]);
    const csv = "\uFEFF" + [head].concat(rows).map(row => row.map(csvCell).join(",")).join("\r\n");
    const slug = safe(selectedEvent.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "event";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "naes-" + slug + "-registrations.csv";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    msg("ticketMsg", list.length + " row(s) exported.", "ok");
  }

  function waNumber(phone) {
    let d = safe(phone).replace(/\D/g, "");
    if (d.startsWith("0")) d = "234" + d.slice(1); else if (d.length === 10) d = "234" + d;
    return d.length >= 12 ? d : "";
  }

  function renderHolders() {
    const box = $("holderBox"); if (!box) return;
    const show = access.isAdmin && !!selectedEvent;
    box.classList.toggle("hidden", !show);
    if (!show) return;
    const holders = tickets.filter(ticket => ticket.event_id === selectedEvent.id && ["approved", "free"].includes(ticket.payment_status));
    const area = $("holderMsg");
    if (!area.dataset.touched || area.dataset.event !== selectedEvent.id) {
      area.value = "Hello, this is an update from NAES-OAU about " + safe(selectedEvent.title) + ": ";
      area.dataset.event = selectedEvent.id; area.dataset.touched = "";
    }
    const links = $("holderLinks"); links.textContent = "";
    if (!holders.length) { addText(links, "span", "No valid ticket holders yet."); return; }
    holders.forEach(ticket => {
      const number = waNumber(ticket.phone); if (!number) return;
      const a = document.createElement("a");
      a.className = "btn alt"; a.target = "_blank"; a.rel = "noopener";
      a.textContent = safe(ticket.member_name).split(" ")[0] || "Holder";
      a.href = "https://wa.me/" + number + "?text=" + encodeURIComponent($("holderMsg").value);
      a.dataset.number = number;
      links.appendChild(a);
    });
  }

  document.addEventListener("input", event => {
    if (event.target && event.target.id === "holderMsg") {
      event.target.dataset.touched = "1";
      document.querySelectorAll("#holderLinks a[data-number]").forEach(a => { a.href = "https://wa.me/" + a.dataset.number + "?text=" + encodeURIComponent(event.target.value); });
    }
  });

  function renderTickets() {
    renderSummary(); renderHolders();
    const body = $("ticketRows"); body.textContent = "";
    if (!selectedEvent) {
      const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 10; cell.className = "empty"; cell.textContent = "Select an event to view registrations and payments."; return;
    }
    const query = $("ticketSearch").value.trim().toLowerCase();
    const filter = access.isReviewer && !access.isAdmin && !historyAvailable ? "pending" : $("ticketFilter").value;
    const list = tickets.filter(ticket => ticket.event_id === selectedEvent.id).filter(ticket => {
      const status = ticket.checked_in_at ? "checked" : ticket.payment_status;
      if (filter !== "all" && status !== filter) return false;
      return !query || [ticket.member_name, ticket.reg_no, ticket.phone, ticket.contact_email, ticket.ticket_code].some(value => safe(value).toLowerCase().includes(query));
    });
    if (!list.length) {
      const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan = 10; cell.className = "empty";
      cell.textContent = access.isReviewer && !access.isAdmin ? "No payment receipts are waiting for your review for this event." : "No tickets match this filter.";
      return;
    }
    list.forEach(ticket => {
      const row = body.insertRow();
      const values = [ticket.member_name, ticket.reg_no, ticket.phone, ticket.is_member === false || safe(ticket.reg_no).startsWith("GUEST-") ? "Guest" : "NAES-OAU member", money(ticket.amount), ticket.checked_in_at ? "Checked in" : ticket.payment_status];
      values.forEach(value => { const cell = row.insertCell(); cell.textContent = safe(value); });
      const receiptCell = row.insertCell();
      if (ticket.receipt_path) {
        const view = document.createElement("button"); view.className = "btn alt"; view.type = "button"; view.textContent = "View receipt";
        view.onclick = () => viewPaymentReceipt(ticket); receiptCell.appendChild(view);
      } else receiptCell.textContent = ticket.payment_status === "pending" ? "Not uploaded" : "—";
      row.insertCell().textContent = ticket.ticket_code || (ticket.has_ticket ? "Issued" : ticket.payment_status === "pending" ? "Awaiting approval" : "—");
      row.insertCell().textContent = ticket.checked_in_at ? dateText(ticket.checked_in_at) : "Not checked in";
      const action = row.insertCell();
      if (ticket.payment_status === "pending") {
        const approve = document.createElement("button"); approve.className = "btn gold"; approve.type = "button"; approve.textContent = "Approve"; approve.onclick = () => reviewPayment(ticket, true); action.appendChild(approve);
        const reject = document.createElement("button"); reject.className = "btn danger"; reject.type = "button"; reject.textContent = "Reject"; reject.onclick = () => reviewPayment(ticket, false); action.appendChild(reject);
      } else if (ticket.payment_status === "pending") action.textContent = "Awaiting receipt";
      else if (ticket.ticket_code && access.isAdmin) {
        const copy = document.createElement("button"); copy.className = "btn alt"; copy.type = "button"; copy.textContent = "Copy code";
        copy.onclick = () => navigator.clipboard?.writeText(ticket.ticket_code).then(() => msg("checkinMsg", "Ticket code copied.", "ok")).catch(() => msg("checkinMsg", "Could not copy code.", "err")); action.appendChild(copy);
      } else action.textContent = "—";
    });
  }

  async function viewPaymentReceipt(ticket) {
    if (!ticket.receipt_path) { msg("checkinMsg", "No receipt has been uploaded for this ticket.", "err"); return; }
    const { data, error } = await sb.storage.from("event-payment-proofs").createSignedUrl(ticket.receipt_path, 300);
    if (error || !data?.signedUrl) { msg("ticketMsg", "Could not open the payment receipt. Confirm the event-specific storage read policy was installed.", "err"); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function reviewPayment(ticket, approve) {
    const action = approve ? "approve" : "reject";
    const noReceipt = !ticket.receipt_path;
    const prompt = approve
      ? (noReceipt ? "NO RECEIPT was uploaded for this ticket. " : "") + "Approve this payment only after confirming that the exact ticket amount has arrived in the NAES-OAU PalmPay account. Continue?"
      : (noReceipt ? "No receipt was uploaded for this ticket. " : "") + "Reject this payment? The student will not receive a ticket QR code.";
    if (!confirm(prompt)) return;
    const { data, error } = await sb.rpc("naes_event_review_payment", { p_ticket_id: ticket.ticket_id || ticket.id, p_approve: approve });
    if (error) { msg("ticketMsg", safeError(error), "err"); return; }
    if (data && data.ok === false) { msg("ticketMsg", data.message || "The payment decision could not be saved.", "err"); return; }
    msg("ticketMsg", "Ticket payment " + (approve ? "approved" : "rejected") + ".", "ok");
    await loadTickets();
    if (access.isAdmin) await refreshAll();
  }

  async function loadReviewers() {
    const root = $("assignedReviewers");
    if (!selectedEvent) { renderReviewersEmpty(); return; }
    $("assignmentEventHint").textContent = "Selected event: " + selectedEvent.title + ". Appointed executives can view and decide receipts for this event only.";
    msg("reviewerMsg", "Loading active executive accounts…");
    const { data, error } = await sb.rpc("naes_event_list_payment_reviewers", { p_event_id: selectedEvent.id });
    if (error) { msg("reviewerMsg", safeError(error), "err"); return; }
    const reviewers = asArray(data);
    const select = $("reviewerSelect");
    select.textContent = "";
    select.add(new Option("Select an active executive", ""));
    reviewers.filter(item => item.active).forEach(item => {
      const option = new Option(`${item.email || item.role} · ${item.role}`, item.user_id);
      select.add(option);
    });
    $("assignReviewer").disabled = false;
    root.textContent = "";
    const assigned = reviewers.filter(item => item.assigned);
    if (!assigned.length) addText(root, "div", "No reviewer appointed for this event yet.", "empty");
    assigned.forEach(item => {
      const line = document.createElement("div"); line.className = "assigned-reviewer";
      const info = document.createElement("div");
      addText(info, "strong", item.email || "Executive");
      addText(info, "small", (item.role || "Executive") + (item.active ? " · Active" : " · Inactive account"));
      line.appendChild(info);
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "btn danger"; remove.textContent = "Remove appointment";
      remove.onclick = () => unassignReviewer(item.user_id, item.email || item.role); line.appendChild(remove);
      root.appendChild(line);
    });
    msg("reviewerMsg", "Select an active executive to appoint. Existing appointments are listed below.", "ok");
  }

  function renderReviewersEmpty() {
    const root = $("assignedReviewers");
    if (root) { root.textContent = ""; addText(root, "div", "Select an event to manage its reviewers.", "empty"); }
    if ($("reviewerSelect")) { $("reviewerSelect").textContent = ""; $("reviewerSelect").add(new Option("Select an active executive", "")); }
    if ($("assignReviewer")) $("assignReviewer").disabled = true;
    msg("assignmentEventHint", "Select an event above, then choose an active executive to view and approve that event's payment receipts.");
  }

  async function assignReviewer() {
    if (!selectedEvent) { msg("reviewerMsg", "Select an event first.", "err"); return; }
    const userId = $("reviewerSelect").value;
    if (!userId) { msg("reviewerMsg", "Choose an active executive to appoint.", "err"); return; }
    setBusy("assignReviewer", true, "Appointing…");
    try {
      const { data, error } = await sb.rpc("naes_event_assign_payment_reviewer", { p_event_id: selectedEvent.id, p_user_id: userId });
      if (error) throw error;
      if (data && data.ok === false) throw new Error(data.message || "Appointment failed.");
      msg("reviewerMsg", "Executive appointed. They can now sign in and review receipts for " + selectedEvent.title + " only.", "ok");
      await loadReviewers();
    } catch (error) { msg("reviewerMsg", safeError(error), "err"); }
    finally { setBusy("assignReviewer", false); }
  }

  async function unassignReviewer(userId, label) {
    if (!selectedEvent || !confirm("Remove " + label + " from reviewing " + selectedEvent.title + "?")) return;
    const { data, error } = await sb.rpc("naes_event_unassign_payment_reviewer", { p_event_id: selectedEvent.id, p_user_id: userId });
    if (error) { msg("reviewerMsg", safeError(error), "err"); return; }
    if (data && data.ok === false) { msg("reviewerMsg", data.message || "Could not remove appointment.", "err"); return; }
    msg("reviewerMsg", "Reviewer appointment removed.", "ok"); await loadReviewers();
  }

  async function checkIn(code) {
    code = String(code || "").trim();
    if (!code) { msg("checkinMsg", "Enter or scan a ticket code first.", "err"); return; }
    if (!access.isAdmin) { msg("checkinMsg", "Only event administrators can check in tickets.", "err"); return; }
    setBusy("checkCode", true, "Checking…");
    try {
      let result = await sb.rpc("naes_event_checkin_details", { p_ticket_code: code, p_event_id: selectedEvent ? selectedEvent.id : null });
      if (result.error && /PGRST202|42883|could not find the function/i.test(result.error.code + " " + result.error.message)) {
        result = await sb.rpc("naes_event_checkin", { p_ticket_code: code });
        if (result.error) throw result.error;
        msg("checkinMsg", typeof result.data === "string" ? result.data : "Ticket checked in successfully.", "ok");
      } else {
        if (result.error) throw result.error;
        const info = result.data || {};
        msg("checkinMsg", info.message || (info.ok ? "Ticket checked in successfully." : "Check-in failed."), info.ok ? "ok" : "err");
      }
      $("manualCode").value = "";
      await loadTickets();
    } catch (error) { msg("checkinMsg", safeError(error), "err"); }
    finally { setBusy("checkCode", false); }
  }

  async function startScanner() {
    if (!access.isAdmin) return;
    if (!window.Html5Qrcode) { msg("checkinMsg", "QR scanner library did not load. You can still enter the ticket code manually.", "err"); return; }
    try {
      keepScanning = true; show("qrReader", true); scanner = new Html5Qrcode("qrReader");
      await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 230, height: 230 } }, async decoded => { await stopScanner(); await checkIn(decoded); if (keepScanning) setTimeout(() => { if (keepScanning) startScanner(); }, 1800); }, () => {});
      scanRunning = true; $("startScan").disabled = true; $("stopScan").disabled = false; msg("checkinMsg", "Camera ready. Point it at a ticket QR code.", "ok");
    } catch (_) { keepScanning = false; msg("checkinMsg", "Could not start camera. Allow camera access or enter the ticket code manually.", "err"); show("qrReader", false); }
  }
  async function stopScanner() {
    if (scanner && scanRunning) { try { await scanner.stop(); await scanner.clear(); } catch (_) {} }
    scanner = null; scanRunning = false; show("qrReader", false);
    if ($("startScan")) $("startScan").disabled = false;
    if ($("stopScan")) $("stopScan").disabled = true;
  }

  $("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPassword").value });
    if (error) { msg("loginMsg", "Email or password is incorrect.", "err"); return; }
    msg("loginMsg", "Signed in. Checking event access…", "ok");
    if (await verifyAccess() && access.isAdmin) await refreshAll();
  });
  $("exportCsv").addEventListener("click", exportCsv);
  $("mfaForm").addEventListener("submit", async event => {
    event.preventDefault();
    const factors = await sb.auth.mfa.listFactors();
    const factor = ((factors.data && factors.data.totp) || []).find(item => item.status === "verified");
    if (!factor) { msg("mfaMsg", "No two-step device found. Sign in again.", "err"); return; }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: $("mfaCode").value.trim() });
    if (error) { msg("mfaMsg", "That code is not right. Check the app and try again.", "err"); return; }
    $("mfaCode").value = ""; msg("mfaMsg", "");
    if (await verifyAccess() && access.isAdmin) await refreshAll();
  });
  $("signOutDenied").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
  $("saveDraft").addEventListener("click", () => saveEvent("draft"));
  $("publishEvent").addEventListener("click", () => saveEvent("published"));
  $("resetForm").addEventListener("click", resetForm);
  $("refreshEvents").addEventListener("click", refreshAll);
  $("refreshTickets").addEventListener("click", loadTickets);
  $("ticketSearch").addEventListener("input", renderTickets);
  $("ticketFilter").addEventListener("change", renderTickets);
  $("assignReviewer").addEventListener("click", assignReviewer);
  $("refreshAssignedEvents").addEventListener("click", refreshAssignedEvents);
  $("assignedEventSelect").addEventListener("change", async () => {
    selectedEvent = assignedEvents.find(event => event.id === $("assignedEventSelect").value) || null;
    await loadTickets();
  });
  $("checkCode").addEventListener("click", () => checkIn($("manualCode").value));
  $("manualCode").addEventListener("keydown", event => { if (event.key === "Enter") checkIn($("manualCode").value); });
  $("startScan").addEventListener("click", startScanner);
  $("stopScan").addEventListener("click", () => { keepScanning = false; stopScanner(); });
  window.addEventListener("pagehide", () => { if (scanner && scanRunning) scanner.stop().catch(() => {}); });

  (async () => {
    try {
      if (await verifyAccess() && access.isAdmin) await refreshAll();
    } catch (error) {
      show("loginPanel", true);
      msg("loginMsg", safeError(error), "err");
    }
  })();
})();
