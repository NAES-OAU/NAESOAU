NAES-OAU Executive Dashboard and Event Payment Review

Files in this package:
- admin.html       Existing Executive Dashboard layout, with Director of Socials role and a permission-controlled Event Payments shortcut.
- admin.js         Existing dashboard logic retained, with only the Director of Socials role label and Event Payments shortcut visibility added.
- event-admin.html Event management page with a separate restricted payment-review workspace.
- event-admin.js   Role-aware event administration and receipt-review logic.

Deployment:
1. Back up the current admin.html and admin.js.
2. Upload/replace admin.html and admin.js in the same folder as your existing portal files.
3. Upload event-admin.html and event-admin.js into that same folder.
4. Keep common.js, menu.js, naes-theme.js, style.css, logo.png, and your other existing portal assets in place.

Access:
- Administrators with the existing 'admins' permission retain event creation, editing, publishing, ticket management and QR check-in.
- Treasurer and Director of Socials with 'event_payments_review' see only pending event-payment receipts and approve/reject actions.
- Reviewers cannot access event creation, event editing/cancellation, or QR check-in from this page.
- Receipt approval should happen only after confirming the transfer has arrived in the NAES-OAU PalmPay account.

The SQL role/payment-review setup was already confirmed successful in the previous step; it is not repeated in this ZIP.
