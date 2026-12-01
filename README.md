# FieldPlan

Work order processing, planning, a mechanic app, quotations, invoicing, bank integration and backups,
for installation and sunblind companies. FieldPlan is a **Windows app**. Mechanics use it as an app on their phone.

## Installing (for the company)

**Download:** the newest installer is always at https://github.com/Fearless96/fieldplan/releases/latest

You need **one main computer** and any number of **workstations**.

1. **Main computer** (an office PC that is usually on): run `FieldPlan-Setup-x.y.z.exe` and choose **Main computer**.
   - Choose **what kind of company** you have (Landscaping, Installer, IT, Sunblind control or Other) and the **company language**. This is asked only once and fills in suitable work order types, items and data sheets.
   - Choose a **second backup location** (USB disk, NAS or OneDrive/Dropbox folder). Backups are also copied there automatically.
   - FieldPlan starts with Windows and keeps running in the system tray (next to the clock), also when its window is closed.
2. **Other office computers**: run the same installer and choose **Workstation**. FieldPlan finds the main computer on the network by itself.
3. **Sign in** with `admin` / `admin123`. Change this password right away (Users & permissions).
4. **Mechanics outside the office** (4G/5G): open **Remote access** and choose **Free permanent address via Tailscale**. Install Tailscale (free) on the main computer, sign in once, and press *Save & connect*. You get a fixed `https://…ts.net` address, with no domain, no subscription and no router settings. (A permanent address on your own domain via Cloudflare is also possible.) Mechanics scan the QR code, sign in once and choose **"Add to Home Screen"**. FieldPlan then works like an app on their phone, keeps them signed in for 7 days, and shows the downloaded agenda even without a connection.
5. **Coming from Admicom/Admicon or Excel?** Use **Import data**. Import customers first, then objects, items and work orders.

Windows may show "Windows protected your PC" the first time (the installer is not code-signed yet). Click **More info → Run anyway**.

## Multiple people at the same time

Any number of people can work at once, in different departments: on workstations, in the browser, and on phones.
On one computer you can also open several windows (**＋ Window** or Ctrl+Shift+N), each signed in as a different user. For example, the planner and the administration can use the same computer side by side.

## Updates

Went something wrong after an update? **Updates → Version history & going back** reinstalls an earlier version safely (safety backup first, checked installer, your data is kept, updates pause until you resume them).

Publishing an update is one command (see **RELEASING.md**). Every FieldPlan app then shows *"Update available — Install now / Later / Skip"*, and the user decides when to install. On the main computer, a backup is made automatically before installing. Phones get the new version automatically.

## Backups

Choose how often a backup is made under **Backups** (standard: once every 24 hours).

- Automatic every **15 minutes** when something changed, and at least once an hour, with an integrity check.
- Kept: everything from the last 24 hours, one per day for 30 days, and one per week for 6 months.
- A copy goes to the **second location** (USB, NAS or cloud folder). If that location is unreachable, **Backups** shows a warning.
- A backup is always made before an update and before a restore.
- To restore, go to **Backups → Restore**. FieldPlan restarts by itself. You can also restore from the USB or NAS copy on a new computer.

## Features

| Area | What |
|---|---|
| Work orders | Created by the office, imported, or from a quotation. Any employee (mechanic, planner, administration, allround office worker, calculator) can be assigned, several per work order, who see each other's work. Internal notes for the office. The office can shorten the text the customer sees. The customer signs on the phone. |
| Planning | Planning board with drag & drop (week and day view), and a personal agenda for each mechanic |
| Objects / locations | All information per location, technical data and measurements, full history, attachments |
| Measurements | Forms for awnings, roller shutters, screens, indoor blinds and general use. Types, models, sizes, motor and end-limit settings, sensors, fabric codes. Forms can be changed under **Measurement forms**. Mechanics fill them in on the phone; you choose per measurement whether it shows on the customer's work order. |
| Quotations / invoices | Your own titles (e.g. *Proforma invoice*, *Offerte zonwering*), your own number formats (`INV-{YY}{MM}-{SEQ3}`), and the number can be changed per document. Custom layouts with logo, header and footer. |
| Payment hold | Put customers who don't pay on hold, manually or automatically after X days overdue. Blocks new work and planning; mechanics see a warning. Released automatically once paid (optional). |
| Bank | Import CAMT.053 / MT940 / CSV with automatic matching, SEPA direct debit, payment QR on invoices |
| Users | Only the system administrator creates profiles, sets permissions per profile and **resets passwords** (temporary password, must be changed at the next sign-in). Accounts can be blocked. Brute-force protection on the login. |
| Import | Excel (.xlsx) and CSV. Recognises Dutch and English column names. Includes a test run. |
| Hours | Registered per quarter (0.25 = 15 min). Filled in automatically from start and end time, including past midnight. |
| Data sheets | Your own sheet designer: sections, fields, units, widths and required fields, with a live preview. Filled and empty sheets can be printed or saved as PDF. |
| Manuals | Knowledge base in folders (per brand / type of system) with the FieldPlan manual, links to official manufacturer manuals (Somfy, WAREMA, Vestamatic, Tedsen) with offline copies, your own product manuals and PDF attachments. Also in the mechanic app; articles can be office-only. |
| Password vault | Encrypted (AES-256) codes and passwords, linked to a customer, location and/or person (with a private "Personal" option), optionally shared with the mechanics who have a job there. Every view is logged. |
| Messages | Chat person to person, in groups, in the "Everyone" channel and per work order. Live delivery with notifications and unread counters; photos and files, replies, read receipts. |
| Light / dark | Light, Dark or Automatic (follows Windows or the phone), remembered per user. |
| Company type | Chosen once at the first setup: Landscaping, Installer, IT, Sunblind control (starter items from Somfy, WAREMA/Optisol, Tedsen, Vestamatic, Halenco, Zisco and Defa Controls, relay box / motor controller data sheet) or Other. |
| Languages | Dutch, English, Spanish, German, Polish and French. Company language for printed documents and as default; every user can pick their own. Your own items, forms and texts stay in the language you typed them in. |
| Email | Each user links an own mailbox (or the company account is used). Invoices, quotations, reminders, appointment confirmations, completed work orders (PDF) and letters; replies are recognised and stored with the record. |
| Overdue payments | Popup in Payment holds asks how to continue (reminder, letter, hold, arrangement, collection). Reminder letters in three levels are drafted automatically and checked before sending. |
| Customer forms | Your own new-customer form, sent by email with a key; filled in online or by replying, processed automatically into a customer and location. |
| Archive | Archive finished records (manually or automatically) and restore them with one click. |
| Inventory | Stock per item with minimum, order quantity and location; low stock at the top and on the dashboard; received / issued / counted with history; materials on work orders deducted automatically. |
| Information | The (i) button on every page and form explains what each field is for and what is required. |
| Clear errors | Problems point at the field that needs attention, never a technical database message. |

## For developers

```bash
npm install
npm run desktop       # run the Windows/desktop app from source
npm start             # server only (http://localhost:3000), e.g. for a Linux server
npm run build:win     # build release/FieldPlan-Setup-x.y.z.exe
npm version patch && git push --follow-tags   # GitHub builds & publishes the update (see RELEASING.md)
```

```
desktop/          Electron app: main computer / workstation, setup wizard, tray, updates, multiple windows
server.js         API, permissions, print views
lib/              database & migrations, backups, remote access (Cloudflare Tunnel), import (+ xlsx reader),
                  discovery on the network, bank (CAMT/MT940/SEPA), document rendering, permissions
public/           the app (office, planning, mechanic app, offline support / service worker)
scripts/          release.js (installer + publishing), build-exe.js (single-file server .exe)
```
