
/* NAES-OAU Events & Tickets
   Uses the existing Supabase client created by common.js.
*/
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const state = {
    events: [],
    selectedEvent: null
  };

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function normalizeReg(value) {
    if (typeof normReg === "function") return normReg(value);
    return String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  }

  function showMessage(id, message, type = "") {
    const el = $(id);
    if (!el) return;
    el.textContent = message || "";
    el.className = "event-message" + (type ? " " + type : "");
  }

  function setBusy(buttonId, busy, busyText, normalText) {
    const button = $(buttonId);
    if (!button) return;
    button.disabled = busy;
    button.textContent = busy ? busyText : normalText;
  }

  function unwrap(value) {
    if (Array.isArray(value)) return value[0] ?? null;
    return value ?? null;
  }

  function formatDate(value) {
    if (!value) return "Date to be announced";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short"
    });
  }

  function formatMoney(value) {
    const amount = Number(value || 0);
    if (!amount) return "Free";
    return "₦" + amount.toLocaleString("en-NG");
  }

  function getEventId(event) {
    return event?.id || event?.event_id || "";
  }

  function eventCard(event) {
    const id = getEventId(event);
    const flyer = event.flyer_url
      ? `<img class="event-flyer" src="${escapeHTML(event.flyer_url)}" alt="${escapeHTML(event.title)} flyer" loading="lazy">`
      : "";
    const description = event.description
      ? `<p class="event-description">${escapeHTML(event.description)}</p>`
      : "";
    const venue = event.venue || "Venue to be announced";

    return `
      <article class="event-card">
        ${flyer}
        <div class="event-content">
          <h3>${escapeHTML(event.title || "NAES-OAU Event")}</h3>
          ${description}
          <div class="event-meta">
            <span>📅 <span>${escapeHTML(formatDate(event.event_date))}</span></span>
            <span>📍 <span>${escapeHTML(venue)}</span></span>
            <span>⏳ <span>Registration deadline: ${escapeHTML(formatDate(event.registration_deadline))}</span></span>
          </div>
          <div class="event-price">${escapeHTML(formatMoney(event.ticket_price))}</div>
          <button type="button" data-event-id="${escapeHTML(id)}">Register for this Event</button>
        </div>
      </article>
    `;
  }

  async function loadEvents() {
    const container = $("eventsList");
    container.innerHTML = '<div class="empty-state">Loading available events...</div>';

    try {
      const { data, error } = await sb
        .from("naes_events")
        .select("*")
        .eq("status", "published")
        .order("event_date", { ascending: true });

      if (error) throw error;

      state.events = data || [];

      if (!state.events.length) {
        container.innerHTML = '<div class="empty-state">There are no published events at the moment. Please check again later.</div>';
        return;
      }

      container.innerHTML = state.events.map(eventCard).join("");

      container.querySelectorAll("[data-event-id]").forEach((button) => {
        button.addEventListener("click", () => {
          const event = state.events.find(
            item => String(getEventId(item)) === button.dataset.eventId
          );
          if (!event) return;

          state.selectedEvent = event;
          $("selectedEventId").value = getEventId(event);

          showMessage(
            "registerMessage",
            `Selected: ${event.title}. Enter your contact details below to continue.`
          );

          $("registrationPanel").scrollIntoView({
            behavior: "smooth",
            block: "start"
          });
        });
      });
    } catch (error) {
      console.error("Could not load NAES-OAU events:", error);
      container.innerHTML = '<div class="empty-state">Events could not be loaded right now. Please refresh the page and try again.</div>';
    }
  }

  async function registerForEvent(event) {
    event.preventDefault();

    const eventId = $("selectedEventId").value;
    const fullName = $("ticketFullName").value.trim();
    const regNo = normalizeReg($("memberRegNo").value);
    const phone = $("memberPhone").value.trim();
    const email = $("memberEmail").value.trim();

    if (!eventId) {
      showMessage("registerMessage", "Please select an event first.", "err");
      return;
    }

    if (!fullName || !phone) {
      showMessage("registerMessage", "Enter your full name and a valid phone number. Matric number is optional.", "err");
      return;
    }

    if (typeof sb === "undefined" || !sb?.rpc) {
      showMessage("registerMessage", "The connection is not ready. Refresh the page and try again.", "err");
      return;
    }

    setBusy("registerTicketBtn", true, "Reserving ticket...", "Continue to Ticket Registration");
    showMessage("registerMessage", "Creating your ticket reservation...");

    try {
      const { data, error } = await sb.rpc("naes_event_register", {
        p_event_id: eventId,
        p_full_name: fullName,
        p_reg_no: regNo,
        p_phone: phone,
        p_email: email || null
      });

      if (error) throw error;

      const result = unwrap(data) || {};
      if (result.ok === false) throw new Error(result.message || "Ticket reservation could not be completed.");
      const lookupCode = normalizeReg(result.lookup_code || regNo);
      if (!lookupCode) throw new Error("The booking code was not returned. Please try again.");
      $("paymentLookupCode").value = lookupCode;
      $("retrieveRegNo").value = lookupCode;
      $("retrievePhone").value = phone;
      const ticketId = result.ticket_id || result.id || result.ticket?.id || "";
      const ticketCode = result.ticket_code || result.code || result.ticket?.ticket_code || "";
      const paymentStatus = String(
        result.payment_status || result.status || result.ticket?.payment_status || ""
      ).toLowerCase();

      $("paymentTicketId").value = ticketId || "";

      if (paymentStatus === "free" || Number(state.selectedEvent?.ticket_price || 0) === 0) {
        showMessage(
          "registerMessage",
          (result.message || "Your free ticket registration was submitted.") + (result.is_member ? "" : "\nYour guest booking code is: " + lookupCode + "\nSave this code with your phone number to retrieve your ticket."),
          "ok"
        );
        $("paymentBox").style.display = "none";
        $("retrieveRegNo").value = lookupCode;
        $("retrievePhone").value = phone;
        await retrieveTickets(null, lookupCode, phone);
      } else {
        $("paymentBox").style.display = "block";
        showMessage(
          "registerMessage",
          (result.message || "Your ticket reservation has been created.") + (result.is_member ? "" : "\nYour guest booking code is: " + lookupCode + "\nSave this code with your phone number to retrieve your ticket."),
          "ok"
        );
        $("paymentBox").scrollIntoView({ behavior: "smooth", block: "center" });
      }

      if (ticketCode && paymentStatus !== "free") {
        $("retrieveRegNo").value = lookupCode;
        $("retrievePhone").value = phone;
        await retrieveTickets(null, lookupCode, phone);
      }
    } catch (error) {
      console.error("Event registration failed:", error);
      const message = String(error?.message || "");

      if (/duplicate|unique|already registered/i.test(message)) {
        showMessage(
          "registerMessage",
          "A ticket reservation already exists for these details. Use Retrieve My Tickets below with your matric number or guest booking code and phone number.",
          "err"
        );
      } else if (/deadline|closed|expired|not open/i.test(message)) {
        showMessage("registerMessage", "Registration for this event is closed.", "err");
      } else if (/limit|sold out|capacity/i.test(message)) {
        showMessage("registerMessage", "The ticket limit for this event has been reached.", "err");
      } else if (message) {
        showMessage("registerMessage", message, "err");
      } else {
        showMessage(
          "registerMessage",
          "We could not complete the ticket registration. Please try again. If the problem continues, contact an NAES-OAU executive.",
          "err"
        );
      }
    } finally {
      setBusy("registerTicketBtn", false, "", "Continue to Ticket Registration");
    }
  }

  async function submitPaymentReceipt(event) {
    event.preventDefault();

    const ticketId = $("paymentTicketId").value;
    const regNo = normalizeReg($("paymentLookupCode").value || $("memberRegNo").value);
    const phone = $("memberPhone").value.trim();
    const fileInput = $("paymentReceipt");
    const file = fileInput?.files?.[0];

    if (!ticketId) {
      showMessage("paymentMessage", "The ticket reservation ID was not returned. Please complete ticket registration again.", "err");
      return;
    }
    if (!file) {
      showMessage("paymentMessage", "Please select your payment receipt.", "err");
      return;
    }

    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!allowedTypes.includes(file.type)) {
      showMessage("paymentMessage", "Unsupported file type. Upload a JPG, PNG, WebP or PDF receipt.", "err");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage("paymentMessage", "The receipt is larger than 2 MB. Please choose a smaller file.", "err");
      return;
    }

    const safeName = file.name.normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_+/g, "_")
      .slice(-100);
    const filePath = `${ticketId}/${Date.now()}-${safeName}`;

    setBusy("submitPaymentBtn", true, "Uploading receipt...", "Upload Payment Receipt");
    showMessage("paymentMessage", "Uploading your receipt securely. Please wait...");

    try {
      const { error: uploadError } = await sb.storage
        .from("event-payment-proofs")
        .upload(filePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type
        });

      if (uploadError) throw uploadError;

      const { error: attachError } = await sb.rpc("naes_event_attach_receipt", {
        p_ticket_id: ticketId,
        p_reg_no: regNo,
        p_phone: phone,
        p_receipt_path: filePath
      });

      if (attachError) {
        await sb.storage.from("event-payment-proofs").remove([filePath]);
        throw attachError;
      }

      fileInput.value = "";
      showMessage(
        "paymentMessage",
        "Your payment receipt has been submitted successfully. An authorised executive will verify the payment. Your QR ticket will appear after approval.",
        "ok"
      );

      $("retrieveRegNo").value = regNo;
      $("retrievePhone").value = phone;
      await retrieveTickets(null, regNo, phone);
    } catch (error) {
      console.error("Event payment receipt submission failed:", error);
      showMessage(
        "paymentMessage",
        "We could not upload or attach your receipt. Check the file and your connection, then try again. If the problem continues, contact an NAES-OAU executive.",
        "err"
      );
    } finally {
      setBusy("submitPaymentBtn", false, "", "Upload Payment Receipt");
    }
  }

  function renderTicket(ticket, index) {
    const title = ticket.event_title || ticket.title ||
      ticket.event?.title || "NAES-OAU Event";
    const venue = ticket.venue || ticket.event?.venue || "";
    const date = ticket.event_date || ticket.event?.event_date || "";
    const status = String(ticket.payment_status || "pending").toLowerCase();
    const code = ticket.ticket_code || "";
    const checkedIn = Boolean(ticket.checked_in_at);

    let statusLabel = status;
    if (status === "approved" || status === "free") statusLabel = "Confirmed";
    if (status === "pending") statusLabel = "Awaiting payment approval";
    if (status === "rejected") statusLabel = "Payment rejected";

    const qrId = "ticketQr" + index;
    const codeMarkup = code
      ? `<div class="ticket-qr"><div id="${qrId}" aria-label="Ticket QR code"></div><div><div class="ticket-code">${escapeHTML(code)}</div><p class="ticket-note">Present this QR code at the event entrance. Keep your ticket code private.</p></div></div>`
      : `<p class="ticket-note">Your QR ticket will appear here after your payment is approved.</p>`;

    return `
      <article class="my-ticket">
        <h3>${escapeHTML(title)}</h3>
        <span class="ticket-status">${escapeHTML(statusLabel)}</span>
        <p class="ticket-note">${ticket.is_member === false ? "Guest booking" : "NAES-OAU member booking"}</p>
        <p class="ticket-note">${date ? "Date: " + escapeHTML(formatDate(date)) : ""}${venue ? "<br>Venue: " + escapeHTML(venue) : ""}</p>
        ${checkedIn ? '<p class="ticket-note"><strong>Entry recorded:</strong> This ticket has already been checked in.</p>' : ""}
        ${codeMarkup}
      </article>
    `;
  }

  async function retrieveTickets(event, suppliedReg, suppliedPhone) {
    if (event) event.preventDefault();

    const regNo = normalizeReg(suppliedReg || $("retrieveRegNo").value);
    const phone = String(suppliedPhone || $("retrievePhone").value).trim();

    if (!regNo || !phone) {
      showMessage("retrieveMessage", "Enter your matric number or guest booking code and the phone number used for the booking.", "err");
      return;
    }

    setBusy("retrieveTicketsBtn", true, "Searching...", "Find My Tickets");
    showMessage("retrieveMessage", "Checking your booking code and searching for tickets...");
    $("myTickets").innerHTML = "";

    try {
      const { data, error } = await sb.rpc("naes_event_my_tickets", {
        p_reg_no: regNo,
        p_phone: phone
      });

      if (error) throw error;

      let tickets = data;
      if (tickets && !Array.isArray(tickets)) {
        tickets = tickets.tickets || tickets.data || [tickets];
      }
      tickets = Array.isArray(tickets) ? tickets : [];

      if (!tickets.length) {
        showMessage(
          "retrieveMessage",
          "No event tickets were found for that booking code and phone number.",
          "err"
        );
        return;
      }

      $("myTickets").innerHTML = tickets.map(renderTicket).join("");

      tickets.forEach((ticket, index) => {
        const code = ticket.ticket_code || "";
        const target = $("ticketQr" + index);

        if (code && target && typeof QRCode !== "undefined") {
          new QRCode(target, {
            text: code,
            width: 150,
            height: 150,
            correctLevel: QRCode.CorrectLevel.M
          });
        }
      });

      showMessage("retrieveMessage", "Your ticket information has been retrieved.", "ok");
    } catch (error) {
      console.error("Could not retrieve event tickets:", error);
      showMessage(
        "retrieveMessage",
        "We could not retrieve your tickets. Check your booking code and phone number and try again.",
        "err"
      );
    } finally {
      setBusy("retrieveTicketsBtn", false, "", "Find My Tickets");
    }
  }

  function start() {
    if (typeof sb === "undefined" || !sb) {
      console.error("Supabase client 'sb' was not found. Check common.js and script order.");
      showMessage(
        "registerMessage",
        "The page could not connect to the database. Please refresh or contact the site administrator.",
        "err"
      );
      return;
    }

    $("eventRegisterForm").addEventListener("submit", registerForEvent);
    $("eventPaymentForm").addEventListener("submit", submitPaymentReceipt);
    $("retrieveTicketsForm").addEventListener("submit", retrieveTickets);

    loadEvents();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
