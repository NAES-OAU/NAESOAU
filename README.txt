NAES-OAU EVENT & TICKET MANAGEMENT — DEPLOYMENT

Files in this bundle:
- event-admin.html / event-admin.js: executive event management interface
- menu.js: shared sidebar Events & Tickets icon/link and global light/dark switch
- naes-theme.js: safe shared theme initializer (keeps the same localStorage key)
- event-flyers-storage.sql: public flyer bucket + admin-only upload policies

DEPLOY
1. Upload event-admin.html, event-admin.js, menu.js and naes-theme.js to the same website folder as index.html. Do not overwrite your existing naes-theme.css if it is already deployed; the event manager has its own matching light/dark styles.
2. Replace the existing menu.js with the supplied menu.js. It injects Events & Tickets into every page that uses the shared menu.js and adds Event Management on admin.html / event-admin.html. It also creates a persistent light/dark toggle.
3. Run event-flyers-storage.sql once in Supabase SQL Editor. This creates the public event-flyers bucket; uploads are restricted to signed-in users with the existing admins permission.
4. Open https://YOUR-SITE/event-admin.html and sign in with an executive account that has the existing admins permission.
5. Create an event and choose Save as Draft or Save & Publish. Published events appear on events.html.

IMPORTANT
- The existing naes_events, naes_event_tickets tables and RPCs must already be installed (the SQL setup from the previous step).
- This page uses the existing my_access() RPC and checks for the admins permission. It does not enable or require 2-factor authentication.
- Student eligibility remains an existing registrations record matching registration number + phone. No dues payment is required.
- Event ticket payments remain separate from the membership dues payments table.
- Keep the student events.html / events.js files deployed in the same folder.
- Ensure all pages that should show the sidebar include menu.js. Existing pages should keep their current naes-theme.css link so the global dark palette is applied. The supplied naes-theme.js is safe to use with the new menu.js; it will not bind the toggle twice.
