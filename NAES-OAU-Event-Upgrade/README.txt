NAES-OAU EXECUTIVE THEME + EVENT TICKETING UPDATE

CONTENTS
- admin.html / admin.js: Executive Dashboard with the plum-and-gold day theme, deep-plum night theme, and Day/Night controls at the far right of the header. The existing separate executive category rail is preserved.
- event-admin.html / event-admin.js: Event administration, event-specific reviewer appointments, receipt viewing, payment approval/rejection, and administrator-only QR check-in.
- events.html / events.js: Student/guest event registration, visible PalmPay account details, receipt upload, guest booking codes, and ticket retrieval.
- menu.js: Shared menu/theme script updated so pages with the Day/Night segmented control do not get a duplicate theme button.
- event-ticketing-update.sql: Supabase migration for guest registration and event-scoped payment reviewers.

INSTALLATION ORDER
1. Open Supabase SQL Editor and run the complete event-ticketing-update.sql script.
2. Confirm the SQL completes successfully.
3. Replace these website files with the matching files in this package:
   admin.html
   admin.js
   event-admin.html
   event-admin.js
   events.html
   events.js
   menu.js
4. Leave common.js, student.js, style.css, naes-theme.css, logo.png, and the Supabase project configuration unchanged.
5. Hard-refresh the website on desktop and phone after deployment.

WHAT CHANGES
- Day and Night controls are displayed at the right edge of the Executive Dashboard and Event Management headers. The selected mode is saved in the browser and shared between those two executive pages.
- The Executive Dashboard keeps its separate category rail and responsive phone/computer layout.
- Members and non-members can reserve event tickets. Name and phone are required; matric number and email are optional.
- A guest receives a GUEST-XXXXXXXXXXXX booking code. They must save it and use it with the same phone number to retrieve the ticket or attach a payment receipt.
- Paid-event instructions continue to show the PalmPay account. Students upload a receipt (JPG, PNG, WebP or PDF, max 2 MB); no transaction-reference field is used.
- Admins can select an event, view its registrations/payments, appoint an active executive as its payment reviewer, and remove that appointment.
- An appointed reviewer sees only the event(s) assigned to them and can view receipts and approve/reject those payments. They cannot create/edit/cancel events or check in QR tickets.
- Socials and Treasurer keep their existing role permissions, but event receipt access is now appointment-based. Appoint them to the specific event(s) they should review.
- Event administrators retain event creation, publishing, cancellation, full ticket visibility, and QR check-in.

IMPORTANT
- Keep the event-payment-proofs bucket private. The SQL migration replaces only SELECT policies for that bucket; existing student upload policies are left in place.
- Before approving a receipt, verify that the exact ticket amount has arrived in the NAES-OAU PalmPay account.
- Test with one existing member and one non-member guest. Also appoint a test executive to one event and verify they cannot see another event's payment queue.
- This package updates website files and provides SQL for you to run. It does not directly deploy files or execute SQL against your Supabase project.

The existing executive sign-in and MFA logic are retained; this update does not change the portal's authentication settings.
