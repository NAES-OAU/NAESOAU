/* NAES-OAU student portal. Uses the rate-limited naes_student_portal function:
   a student sees only their own record, after matching matric number + registered phone. */
(function () {
  "use strict";
  const SEEN_KEY = "naes_ann_seen";
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = String(text); if (cls) e.className = cls; return e; };
  const arr = v => (Array.isArray(v) ? v : []);
  const when = v => v ? new Date(v).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const day = v => v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const STATUS = { approved: ["Paid", "ok"], pending: ["Awaiting approval", "warn"], rejected: ["Rejected - please resubmit", "bad"], unpaid: ["Not yet paid", "bad"], free: ["Free ticket", "ok"] };
  let current = null;

  function seen() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"); } catch (e) { return []; } }
  function markSeen(ids) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(new Set(seen().concat(ids))).slice(-100))); } catch (e) {} }

  function statusPill(key) { const s = STATUS[key] || [key, ""]; return el("span", s[0], "pt-status " + s[1]); }

  function render(d) {
    $("ptLogin").hidden = true; $("ptView").hidden = false;
    $("ptName").textContent = d.profile.full_name;
    $("ptSub").textContent = d.profile.reg_no + " · " + (d.profile.level || "");
    const prof = $("ptProfile"); prof.textContent = "";
    [["Matric / registration number", d.profile.reg_no], ["Level", d.profile.level], ["Email", d.profile.email || "Not provided"], ["WhatsApp number", d.profile.phone_hint]].forEach(([k, v]) => {
      const box = el("div"); box.appendChild(el("dt", k)); box.appendChild(el("dd", v || "—")); prof.appendChild(box);
    });

    const dues = $("ptDues"); dues.textContent = "";
    const st = d.dues.status;
    const line = el("p"); line.appendChild(document.createTextNode((d.dues.session ? "Session " + d.dues.session + " · " : "") + "Amount due " + naira(d.dues.amount_due) + "  ")); line.appendChild(statusPill(st)); dues.appendChild(line);
    const act = el("p");
    if (st === "approved") { const a = el("a", "Download my receipt", "btn"); a.href = "receipt.html"; act.appendChild(a); }
    else if (st === "pending") act.appendChild(el("span", "Your receipt is with the executives. Check back soon.", "hint"));
    else { const a = el("a", st === "rejected" ? "Submit a new receipt" : "Pay my dues", "btn"); a.href = "pay.html"; act.appendChild(a); }
    dues.appendChild(act);

    const ann = $("ptAnn"); ann.textContent = ""; const seenIds = seen(); let fresh = 0;
    arr(d.announcements).forEach(a => {
      const isNew = !seenIds.includes(a.id); if (isNew) fresh++;
      const n = el("div", null, "pt-note" + (a.pinned ? " pin" : ""));
      n.appendChild(el("b", (a.pinned ? "📌 " : "") + a.title)); n.appendChild(el("small", day(a.publish_at) + (isNew ? " · New" : "")));
      n.appendChild(el("p", a.body)); ann.appendChild(n);
    });
    if (!arr(d.announcements).length) ann.appendChild(el("p", "No notices right now.", "hint"));
    const badge = $("ptNew"); badge.hidden = !fresh; badge.textContent = fresh + " new";
    markSeen(arr(d.announcements).map(a => a.id));

    const tix = $("ptTickets"); tix.textContent = "";
    const grid = el("div", null, "pt-tix");
    arr(d.tickets).forEach(t => {
      const c = el("div", null, "pt-tk");
      c.appendChild(el("h3", t.event_title)); c.appendChild(el("p", day(t.event_date) + (t.venue ? " · " + t.venue : ""), "hint"));
      const key = t.checked_in_at ? "approved" : t.payment_status;
      const p = el("p"); p.appendChild(statusPill(key === "approved" && t.checked_in_at ? "approved" : key)); if (t.checked_in_at) p.appendChild(document.createTextNode("  Checked in " + when(t.checked_in_at))); c.appendChild(p);
      if (t.ticket_code && ["approved", "free"].includes(t.payment_status)) {
        const qr = el("div", null, "pt-qr"); qr.setAttribute("role", "img"); qr.setAttribute("aria-label", "Ticket QR code for " + t.event_title);
        c.appendChild(qr);
        if (typeof QRCode !== "undefined") new QRCode(qr, { text: t.ticket_code, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M });
        else qr.textContent = t.ticket_code;
      } else if (t.payment_status === "pending") c.appendChild(el("p", "Upload your payment receipt on the Events page so it can be approved.", "hint"));
      grid.appendChild(c);
    });
    if (arr(d.tickets).length) tix.appendChild(grid); else tix.appendChild(el("p", "You have no event tickets yet.", "hint"));

    const body = $("ptPays"); body.textContent = "";
    arr(d.payments).forEach(p => {
      const tr = document.createElement("tr");
      [p.session, naira(p.amount), p.method === "cash" ? "Cash" : "Bank transfer"].forEach(v => tr.appendChild(el("td", v)));
      const s = el("td"); s.appendChild(statusPill(p.status)); tr.appendChild(s);
      tr.appendChild(el("td", day(p.submitted_at)));
      const r = el("td");
      if (p.status === "approved") { const a = el("a", "Get receipt (" + recNo({ id: String(p.payment_id) }) + ")"); a.href = "receipt.html"; r.appendChild(a); } else r.textContent = "—";
      tr.appendChild(r); body.appendChild(tr);
    });
    if (!arr(d.payments).length) { const tr = document.createElement("tr"); const c = el("td", "No payments yet."); c.colSpan = 6; tr.appendChild(c); body.appendChild(tr); }
    $("ptView").scrollIntoView({ block: "start" });
  }

  async function open(reg, phone, remember) {
    lock("ptBtn", "Opening…");
    try {
      const { data, error } = await sb.rpc("naes_student_portal", { p_reg_no: reg, p_phone: phone });
      if (error) {
        const m = String(error.message || "");
        say("ptMsg", m.includes("TOO_MANY_ATTEMPTS") ? LOCK : /PGRST202|42883|could not find the function/i.test((error.code || "") + m) ? "The student portal is not switched on yet. Please contact the site administrator." : "We could not open your portal. Check your connection and try again.", "err");
        return false;
      }
      if (!data || data.ok === false) { say("ptMsg", (data && data.message) || "No registration matches those details.", "err"); return false; }
      current = { reg, phone };
      if (remember) setStudent(reg, phone);
      say("ptMsg", "", ""); render(data); return true;
    } finally { unlock("ptBtn"); }
  }

  $("ptForm").addEventListener("submit", e => {
    e.preventDefault();
    const reg = normReg($("ptReg").value), phone = $("ptPhone").value.trim();
    if (!reg || phone.replace(/\D/g, "").length < 10) { say("ptMsg", "Enter your matric number and the WhatsApp number you registered with.", "err"); return; }
    open(reg, phone, $("ptKeep").checked);
  });
  $("ptOut").addEventListener("click", () => { clearStudent(); current = null; $("ptView").hidden = true; $("ptLogin").hidden = false; $("ptPhone").value = ""; $("ptReg").focus(); });

  const saved = getStudent();
  if (saved) { $("ptReg").value = saved.reg; $("ptPhone").value = saved.phone; $("ptKeep").checked = true; open(saved.reg, saved.phone, true); }
})();
