/* NAES-OAU public announcement banner. Shows the most relevant live notice (pinned first),
   dismissible per notice. Text only, so announcement content can never inject markup. */
(function () {
  "use strict";
  if (typeof sb === "undefined") return;
  const DISMISS_KEY = "naes_ann_dismissed";
  const dismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]"); } catch (e) { return []; } };
  async function run() {
    const eventId = document.body.dataset.eventId || null;
    const { data, error } = await sb.rpc("naes_public_announcements", { p_event_id: eventId });
    if (error || !Array.isArray(data)) return;
    const gone = dismissed();
    const note = data.find(a => !gone.includes(a.id));
    if (!note) return;
    const bar = document.createElement("div");
    bar.className = "naes-ann"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Announcement");
    const text = document.createElement("div");
    const b = document.createElement("b"); b.textContent = note.title; text.appendChild(b);
    const p = document.createElement("span"); p.textContent = " " + note.body; text.appendChild(p);
    const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", "Dismiss announcement"); x.textContent = "×";
    x.addEventListener("click", () => { try { localStorage.setItem(DISMISS_KEY, JSON.stringify(gone.concat(note.id).slice(-50))); } catch (e) {} bar.remove(); });
    bar.appendChild(text); bar.appendChild(x);
    const st = document.createElement("style");
    st.textContent = ".naes-ann{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;padding:10px clamp(16px,4vw,64px);background:#35105e;color:#fff;font:600 13px/1.5 system-ui,sans-serif}.naes-ann b{color:#f0d995}.naes-ann span{font-weight:500}.naes-ann button{flex:none;min-width:32px;min-height:32px;border:0;border-radius:8px;background:#ffffff22;color:#fff;font-size:18px;cursor:pointer}.naes-ann button:focus-visible{outline:3px solid #f0d995}";
    document.head.appendChild(st);
    const header = document.querySelector("header");
    if (header && header.parentNode) header.parentNode.insertBefore(bar, header.nextSibling); else document.body.prepend(bar);
  }
  run().catch(() => {});
})();
