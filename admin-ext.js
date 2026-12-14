/* NAES-OAU executive dashboard extensions: Overview, Finance, Announcements, Speak Up export.
   Loaded before admin.js; it registers loaders in window.NAES_EXT and uses helpers
   (sb, $, naira, say, can, canFinanceWrite, activateSection) when they are called. */
(function () {
  "use strict";
  const EXT = (window.NAES_EXT = window.NAES_EXT || {});
  const num = v => Number(v || 0);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = String(text); if (cls) e.className = cls; return e; };
  const money = v => "₦" + num(v).toLocaleString("en-NG", { maximumFractionDigits: 2 });
  const dshort = v => v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const arr = v => (Array.isArray(v) ? v : []);
  const setMsg = (id, text, kind) => { const m = document.getElementById(id); if (m) { m.textContent = text || ""; m.className = "msg" + (kind ? " " + kind : ""); } };
  const friendly = e => {
    const m = String((e && e.message) || e || "");
    if (/FORBIDDEN|42501|permission denied/i.test(m)) return "Your role is not permitted to do this.";
    if (/PGRST202|42883|could not find the function/i.test(((e && e.code) || "") + " " + m)) return "This feature needs the phase 3-7 database script (phase3-7-schema.sql) to be run in Supabase first.";
    return m || "Something went wrong.";
  };
  const cellTd = (tr, text, cls) => { const c = el("td", text, cls); tr.appendChild(c); return c; };
  const clear = id => { const n = document.getElementById(id); if (n) n.textContent = ""; return n; };
  const btn = (parent, label, alt, fn) => { const b = el("button", label, "btn sm" + (alt ? " alt" : "")); b.type = "button"; b.addEventListener("click", fn); parent.appendChild(b); return b; };

  function csvCell(v) {
    let t = String(v === null || v === undefined ? "" : v).replace(/\r?\n/g, " ");
    if (/^[=+\-@\t\r]/.test(t) && !/^\+?\d[\d\s-]*$/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  }
  function downloadCsv(name, rows) {
    const body = "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------------- Overview ---------------- */
  async function countOf(table, filter) {
    let q = sb.from(table).select("id", { count: "exact", head: true });
    if (filter) q = filter(q);
    const r = await q;
    return r.error ? null : r.count;
  }
  EXT.overview = {
    async load() {
      const box = clear("ovCards"); if (!box) return;
      const cards = [];
      const add = (order, label, value, target, tone) => cards.push({ order, label, value, target, tone });
      const jobs = [];
      if (can("students_read")) jobs.push(countOf("registrations").then(n => add(1, "Registered members", n, "students")));
      if (can("payments_read")) jobs.push(countOf("payments", q => q.eq("status", "pending")).then(n => add(2, "Dues receipts awaiting review", n, "payments", n ? "bad" : "good")));
      if (can("feedback_read")) jobs.push(countOf("feedback", q => q.eq("status", "new")).then(n => add(3, "Speak Up messages to review", n, "feedback", n ? "bad" : "good")));
      jobs.push(countOf("naes_event_tickets", q => q.eq("payment_status", "pending")).then(n => add(4, "Event payments pending", n, "events")));
      if (canFinance()) jobs.push(sb.rpc("naes_finance_overview").then(r => {
        if (r.error || !r.data) { add(5, "Net position", null, "finance"); return; }
        const d = r.data, dues = d.dues || {};
        const rev = arr(d.events).reduce((s, e) => s + num(e.approved_amount), 0);
        const inc = arr(d.entries).filter(e => e.entry_type === "income").reduce((s, e) => s + num(e.total), 0);
        const exp = arr(d.entries).filter(e => e.entry_type === "expense").reduce((s, e) => s + num(e.total), 0);
        const net = num(dues.approved_amount) + rev + inc - exp;
        add(5, "Net position (all recorded)", money(net), "finance", net >= 0 ? "good" : "bad");
        const open = num((d.reconciliation || {}).dues_unreconciled) + num((d.reconciliation || {}).tickets_unreconciled);
        add(6, "Payments to reconcile", open, "finance", open ? "bad" : "good");
      }));
      if (canComms()) jobs.push(sb.rpc("naes_public_announcements").then(r => add(7, "Live announcements", r.error ? null : arr(r.data).length, "comms")));
      await Promise.allSettled(jobs);
      cards.sort((a, b) => a.order - b.order).forEach(c => {
        const node = c.target === "events" ? el("a", null, "ov-card") : el("button", null, "ov-card");
        if (c.target === "events") node.href = "event-admin.html"; else node.type = "button";
        node.appendChild(el("span", c.label)); node.appendChild(el("b", c.value === null ? "—" : c.value));
        if (c.tone) node.classList.add(c.tone);
        if (c.target !== "events") node.addEventListener("click", () => activateSection(c.target));
        box.appendChild(node);
      });
      if (!cards.length) box.appendChild(el("p", "No summary is available for your role yet.", "hint"));
      say("dmsg", "Overview is up to date.", "ok");
    }
  };

  /* ---------------- Finance ---------------- */
  const fin = { overview: null, entries: [], recon: [] };
  function eventOptions(select, events, placeholder) {
    select.textContent = ""; select.add(new Option(placeholder, ""));
    arr(events).forEach(e => select.add(new Option(e.title, e.event_id || e.id)));
  }
  function totals() {
    const o = fin.overview || {}, d = o.dues || {};
    const rev = arr(o.events).reduce((s, e) => s + num(e.approved_amount), 0);
    const inc = arr(o.entries).filter(e => e.entry_type === "income").reduce((s, e) => s + num(e.total), 0);
    const exp = arr(o.entries).filter(e => e.entry_type === "expense").reduce((s, e) => s + num(e.total), 0);
    return { dues: num(d.approved_amount), rev, inc, exp, net: num(d.approved_amount) + rev + inc - exp };
  }
  const signed = (tr, v) => cellTd(tr, money(v), "num " + (num(v) < 0 ? "neg" : num(v) > 0 ? "pos" : ""));

  function renderFinanceSummary() {
    const o = fin.overview || {}, d = o.dues || {}, t = totals();
    const cards = clear("finCards");
    [["Dues collected" + (d.session ? " · " + d.session : ""), money(d.approved_amount), ""],
     ["Dues awaiting approval", money(d.pending_amount), ""],
     ["Dues outstanding", money(Math.max(0, num(d.total_due) - num(d.approved_amount) - num(d.pending_amount))), ""],
     ["Ticket revenue", money(t.rev), ""], ["Other income", money(t.inc), ""], ["Expenses", money(t.exp), ""],
     ["Net position", money(t.net), t.net >= 0 ? "good" : "bad"]].forEach(([l, v, tone]) => {
      const c = el("div", null, "ov-card" + (tone ? " " + tone : "")); c.appendChild(el("span", l)); c.appendChild(el("b", v)); cards.appendChild(c);
    });
    const ev = clear("finEvents");
    arr(o.events).forEach(e => {
      const tr = document.createElement("tr");
      cellTd(tr, e.title); cellTd(tr, e.approved_count, "num"); cellTd(tr, money(e.approved_amount), "num");
      cellTd(tr, money(e.other_income), "num"); cellTd(tr, money(e.expenses), "num");
      signed(tr, num(e.approved_amount) + num(e.other_income) - num(e.expenses)); cellTd(tr, money(e.pending_amount), "num");
      ev.appendChild(tr);
    });
    if (!arr(o.events).length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No events yet."); c.colSpan = 7; ev.appendChild(tr); }
    const mo = clear("finMonthly");
    arr(o.monthly).forEach(m => {
      const tr = document.createElement("tr"); cellTd(tr, m.month);
      [m.dues, m.events, m.other_income, m.expenses].forEach(v => cellTd(tr, money(v), "num"));
      signed(tr, num(m.dues) + num(m.events) + num(m.other_income) - num(m.expenses)); mo.appendChild(tr);
    });
    if (!arr(o.monthly).length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No confirmed income or expenses recorded yet."); c.colSpan = 6; mo.appendChild(tr); }
    const ct = clear("finCats");
    arr(o.entries).forEach(c => { const tr = document.createElement("tr"); cellTd(tr, c.entry_type === "income" ? "Income" : "Expense"); cellTd(tr, c.category); cellTd(tr, c.n, "num"); cellTd(tr, money(c.total), "num"); ct.appendChild(tr); });
    if (!arr(o.entries).length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No manual entries yet."); c.colSpan = 4; ct.appendChild(tr); }
  }

  async function openReceipt(path, msgId) {
    const w = window.open("about:blank", "_blank");
    if (!w) { setMsg(msgId || "finMsg", "Allow pop-ups for this site to open receipts.", "err"); return; }
    const { data, error } = await sb.storage.from("finance-receipts").createSignedUrl(path, 300);
    if (error || !data || !data.signedUrl) { w.close(); setMsg(msgId || "finMsg", "Could not open the receipt.", "err"); return; }
    w.location.href = data.signedUrl;
  }
  let attachTarget = null;
  function attachReceipt(x) { attachTarget = x; $("finAttach").value = ""; $("finAttach").click(); }
  async function uploadFinanceReceipt(f) {
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) throw new Error("Use a JPG, PNG, WebP or PDF file.");
    const blob = f.type.startsWith("image/") ? await shrinkImage(f) : f;
    if (blob.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB. Choose a smaller one.");
    const ext = blob.type === "application/pdf" ? "pdf" : blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = crypto.randomUUID() + "." + ext;
    const up = await sb.storage.from("finance-receipts").upload(path, blob, { contentType: blob.type, upsert: false });
    if (up.error) throw new Error("Could not upload the receipt. " + friendly(up.error));
    return path;
  }
  function renderLedger() {
    const body = clear("finLedger");
    fin.entries.forEach(x => {
      const tr = document.createElement("tr"); if (x.voided) tr.style.opacity = ".55";
      cellTd(tr, dshort(x.entry_date)); cellTd(tr, x.entry_type === "income" ? "Income" : "Expense"); cellTd(tr, x.category);
      const dc = cellTd(tr, x.description + (x.voided ? " (VOIDED: " + (x.void_reason || "") + ")" : "")); dc.style.whiteSpace = "normal"; dc.style.minWidth = "200px";
      cellTd(tr, x.event_title || "—"); cellTd(tr, money(x.amount), "num");
      const rc = cellTd(tr, "");
      if (x.receipt_path) btn(rc, "View", true, () => openReceipt(x.receipt_path, "finMsg"));
      else if (canFinanceWrite() && !x.voided) btn(rc, "Attach", false, () => attachReceipt(x));
      else rc.textContent = "—";
      const au = cellTd(tr, x.audit_status === "verified" ? "✔ Verified" : x.audit_status === "query" ? "? Query: " + (x.audit_note || "") : "—"); au.style.whiteSpace = "normal";
      const a = cellTd(tr, "");
      if (canFinanceWrite() && !x.voided) btn(a, "Void", true, () => voidEntry(x));
      body.appendChild(tr);
    });
    if (!fin.entries.length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No entries recorded yet."); c.colSpan = 9; body.appendChild(tr); }
    document.getElementById("finForm").style.display = canFinanceWrite() ? "" : "none";
  }

  async function voidEntry(x) {
    const reason = prompt("Reason for voiding this entry (it stays on record):", "");
    if (reason === null) return;
    const r = await sb.rpc("naes_finance_void_entry", { p_id: x.id, p_reason: reason });
    if (r.error || (r.data && r.data.ok === false)) { setMsg("finMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
    setMsg("finMsg", "Entry voided.", "ok"); await EXT.finance.load();
  }

  async function loadRecon() {
    const kind = $("reKind").value, open = $("reOpen").value === "1";
    const r = await sb.rpc("naes_finance_reconciliation_list", { p_kind: kind, p_open_only: open, p_limit: 300 });
    if (r.error) { setMsg("finMsg", friendly(r.error), "err"); return; }
    fin.recon = arr(r.data);
    const body = clear("reRows");
    fin.recon.forEach(x => {
      const tr = document.createElement("tr");
      cellTd(tr, dshort(x.paid_at)); cellTd(tr, x.name); cellTd(tr, x.reg_no); cellTd(tr, money(x.amount), "num");
      cellTd(tr, (x.method ? x.method + " · " : "") + (x.sender_name || "")); cellTd(tr, x.reconciled ? "Reconciled" : "Open");
      const a = cellTd(tr, "");
      if (canFinanceWrite()) btn(a, x.reconciled ? "Undo" : "Mark reconciled", x.reconciled, async () => {
        const res = await sb.rpc("naes_finance_set_reconciled", { p_kind: kind, p_ref_id: x.ref_id, p_reconciled: !x.reconciled, p_note: null });
        if (res.error || (res.data && res.data.ok === false)) { setMsg("finMsg", res.error ? friendly(res.error) : res.data.message, "err"); return; }
        await loadRecon(); await refreshOverviewOnly();
      });
      body.appendChild(tr);
    });
    if (!fin.recon.length) { const tr = document.createElement("tr"); const c = cellTd(tr, open ? "Nothing waiting to be reconciled." : "No approved payments found."); c.colSpan = 7; body.appendChild(tr); }
  }
  async function refreshOverviewOnly() { const r = await sb.rpc("naes_finance_overview"); if (!r.error) { fin.overview = r.data; renderFinanceSummary(); } }

  EXT.finance = {
    async load() {
      setMsg("finMsg", "Loading finance records…");
      const [ov, en] = await Promise.all([sb.rpc("naes_finance_overview"), sb.rpc("naes_finance_list_entries", { p_limit: 300 })]);
      if (ov.error) { setMsg("finMsg", friendly(ov.error), "err"); return; }
      fin.overview = ov.data; fin.entries = en.error ? [] : arr(en.data);
      eventOptions($("finEvent"), fin.overview.events, "Not linked to an event");
      if (!$("finDate").value) $("finDate").value = new Date().toISOString().slice(0, 10);
      renderFinanceSummary(); renderLedger(); await loadRecon();
      setMsg("finMsg", en.error ? "Summary loaded; ledger: " + friendly(en.error) : "Finance records are up to date.", en.error ? "err" : "ok");
    }
  };

  function showFinTab(name) {
    document.querySelectorAll("[data-ftab]").forEach(b => { const on = b.dataset.ftab === name; b.setAttribute("aria-selected", String(on)); b.classList.toggle("alt", !on); });
    ["Summary", "Ledger", "Recon", "Reports"].forEach(n => { const p = $("fPanel" + n); if (p) p.style.display = n === name ? "" : "none"; });
  }

  function report(kind) {
    const o = fin.overview || {};
    if (kind === "monthly") downloadCsv("naes-monthly-summary.csv", [["Month", "Dues", "Event tickets", "Other income", "Expenses", "Net"]].concat(arr(o.monthly).map(m => [m.month, num(m.dues), num(m.events), num(m.other_income), num(m.expenses), num(m.dues) + num(m.events) + num(m.other_income) - num(m.expenses)])));
    else if (kind === "events") downloadCsv("naes-event-income-expenses.csv", [["Event", "Paid tickets", "Ticket revenue", "Other income", "Expenses", "Net", "Pending amount"]].concat(arr(o.events).map(e => [e.title, num(e.approved_count), num(e.approved_amount), num(e.other_income), num(e.expenses), num(e.approved_amount) + num(e.other_income) - num(e.expenses), num(e.pending_amount)])));
    else if (kind === "ledger") downloadCsv("naes-ledger.csv", [["Date", "Type", "Category", "Description", "Event", "Amount", "Voided", "Void reason"]].concat(fin.entries.map(x => [x.entry_date, x.entry_type, x.category, x.description, x.event_title || "", num(x.amount), x.voided ? "Yes" : "No", x.void_reason || ""])));
    else if (kind === "recon") downloadCsv("naes-reconciliation.csv", [["Date", "Name", "Matric / code", "Amount", "Method", "Detail", "Reconciled"]].concat(fin.recon.map(x => [x.paid_at, x.name, x.reg_no, num(x.amount), x.method || "", x.sender_name || "", x.reconciled ? "Yes" : "No"])));
  }

  /* ---------------- Announcements ---------------- */
  const an = { list: [], editing: null, events: [], image: "" };
  const BUCKET = "announcement-images";
  const imgUrl = p => sb.storage.from(BUCKET).getPublicUrl(p).data.publicUrl;
  async function shrinkImage(f) {
    if (f.size <= 1500000) return f;
    try {
      const bmp = await createImageBitmap(f), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise(res => c.toBlob(b => res(b || f), "image/jpeg", 0.85));
    } catch (e) { return f; }
  }
  async function uploadImage() {
    const f = $("anImage").files[0]; if (!f) return null;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error("Use a JPG, PNG or WebP image.");
    const blob = await shrinkImage(f);
    if (blob.size > 2 * 1024 * 1024) throw new Error("That image is still over 2 MB. Choose a smaller one.");
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = crypto.randomUUID() + "." + ext;
    const up = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (up.error) throw new Error("Could not upload the graphic. " + friendly(up.error));
    return path;
  }
  function resetAnnouncement() {
    an.editing = null; an.image = ""; $("anForm").reset(); $("anEventWrap").style.display = "none"; $("anImagePrev").style.display = "none"; $("anImg").removeAttribute("src"); setMsg("anMsg", "");
    $("anPublish").textContent = "Publish";
  }
  function renderAnnouncements() {
    const body = clear("anRows");
    an.list.forEach(a => {
      const tr = document.createElement("tr");
      const t = cellTd(tr, (a.pinned ? "📌 " : "") + a.title); t.style.whiteSpace = "normal"; t.style.minWidth = "200px";
      if (a.image_path) { const im = document.createElement("img"); im.src = imgUrl(a.image_path); im.alt = ""; im.style.cssText = "display:block;width:72px;height:44px;object-fit:cover;border-radius:6px;margin-bottom:6px"; t.prepend(im); }
      cellTd(tr, a.audience === "all" ? "Everyone" : a.audience === "members" ? "Members" : "Event: " + (a.event_title || ""));
      cellTd(tr, a.status === "published" ? "Live" : a.status === "draft" ? "Draft" : "Archived"); cellTd(tr, dshort(a.created_at));
      const act = cellTd(tr, "");
      btn(act, "Edit", true, () => editAnnouncement(a));
      if (a.status !== "published") btn(act, "Publish", false, () => setStatus(a, "published"));
      if (a.status === "published") btn(act, "Unpublish", true, () => setStatus(a, "draft"));
      if (a.status !== "archived") btn(act, "Archive", true, () => setStatus(a, "archived"));
      btn(act, "Delete", true, () => deleteAnnouncement(a));
      body.appendChild(tr);
    });
    if (!an.list.length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No announcements yet."); c.colSpan = 5; body.appendChild(tr); }
  }
  function toLocalInput(v) { if (!v) return ""; const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
  function editAnnouncement(a) {
    an.editing = a.id; $("anTitle").value = a.title; $("anBody").value = a.body; $("anAudience").value = a.audience;
    $("anEventWrap").style.display = a.audience === "event" ? "" : "none"; $("anEvent").value = a.event_id || "";
    $("anPinned").checked = !!a.pinned; $("anExpires").value = toLocalInput(a.expires_at);
    an.image = a.image_path || ""; $("anImgRemove").checked = false; $("anImage").value = "";
    if (an.image) { $("anImg").src = imgUrl(an.image); $("anImagePrev").style.display = ""; } else { $("anImagePrev").style.display = "none"; }
    $("anPublish").textContent = "Update & publish"; setMsg("anMsg", "Editing: " + a.title, "ok");
    $("anForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function setStatus(a, status) {
    const r = await sb.rpc("naes_announcement_set_status", { p_id: a.id, p_status: status });
    if (r.error || (r.data && r.data.ok === false)) { setMsg("anMsg", r.error ? friendly(r.error) : "Could not change status.", "err"); return; }
    setMsg("anMsg", "Announcement updated.", "ok"); await EXT.comms.load();
  }
  async function deleteAnnouncement(a) {
    if (!confirm("Delete \"" + a.title + "\" permanently? This cannot be undone. To hide it but keep it, use Archive instead.")) return;
    const r = await sb.rpc("naes_announcement_delete", { p_id: a.id });
    if (r.error || (r.data && r.data.ok === false)) { setMsg("anMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
    if (a.image_path) sb.storage.from(BUCKET).remove([a.image_path]);
    if (an.editing === a.id) resetAnnouncement();
    await EXT.comms.load(); setMsg("anMsg", "Announcement deleted.", "ok");
  }
  async function saveAnnouncement(status) {
    const audience = $("anAudience").value, eventId = $("anEvent").value || null;
    const expires = $("anExpires").value ? new Date($("anExpires").value).toISOString() : null;
    let imagePath = null, uploaded = null;
    try { uploaded = await uploadImage(); } catch (e) { setMsg("anMsg", e.message, "err"); return; }
    if (uploaded) imagePath = uploaded; else if ($("anImgRemove").checked) imagePath = "";
    const r = await sb.rpc("naes_announcement_save", { p_id: an.editing, p_title: $("anTitle").value, p_body: $("anBody").value,
      p_audience: audience, p_event_id: audience === "event" ? eventId : null, p_pinned: $("anPinned").checked, p_status: status, p_expires_at: expires, p_image_path: imagePath });
    if (r.error || (r.data && r.data.ok === false)) { if (uploaded) sb.storage.from(BUCKET).remove([uploaded]); }
    if (r.error || (r.data && r.data.ok === false)) { setMsg("anMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
    const message = r.data.message;
    if (an.image && imagePath !== null && imagePath !== an.image) sb.storage.from(BUCKET).remove([an.image]);
    resetAnnouncement(); await EXT.comms.load(); setMsg("anMsg", message, "ok");
  }
  EXT.comms = {
    async load() {
      setMsg("anMsg", "Loading announcements…");
      const [list, evs] = await Promise.all([sb.rpc("naes_announcement_list"), sb.from("naes_events").select("id,title").order("created_at", { ascending: false }).limit(50)]);
      if (list.error) { setMsg("anMsg", friendly(list.error), "err"); return; }
      an.list = arr(list.data); an.events = evs.error ? [] : arr(evs.data);
      eventOptions($("anEvent"), an.events, "Choose an event");
      if (an.editing) { const a = an.list.find(x => x.id === an.editing); if (a) $("anEvent").value = a.event_id || ""; }
      renderAnnouncements(); setMsg("anMsg", "");
    }
  };

  /* ---------------- Speak Up export ---------------- */
  function exportFeedback() {
    const flt = $("fbFilter").value, q = ($("fbSearch").value || "").trim().toLowerCase();
    const rows = fbList.filter(f => (flt === "all" || f.status === flt) && (!q || [f.category, f.message, f.contact].join(" ").toLowerCase().includes(q)));
    downloadCsv("naes-speak-up.csv", [["Date", "Category", "Message", "Contact", "Status"]].concat(rows.map(f => [f.created_at, f.category, f.message, f.contact || "", f.status])));
  }

  /* ---------------- Audit ---------------- */
  const au = { rows: [], tab: "ledger" };
  const stamp = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  function auSetTab(t) {
    au.tab = t;
    $("auLedger").style.display = t === "ledger" ? "" : "none"; $("auLog").style.display = t === "log" ? "" : "none";
    document.querySelectorAll("[data-atab]").forEach(b => b.classList.toggle("alt", b.dataset.atab !== t));
    if (t === "log") loadAuditLog();
  }
  async function loadAuditLedger() {
    setMsg("auMsg", "Loading…", "ok");
    const r = await sb.rpc("naes_audit_ledger", { p_limit: 1000 });
    if (r.error) { setMsg("auMsg", friendly(r.error), "err"); return; }
    au.rows = arr(r.data); setMsg("auMsg", "", "ok"); renderAudit();
  }
  function auFiltered() {
    const f = $("auFilter").value, q = ($("auSearch").value || "").trim().toLowerCase();
    return au.rows.filter(x => {
      if (f === "voided") return x.voided;
      if (f !== "all" && x.voided) return false;
      if (f === "no_receipt" && x.receipt_path) return false;
      if (f === "unreviewed" && x.audit_status) return false;
      if (f === "query" && x.audit_status !== "query") return false;
      if (f === "verified" && x.audit_status !== "verified") return false;
      return !q || [x.category, x.description, x.event_title, x.created_by].join(" ").toLowerCase().includes(q);
    });
  }
  function renderAudit() {
    const live = au.rows.filter(x => !x.voided);
    const cards = clear("auCards");
    [["Entries", live.length, ""], ["Missing a receipt", live.filter(x => !x.receipt_path).length, live.some(x => !x.receipt_path) ? "bad" : "good"],
     ["Not yet reviewed", live.filter(x => !x.audit_status).length, ""], ["Open queries", live.filter(x => x.audit_status === "query").length, live.some(x => x.audit_status === "query") ? "bad" : "good"],
     ["Verified", live.filter(x => x.audit_status === "verified").length, "good"]].forEach(c => {
      const d = document.createElement("div"); d.className = "ov-card" + (c[2] ? " " + c[2] : "");
      const l = document.createElement("span"); l.textContent = c[0]; const b = document.createElement("b"); b.textContent = c[1]; d.appendChild(l); d.appendChild(b); cards.appendChild(d);
    });
    const body = clear("auRows"), list = auFiltered();
    list.forEach(x => {
      const tr = document.createElement("tr"); if (x.voided) tr.style.opacity = ".55";
      cellTd(tr, dshort(x.entry_date)); cellTd(tr, x.entry_type === "income" ? "Income" : "Expense"); cellTd(tr, x.category);
      const dc = cellTd(tr, x.description + (x.voided ? " (VOIDED: " + (x.void_reason || "") + ")" : "")); dc.style.whiteSpace = "normal"; dc.style.minWidth = "180px";
      cellTd(tr, money(x.amount), "num"); cellTd(tr, x.created_by || "—");
      const rc = cellTd(tr, "");
      if (x.receipt_path) btn(rc, "View", true, () => openReceipt(x.receipt_path, "auMsg")); else rc.textContent = x.voided ? "—" : "Missing";
      const st = cellTd(tr, x.audit_status === "verified" ? "✔ Verified" + (x.audited_by ? " by " + x.audited_by : "") : x.audit_status === "query" ? "? Query: " + (x.audit_note || "") : "—"); st.style.whiteSpace = "normal";
      const a = cellTd(tr, "");
      if (can("audit_write") && !x.voided) {
        if (x.audit_status !== "verified") btn(a, "Verify", false, () => auSet(x, "verified"));
        btn(a, "Query", true, () => auSet(x, "query"));
        if (x.audit_status) btn(a, "Clear", true, () => auSet(x, "clear"));
      }
      body.appendChild(tr);
    });
    if (!list.length) { const tr = document.createElement("tr"); const c = cellTd(tr, "Nothing matches this filter."); c.colSpan = 9; body.appendChild(tr); }
  }
  async function auSet(x, status) {
    let note = null;
    if (status === "query") {
      note = prompt("What needs explaining or supporting? The Treasurer will see this note.", x.audit_note || "");
      if (note === null) return; note = note.trim();
      if (note.length < 3) { setMsg("auMsg", "Add a note of at least 3 characters.", "err"); return; }
    }
    const r = await sb.rpc("naes_audit_set", { p_entry_id: x.id, p_status: status, p_note: note });
    if (r.error || (r.data && r.data.ok === false)) { setMsg("auMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
    await loadAuditLedger(); setMsg("auMsg", "Saved.", "ok");
  }
  function auCsv() {
    const L = auFiltered(); if (!L.length) { setMsg("auMsg", "Nothing to export for this filter.", "err"); return; }
    const head = ["Date", "Type", "Category", "Description", "Event", "Amount (NGN)", "Recorded by", "Receipt attached", "Voided", "Void reason", "Audit status", "Auditor note", "Audited by", "Audited at"];
    const lines = [head.map(csvCell).join(",")].concat(L.map(x => [x.entry_date, x.entry_type, x.category, x.description, x.event_title, x.amount, x.created_by, x.receipt_path ? "Yes" : "No", x.voided ? "Yes" : "No", x.void_reason, x.audit_status || "Not reviewed", x.audit_note, x.audited_by, stamp(x.audited_at)].map(csvCell).join(",")));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "naes-audit-ledger-" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function loadAuditLog() {
    setMsg("auMsg", "Loading…", "ok");
    const r = await sb.rpc("naes_audit_log", { p_limit: 300, p_action: $("alAction").value.trim() || null, p_from: $("alFrom").value || null, p_to: $("alTo").value || null });
    if (r.error) { setMsg("auMsg", friendly(r.error), "err"); return; }
    setMsg("auMsg", "", "ok");
    const body = clear("alRows"), rows = arr(r.data);
    rows.forEach(x => {
      const tr = document.createElement("tr");
      cellTd(tr, stamp(x.at)); cellTd(tr, x.actor_email || "—"); cellTd(tr, x.action); cellTd(tr, String(x.target == null ? "" : x.target).slice(0, 40));
      let d = ""; try { d = x.detail ? JSON.stringify(x.detail) : ""; } catch (e) { d = ""; }
      const dc = cellTd(tr, d.length > 160 ? d.slice(0, 160) + "…" : d); dc.style.whiteSpace = "normal"; dc.style.minWidth = "200px"; if (d.length > 160) dc.title = d;
      body.appendChild(tr);
    });
    if (!rows.length) { const tr = document.createElement("tr"); const c = cellTd(tr, "No activity matches these filters."); c.colSpan = 5; body.appendChild(tr); }
  }
  EXT.audit = { load: async () => { auSetTab("ledger"); await loadAuditLedger(); } };

  /* ---------------- Wiring ---------------- */
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-ftab]").forEach(b => b.addEventListener("click", () => showFinTab(b.dataset.ftab)));
    document.querySelectorAll("[data-report]").forEach(b => b.addEventListener("click", () => report(b.dataset.report)));
    $("finRefresh").addEventListener("click", () => EXT.finance.load());
    $("reKind").addEventListener("change", loadRecon); $("reOpen").addEventListener("change", loadRecon);
    $("finForm").addEventListener("submit", async e => {
      e.preventDefault();
      const amount = Number($("finAmount").value);
      if (!Number.isFinite(amount) || amount <= 0) { setMsg("finMsg", "Enter an amount greater than zero.", "err"); return; }
      $("finSave").disabled = true;
      let receiptPath = null;
      const rf = $("finReceipt").files[0];
      if (rf) { try { receiptPath = await uploadFinanceReceipt(rf); } catch (err) { $("finSave").disabled = false; setMsg("finMsg", err.message, "err"); return; } }
      const r = await sb.rpc("naes_finance_add_entry", { p_type: $("finType").value, p_category: $("finCategory").value, p_description: $("finDesc").value,
        p_amount: amount, p_event_id: $("finEvent").value || null, p_date: $("finDate").value || null, p_receipt_path: receiptPath });
      $("finSave").disabled = false;
      if (r.error || (r.data && r.data.ok === false)) { if (receiptPath) sb.storage.from("finance-receipts").remove([receiptPath]); setMsg("finMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
      $("finReceipt").value = "";
      $("finAmount").value = ""; $("finDesc").value = ""; $("finCategory").value = "";
      await EXT.finance.load(); setMsg("finMsg", "Entry recorded.", "ok");
    });
    $("anAudience").addEventListener("change", () => { $("anEventWrap").style.display = $("anAudience").value === "event" ? "" : "none"; });
    $("anPublish").addEventListener("click", () => saveAnnouncement("published"));
    $("anDraft").addEventListener("click", () => saveAnnouncement("draft"));
    $("anClear").addEventListener("click", resetAnnouncement);
    $("anImage").addEventListener("change", () => {
      const f = $("anImage").files[0];
      if (!f) { $("anImagePrev").style.display = an.image ? "" : "none"; if (an.image) $("anImg").src = imgUrl(an.image); return; }
      $("anImg").src = URL.createObjectURL(f); $("anImagePrev").style.display = ""; $("anImgRemove").checked = false;
    });
    document.querySelectorAll("[data-atab]").forEach(b => b.addEventListener("click", () => auSetTab(b.dataset.atab)));
    $("auRefresh").addEventListener("click", () => { if (au.tab === "log") loadAuditLog(); else loadAuditLedger(); });
    $("auFilter").addEventListener("change", renderAudit); $("auSearch").addEventListener("input", renderAudit);
    $("auCsv").addEventListener("click", auCsv); $("alApply").addEventListener("click", loadAuditLog);
    $("finAttach").addEventListener("change", async () => {
      const f = $("finAttach").files[0]; if (!f || !attachTarget) return;
      setMsg("finMsg", "Uploading receipt…", "ok");
      let path; try { path = await uploadFinanceReceipt(f); } catch (err) { setMsg("finMsg", err.message, "err"); return; }
      const r = await sb.rpc("naes_finance_attach_receipt", { p_entry_id: attachTarget.id, p_path: path });
      if (r.error || (r.data && r.data.ok === false)) { sb.storage.from("finance-receipts").remove([path]); setMsg("finMsg", r.error ? friendly(r.error) : r.data.message, "err"); return; }
      await EXT.finance.load(); setMsg("finMsg", "Receipt attached.", "ok");
    });
    $("fbSearch").addEventListener("input", () => renderFeedback());
    $("fbExport").addEventListener("click", exportFeedback);
  });
})();
