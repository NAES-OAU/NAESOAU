NAES-OAU Executive Dashboard update

Files:
- admin.html: refreshed executive login and dashboard category layout
- admin.js: lazy-loading category navigation and dashboard logic

Deployment:
1. Back up the existing admin.html and admin.js.
2. Replace both files in the website root with these files.
3. Keep common.js, style.css, menu.js, logo.png and the existing Supabase configuration unchanged.

What changed:
- Modernised executive sign-in card.
- Added a responsive separate category column for Members & Dues, Speak Up, Executive Accounts, Settings and Event Tickets.
- Categories fetch their data only when opened; the initial dashboard no longer downloads every category at sign-in.
- Parallelised member/payment reads and photo/receipt signed-URL generation.
- Preserved existing Supabase authentication, MFA handling, permission checks, account roles, CRUD actions and existing dashboard sections.
- Added Director of Socials to the role label map.
