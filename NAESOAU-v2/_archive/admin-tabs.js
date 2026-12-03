
/* NAES-OAU Executive Dashboard — Internal Tabs */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  const data = $("data");
  const students = $("secStudents");
  const feedback = $("secFeedback");
  const executives = $("secExec");
  const settings = $("secSettings");

  if (!data || !students || !feedback || !executives || !settings) return;

  /* Create the dashboard workspace */
  const workspace = document.createElement("div");
  workspace.className = "admin-workspace";

  const tabs = document.createElement("nav");
  tabs.className = "admin-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Executive dashboard sections");

  const panels = document.createElement("div");
  panels.className = "admin-panels";

  const definitions = [
    { id: "overview", label: "Overview" },
    { id: "members", label: "Members & Payments", source: students },
    { id: "feedback", label: "Feedback", source: feedback },
    { id: "executives", label: "Executive Management", source: executives },
    { id: "settings", label: "System Settings", source: settings }
  ];

  const panelMap = {};
  const buttonMap = {};

  /* Build the tab buttons and panels */
  definitions.forEach((item, index) => {
    const panel = document.createElement("section");
    panel.className = "admin-tab-panel";
    panel.id = "admin-panel-" + item.id;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", "admin-tab-" + item.id);
    panel.hidden = true;

    if (item.id === "overview") {
      const heading = document.createElement("h2");
      heading.className = "admin-section-heading";
      heading.textContent = "Overview & Dues Summary";
      panel.appendChild(heading);

      const summary = $("summary");
      if (summary) panel.appendChild(summary);
    } else {
      panel.appendChild(item.source);
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-tab";
    button.id = "admin-tab-" + item.id;
    button.textContent = item.label;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-selected", "false");
    button.tabIndex = -1;

    button.addEventListener("click", () => activate(item.id));

    button.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;

      event.preventDefault();

      const visible = definitions.filter(d => buttonMap[d.id] && !buttonMap[d.id].hidden);
      const current = visible.findIndex(d => d.id === item.id);

      let next = current;
      if (event.key === "ArrowRight") next = (current + 1) % visible.length;
      if (event.key === "ArrowLeft") next = (current - 1 + visible.length) % visible.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = visible.length - 1;

      const target = visible[next];
      if (target) {
        activate(target.id);
        buttonMap[target.id].focus();
      }
    });

    tabs.appendChild(button);
    panels.appendChild(panel);

    panelMap[item.id] = panel;
    buttonMap[item.id] = button;
  });

  workspace.appendChild(tabs);
  workspace.appendChild(panels);

  const message = $("dmsg");
  if (message && message.parentNode === data) {
    message.insertAdjacentElement("afterend", workspace);
  } else {
    data.appendChild(workspace);
  }

  /* Show only the selected section */
  let activeTab = null;

  function activate(id) {
    if (!panelMap[id] || buttonMap[id].hidden) return;

    activeTab = id;

    definitions.forEach(item => {
      const selected = item.id === id;

      panelMap[item.id].hidden = !selected;
      buttonMap[item.id].setAttribute("aria-selected", String(selected));
      buttonMap[item.id].tabIndex = selected ? 0 : -1;
      buttonMap[item.id].classList.toggle("active", selected);
    });
  }

  /* Respect the permissions already assigned by Supabase */
  function updateAvailableTabs() {
    definitions.forEach(item => {
      let allowed = true;

      if (item.id === "overview" || item.id === "members") {
        allowed = students.style.display !== "none";
      } else if (item.source) {
        allowed = item.source.style.display !== "none";
      }

      buttonMap[item.id].hidden = !allowed;
    });

    const activeStillAllowed =
      activeTab && buttonMap[activeTab] && !buttonMap[activeTab].hidden;

    if (!activeStillAllowed) {
      const first = definitions.find(item => !buttonMap[item.id].hidden);
      if (first) activate(first.id);
    }

    if (!definitions.some(item => !buttonMap[item.id].hidden)) {
      tabs.hidden = true;
    } else {
      tabs.hidden = false;
    }
  }

  /* Watch permission-based visibility changes from admin.js */
  const observer = new MutationObserver(updateAvailableTabs);

  [students, feedback, executives, settings].forEach(section => {
    observer.observe(section, {
      attributes: true,
      attributeFilter: ["style"]
    });
  });

  /* Initial state */
  updateAvailableTabs();

  const styles = document.createElement("style");
  styles.textContent = `
    .admin-workspace {
      width: 100%;
      margin-top: 20px;
      min-width: 0;
    }

    .admin-tabs {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      overflow-x: auto;
      overscroll-behavior-x: contain;
      padding: 5px 2px 13px;
      margin-bottom: 14px;
      scrollbar-width: thin;
      border-bottom: 1px solid var(--line, #e8e5f0);
    }

    .admin-tabs[hidden] {
      display: none !important;
    }

    .admin-tab {
      flex: 0 0 auto;
      min-height: 43px;
      padding: 10px 16px;
      border: 1px solid var(--line, #e8e5f0);
      border-radius: 12px;
      background: var(--surface, #fff);
      color: var(--ink, #21194a);
      font: 700 13px/1.2 'Plus Jakarta Sans', system-ui, sans-serif;
      cursor: pointer;
      white-space: nowrap;
      transition: background .18s ease, border-color .18s ease, color .18s ease;
    }

    .admin-tab:hover {
      border-color: var(--ink, #4b168f);
    }

    .admin-tab.active,
    .admin-tab[aria-selected="true"] {
      background: var(--ink, #2a1a77);
      color: #fff;
      border-color: var(--ink, #2a1a77);
    }

    .admin-tab:focus-visible {
      outline: 3px solid rgba(75, 22, 143, .25);
      outline-offset: 2px;
    }

    .admin-tab-panel {
      width: 100%;
      min-width: 0;
      animation: adminPanelIn .18s ease;
    }

    .admin-tab-panel[hidden] {
      display: none !important;
    }

    .admin-section-heading {
      margin: 8px 0 14px;
      color: var(--ink, #21194a);
      font-size: 22px;
      font-weight: 800;
    }

    .admin-tab-panel > div,
    .admin-tab-panel > form {
      max-width: 100%;
    }

    .admin-tab-panel .scroll {
      max-width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    @keyframes adminPanelIn {
      from { opacity: .65; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @media (max-width: 600px) {
      .admin-tabs {
        gap: 7px;
        margin-left: -2px;
        width: calc(100% + 4px);
      }

      .admin-tab {
        min-height: 41px;
        padding: 10px 13px;
        font-size: 12px;
      }

      .admin-section-heading {
        font-size: 19px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .admin-tab-panel {
        animation: none;
      }

      .admin-tab {
        transition: none;
      }
    }
  `;

  document.head.appendChild(styles);
})();
