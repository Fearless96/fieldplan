# Changelog

## 1.28.0
- **Corporation tax (vennootschapsbelasting / VPB) return.** A new "Corporation tax" tab in Bookkeeping prepares the yearly VPB return for a BV/NV. It takes the result before tax from your invoices and cost invoices (or an override figure from your accountant), lets you enter fiscal corrections (non-deductible costs as a plus, deductions such as the investment deduction as a minus) and the losses to carry forward from earlier years, then computes the taxable amount and the tax due using the official bracket rates — **19% up to €200,000 and 25.8% above** for 2023–2026 (15% / €395,000 for 2022), all in whole euros. Loss relief follows the rule that profit up to €1,000,000 is fully offset and only 50% of the profit above that, and the remaining carry-forward is shown.
- **File the VPB return.** Download it as XBRL or as a self-describing XML, or press "File corporation tax return" to prepare and log it. As with the VAT return, direct electronic submission to the Belastingdienst over Digipoort/SBR works once your own PKIoverheid services certificate is installed; until then FieldPlan prepares the file for Mijn Belastingdienst Zakelijk and never reports a return as filed unless it truly was.
- Added a "This company pays corporation tax" setting (Settings → Tax filing) so the return is only offered to companies it applies to.

## 1.27.4
- **Dutch tax compliance across the whole program.** The bookkeeping now uses the official Belastingdienst VAT codes and the complete set of aangifte rubrieken (1a–1e, 2a, 3a–3c, 4a–4b, 5a–5c), computed in whole euros exactly as the Tax Office requires. Invoices carry a VAT scenario (domestic, reverse charge, EU goods/installation, export, import) so each lands in the right rubriek automatically.
- **File your VAT return from FieldPlan.** The VAT return page shows every rubriek and can download the return as XBRL and as aangifte XML, the EU sales list as an ICP opgaaf, and the full year as an XAF 3.2 audit file for your accountant. A "File VAT return" button prepares and logs the return. Direct electronic submission to the Belastingdienst over Digipoort/SBR can be switched on in Settings → Tax filing once your own PKIoverheid services certificate is installed on the server; until then FieldPlan prepares the file for Mijn Belastingdienst Zakelijk and never reports a return as filed unless it truly was.
- **Change general ledger account numbers to the ones your bookkeeper uses — always.** Every GL account can be renumbered at any time, including the VAT, debtor, creditor and revenue accounts. FieldPlan tracks each account by its role, so the journal and the VAT return keep working the moment you renumber. The only thing it refuses is a number already used by another account.
- Added company RSIN to the company details for correct tax identification.

## 1.27.3
- **Send any FieldPlan email through your own web mail.** Every email the software prepares — invoices, quotations, payment reminders, appointment confirmations, completed work orders, dunning letters and plain forwards — now has a **🌐 Send via web mail** button next to the normal Send. It opens a ready-made new message in your own webmail (Outlook.com, Microsoft 365, Gmail, Yahoo…) with the recipient, subject and text already filled in; you just press Send there. This works even if you have not linked a mailbox for automatic sending.
- **Replies still find their way back.** Messages sent this way carry the FieldPlan key in the subject, so the customer's reply is still recognised and filed with the right customer, work order or invoice.
- **Attachments come along.** Any document that would be attached (the invoice/quotation/work-order PDF, etc.) is downloaded automatically so you can drop it into the web-mail message — no provider lets a link pre-attach files. Emails sent via web mail are shown with a 🌐 mark in the Sent list.

## 1.27.2
- **Webmail now renders fully — the blank white area is gone.** The embedded mailbox only painted at the top and left the rest of the page white, because the embedded view's own page height stayed stuck at a tiny default. The embed is now laid out so the mailbox fills the whole area top to bottom, and keeps filling when you resize or maximise the window. Verified by an automated Electron test (the embedded page's height now matches the panel exactly, with no gap, before and after resizing).

## 1.27.1
- **Webmail now fills the page properly.** The embedded mailbox on the Email page's **Webmail** tab was running past the bottom of the window, leaving a blank white strip. It now sizes itself to fit exactly to the bottom edge, and re-fits when you resize or maximise the window.

## 1.27.0
- **Version-number fix so updates arrive again.** Because of how versions are compared, "1.26.31" counted as *newer* than "1.26.4", so computers on 1.26.31 saw themselves as already up to date and never offered 1.26.4. This release carries the same changes as 1.26.4 (below) under a clearly newer number, so every computer updates to it. From now the numbering stays simple (1.27.0, 1.27.1, …).
- Includes everything from 1.26.4:
- **Your webmail, attached right inside the Email page.** The Email page has a new **Webmail** tab. In the installed FieldPlan app your mailbox (Hotmail / Outlook.com, Outlook (Microsoft 365), Gmail, iCloud or Yahoo) now opens *embedded in the page itself* instead of only in a separate pop-out window — pick a provider, and it stays signed in. You can still pop it out into its own window with the **↗ Window** button, and reload it with **↻**. In a normal browser (which can't frame webmail providers) it opens in a window as before.
- **The Email page opens on your incoming mail.** The default tab is now the replies tab, and it has been renamed from "Received replies" to **"Incoming mail"**, so you land straight on what came in.

## 1.26.31
- **Open your webmail right inside FieldPlan.** The "Sign in to email" window now has **"Or just open your webmail in a window"** with one-tap buttons for **Hotmail / Outlook.com, Outlook (Microsoft 365), Gmail, iCloud and Yahoo**. It opens the provider's own website — where you log in exactly as you normally would — so you can read and send straight away, using the information from the website itself. No app password or admin setup needed for this.
- **A real window on your PC, inside the app.** In the installed FieldPlan app these open in their own window that stays signed in (your login is remembered), so you reach your mailbox — or other web apps — through FieldPlan. In a normal browser they open in a new tab. The **"Webmail ↗"** button next to each linked address now opens the same way.
- Note: opening your webmail lets you use your mail by hand; it does not link the mailbox for FieldPlan's automatic e-mails (quotations, invoices, confirmations) — for that, use "Sign in with Microsoft/Google" or address + password.

## 1.26.3
- **"Sign in with Microsoft" now links your mailbox properly — no secret needed.** The Microsoft (and Google) sign-in now uses **PKCE**, so an administrator can register Microsoft as a simple **public client** (no client secret to create or manage) and the mailbox links correctly for sending and reading. This fixes sign-ins that previously failed after registering a secret-less app.
- **Reuses the account you're already signed in to on the PC.** In the installed app the sign-in opens in its own window on the same FieldPlan profile, so the Microsoft/Google account you already used is offered for one-click linking — you don't retype your password every time.
- **Clearer, accurate setup.** The administrator screen and the PDF guide now explain the two Microsoft options exactly: **without a secret** register the redirect under *Mobile and desktop applications* and turn on *Allow public client flows*; **with a secret** register it as a *Web* platform. They also note that linking is easiest on the main computer (where the redirect is `localhost`, which Google and Microsoft always accept).

## 1.26.2
- **Outlook.com / Hotmail now sign in correctly.** Personal Outlook.com, Hotmail, Live and MSN mailboxes can no longer be added with a password or app password — Microsoft switched that off in September 2024, so only **"Sign in with Microsoft"** works. The sign-in window now says this clearly when you pick Outlook / Hotmail (instead of showing a dead app-password link), and after signing in the mailbox is set up with the right sending server (`smtp-mail.outlook.com`) automatically, so sending actually works. Business Microsoft 365 mailboxes keep using `smtp.office365.com`.
- **Step-by-step sign-in guide (PDF).** A new clickable guide covers **every** provider — Gmail, Microsoft 365, Outlook.com / Hotmail, iCloud, Yahoo and other/custom domains — plus the one-time administrator setup for "Sign in with Google / Microsoft". The first page is an overview you can click through to jump straight to your provider. It's added to the **Manuals** database (with the PDF attached) and there's a **"Open the step-by-step sign-in guide"** link right on the e-mail sign-in window.
- **Note on testing.** Every provider's server settings and the Google/Microsoft web sign-in were verified end to end; actual mailbox log-ins must be done from the installed app, since a mailbox password is required.

## 1.26.1
- **Character size / scaling shows the names and the percentage again.** The picker options now read **"1 — Normal (100%)", "2 — Large (112%)", "3 — Larger (125%)", "4 — Extra large (140%)", "5 — Biggest (160%)"**, with the "Character size / scaling" label in front.
- **Sign in to email without an app password.** For **Gmail** and **Microsoft** (Office 365 / Outlook / Hotmail) you can now sign in the normal way: a **"Sign in with Google"** / **"Sign in with Microsoft"** button opens the provider's own web page, you log in there, and the mailbox is linked back automatically — no app password to create. This needs a one-time, free setup by the administrator (Settings → Email → *Sign in with Google / Microsoft*): register an app with Google/Microsoft and paste the keys; the exact redirect address to use is shown on screen. Plain email-address-and-password sign-in still works for all other mail servers, and iCloud/Yahoo keep the one-tap app-password link.
- **Clearer provider hint.** The app-password / web sign-in hint under the provider picker now names the provider you selected and only shows for that one, instead of appearing to belong to Gmail.

## 1.26.0
- **Character size / scaling now 1–5.** The text-size picker shows a clear **"Character size / scaling"** label and its options are now simply **1, 2, 3, 4, 5** (1 = normal) instead of "A Normal / A Large …".
- **Sign in to email with your own account.** Linking a mailbox now starts by picking your provider — **Gmail, Office 365, Outlook / Hotmail, iCloud or Yahoo** (or "Other") — and then just your email address and password; the mail servers are filled in and tested automatically. Because those providers block plain logins over mail, each one shows a one-tap **"Create an app password"** link straight to the right page. Custom/business domains are still detected automatically.

## 1.25.0
- **Separate companies, kept apart.** When you run more than one company under the same FieldPlan, each company's customers, objects, work orders, quotations, invoices, purchase orders and calculations are now walled off: a user only ever sees the data of the companies they are allowed to work in. Switching to a company you have no access to is refused, and you no longer even see other companies in the switcher.
- **The administrator decides who sees what.** On a user's profile (Users & permissions) there's a new **Company access** section: tick **Access to all companies** to give that account the full picture, or pick exactly which companies the account may open. Administrators always have access to everything. (With only one company this stays out of the way and nothing changes.)
- **Run FieldPlan on a server, connect workstations.** The setup already lets one computer be the **main computer (server)** and the others **workstations** that connect over the office network and sign in with each person's own account. Remote access now shows this computer's **network address** so you can set up a workstation in seconds (type the address, or let it find the server automatically). No data is stored on a workstation — everything lives on the server.

## 1.24.0
- **Calculations without a work order.** Pressing **+ New calculation** now asks what you want to make: a calculation **for a work order**, a plain **new calculation** (for a customer, not tied to a job yet), or a **quick non-binding estimate**. Every calculation still gets its own CALC number.
- **Quick non-binding estimate.** A fast way to price a job: just enter the time needed and the materials — no customer, object, work address or work order required. The sell total is automatically raised by 10% and rounded up to the whole euro, and the screen marks it clearly as a non-binding estimate. Turning it into a quotation carries that surcharge across so the quotation total matches.
- **Mark-up now shown in the totals.** The calculation totals panel breaks out the subtotal, the mark-up/round-up and the final sell price, and the calculations list shows the final (uplifted) sell.

## 1.23.0
- **Import a document as a layout.** The Layouts & templates screen now has a **📷 Import document** button (and a background control inside each layout). Upload a photo or scan of your letterhead or a blank company form, and quotations, invoices and work orders of that layout print on top of it. You can also add or remove the background image on any existing layout.
- **Dashboard: planned this year.** A new tile shows how many work orders are scheduled in the current calendar year, linking straight to the planning board.
- **Close off the booking year.** A new **Finance → Year-end close** screen (also under the Sales & finance menu) lets an administrator lock a booking year. Once a year is closed, invoices and payments dated in it can no longer be created, changed or deleted, so filed figures stay fixed. A year can be reopened if a correction is needed.
- **Travel time & parking for technicians.** Technicians can log travel and parking on their work. Travel is billed the way your company prefers — **per hour** (travel time) or as **one flat charge per trip** — chosen under Settings → Rates & planning. Parking time is entered manually in 15-minute steps. Both appear on the work order and flow into the invoice (priced from a “Travel”/“Parking” item in your list, or the rates in Settings).
- **Live work timer in quarter hours.** The work order now has a start/stop timer on the phone. Time is counted in 15-minute blocks (minimum 15 minutes) and the timer stops automatically when the customer signs and the work order is sent in.
- **Mark a work order as copied by the customer.** On the signing screen the technician can tick that the customer took a copy of the work order; the office sees this on the work report.

## 1.22.0
- **Import a blank or scanned document as a data sheet.** On the Data sheets screen, press **📷 Import document** and choose a photo or scan of a paper form. FieldPlan shows the document and lets you drop fill-in fields (text, number, choice list, yes/no, date, long text) exactly where they belong — drag each field onto the right spot and drag its corner to resize. Mechanics then fill the form in live from the work order, right on top of the original document.
- **Add-ons.** A new **Settings → Add-ons** screen lists optional modules you can switch on per installation. Modules that are ready work immediately; modules still in preview can be reserved now and switch on automatically in a later update — turning one on changes nothing until then.
- **Database sharding (preview add-on).** A reserved add-on for spreading the database across several files, so total storage can grow beyond a single file's ~281 TB limit. It is listed as a preview: installing it only reserves the slot; the actual multi-file storage ships in a future update and no data is moved by installing it.

## 1.21.0
- **Built to stay fast with very large amounts of data.** FieldPlan now holds up as the database grows into the millions — and keeps the same speed far beyond that — because searching and listing no longer scan the whole database. Every customer, object, work order, quotation, invoice and item list is backed by proper indexes, and the search boxes use a dedicated full-text index, so a search stays about as fast on a huge database as on a small one.
- **Faster searching everywhere.** Typing in any search box (top bar, customers, objects, work orders, quotations, invoices, items) now finds whole words and the start of words across all relevant fields instantly, and ignores accents. Searching a work order or document by its customer or location name stays just as quick.
- **Uses the available hardware.** On start-up FieldPlan now tunes its database engine to the machine — a large memory cache, memory-mapped reads, and spare processor cores for big sorts — so a stronger server makes it noticeably quicker. (Advanced: tune with the `SQLITE_CACHE_MB`, `SQLITE_MMAP_MB` and `SQLITE_PAGE_SIZE` environment variables.)
- **Room to grow.** New installations store data in a format that raises the maximum database size to roughly 281 TB. Existing databases keep working unchanged.
- These are internal improvements — nothing in how you work changes, everything is just quicker on big datasets.

## 1.20.1
- **The update source is now locked.** Where FieldPlan looks for new versions can no longer be changed from the Updates screen — the option is hidden and the setting can only be changed by the system creator. This prevents an installation from being pointed at the wrong update source by mistake.
- **Make a calculation without a work order.** A calculation no longer needs to be tied to a work order — create a standalone estimate and (optionally) link a work order later. The linked work order, customer and object are all optional.
- Checked and completed the translations for all v1.20.0 and v1.20.1 screens (Dutch, Spanish, German, Polish, French).

## 1.20.0
- **Multiple companies on one login (side businesses).** A company can now run several businesses from the same FieldPlan. The administrator adds them under **System → Companies**. When there is more than one, you pick which business to work in right after signing in, and you can switch any time from the **🏢 box in the top bar**. Each company keeps its **own customers, objects, work orders, quotations and invoices**, and prints documents with **its own name, address, VAT, IBAN and number prefixes**. Staff and the item/price database are shared. (With only one company, nothing changes.)
- **Calculations tab — work out what a job will cost before you start.** A new **Calculations** screen lets you build an estimate from labour and material lines (buy-in vs. sell, with margin), optionally mark it a **fixed price / contract**, link it to a work order and turn it into a quotation in one click.
- **Compare the work against the calculation — see overruns at a glance.** Each work order gets a **🧮 Calculation & costs** tab that puts the budget next to the hours and money actually booked, and flags clearly when a job has **gone over budget**.
- **Purchasing with order numbers, traceable to the job.** A new **Purchasing** screen makes **purchase orders** (own numbers, e.g. `INK2026-0001`) to a supplier, with item lines you can tie to a work order. **Receive** ordered goods straight into stock, and every work order shows the **parts ordered for it**. Purchase (supplier) invoices feed the bookkeeping.
- **Update buy-in and retail prices per supplier by a percentage.** On the Item database, **% Update supplier prices** raises or lowers the cost and/or sales price of all items of one supplier at once (a preview shows how many items are affected first).
- **A full financial segment (Bookkeeping).** General ledger accounts and VAT codes (seeded with a Dutch SME chart), a **posting journal (Poster Journaal)** built from your sales and purchase invoices, a **VAT-return worksheet** with the Dutch rubrics, **revenue per month and per year** with an **annual overview and graph** from the earliest date, **accounts receivable (debiteuren)** and **accounts payable (crediteuren)** ledgers, and a **reconciliation** that shows the difference between what is owed to you and what you owe, including "payment on its way". *(The VAT and revenue figures are worksheets — check them against your bookkeeping before filing.)*
- **Pay suppliers in one batch, also abroad.** Select open purchase invoices — including suppliers in **Germany, Poland and other SEPA countries** — and generate a **SEPA credit-transfer bank file (pain.001)** to upload to your bank.
- **Attach e-mails, PDFs, Excel and Word files to quotations, invoices and each work order.** Every quotation, invoice and work order has an attachments area that accepts any document type (up to 50 MB each).
- **Classify a building** as office, housing, care home or school. For a **housing building** you can keep a list of **occupants per apartment** (each with their own contact details) and make a separate work order per unit.
- **Former employees stay out of sight.** When someone leaves, mark them a **former employee** and they disappear for everyone except the administrator (who can tick **Show former employees**). This also happens **automatically** once an account has been inactive for more than three months.
- **Choose your own text size.** Under **My account** pick one of five text sizes (the normal size plus four larger ones). Your choice follows you to every device.
- **Request a feature from inside the app.** A **💡 Request a feature** link sends your idea to the developer, together with a **unique account key** that identifies your company.
- **A steadier remote connection.** The remote-access connector now reconnects itself faster after a hiccup (a watchdog restarts it if it goes quiet), shows how long it has been up, and offers **Reconnect now** and a **Test connection** button that checks the public address really answers.

## 1.19.0
- **Your own folders in the Archive.** Make folders (per year, project, reason — whatever suits you) to group archived records. The Archive page now has a row of folder chips: **All**, **Unsorted**, and one for each folder with a count. Click a chip to filter; use **＋ New folder** (with a colour) and the **⚙** button to rename or delete folders. Every archived row has a little drop-down to move it to a folder, and you can also pick a folder straight from the **🗄 Archive** button on a record. Deleting a folder keeps its records — they simply move back to Unsorted. Nothing is lost.
- **A scanner ID with both a QR *and* a barcode on the badge**, so the same card can be scanned in another system too. The scan badge now shows **and prints both a QR code and a 1D barcode (Code128)** that hold the same ID — so one card works with a phone camera, a 2D scanner *or* a plain 1D laser. The administrator can set a **custom scanner ID** on anyone's badge (for example the ID that person already has in your warehouse system); scanning that ID then also signs them in at the FieldPlan picking station.
- **The picking / scan list is ready on the work order itself.** A new **📦 Picking** tab on each work order shows the scan list already made from that order's materials: each item's scan code and shelf location, how many to pick and how many are already picked, plus the work-order QR and buttons to **open the scan station** or **print the pick list**. It even warns when stock is too low. Grab and scan — nothing to prepare.
- **Scanning now works with the phone camera on every phone, including iPhone/iPad.** Camera scanning used to need a browser feature that iPhones (Safari) do not have. FieldPlan now falls back to a **built-in barcode reader** (QR and 1D), bundled with the app, so the camera scan button works on all phones and tablets — and it keeps working **offline**, because the reader is stored with the app.

## 1.18.0
- Make a new customer or location without leaving the form: on a new work order (and on a new quotation or invoice), the Customer and Object/location boxes now have a **＋ New customer** and **＋ New location** button. Click it and the form opens in its **own separate window**; when you save, that window **closes by itself** and the brand-new customer or location is immediately filled in on the work order you were busy with. A new location opens with the chosen customer already selected. (If your browser blocks pop-up windows, it falls back to a dialog.)
- Import a customer database and an object/location database directly: a **📥 Import customers** button on the Customers page and a **📥 Import objects** button on the Objects / locations page open the import wizard with the right type already chosen. Drop an Excel (.xlsx) or CSV file (for example exported from Admicom or Excel), check the automatically matched columns, do a test run and import. Empty templates for every type are available on the import page. (Importing items and work orders was already possible; this makes customers and objects a one-click starting point.)

## 1.17.0
- Barcode order-picking & warehouse scanning. A new **Order picking** screen (Data → Order picking) turns any computer, tablet or phone into a picking station:
  - **It knows who is picking.** Every employee has a personal scan badge (a QR code). The picker scans their badge first, so each pick and return is recorded under their name. Open **My scan badge** to show or print yours; the administrator can print badges for everyone and make a new code if a card is lost
  - **Every work order has its own code.** Scan a work order’s QR (on the printed picking list, or straight from the work order with **📷 Order picking**) to open its picking list — the materials to pick, with warehouse locations, how many are needed and how many are already picked
  - **Scan to pick, scan to return.** Scan each item’s own barcode/EAN, or the FieldPlan label, to pick it off the shelf; switch to **Return** to put items back. A wrong scan can be undone
  - **The stock updates itself.** Each scan books the real stock straight away, through the same audited stock history as the Inventory screen — and order picking takes over as the single source of truth for a work order, so an item is never counted twice with the automatic material deduction
  - **Works with the 10 most-used scanners** (Zebra DS2208/LS2208, Honeywell Voyager/Xenon, Datalogic QuickScan/Gryphon, Inateck, NETUM, Tera, Eyoyo) and any other USB/Bluetooth “keyboard-wedge” scanner — no driver or setup. No scanner? Use the device **camera**
  - **Printable picking list** with the work-order QR at the top and a scannable code next to every item, plus a tick box
  - **Connect any inventory system.** The administrator can mirror every pick and return to any external inventory or warehouse system by its webhook URL (the API key is sent as a Bearer token, stored safely and never shown again)
  - **Per role / per person.** Order picking is a permission: on by default for the office, allround office worker, administration and planner roles, and the administrator can switch it on for anyone — including a mechanic, who then gets it in the mechanic app

## 1.16.0
- Refresh button on every screen: a **↻ Refresh** button in the top-right reloads all the information on the page you are looking at — in any window, including a popped-out window on a second monitor. It re-fetches the data without a full restart, so you stay on the same screen and see the latest figures, appointments, messages or statuses straight away

## 1.15.0
- Pop-out windows: every office screen now has a **⧉ Pop out** button in the top-right. It opens that screen — your e-mail, the planning board, a work order, anything — in its own separate window with no menu around it, so you can drag it to a second monitor and keep working in the main window. In the desktop app it opens a real second window on the same login; in a browser it opens a second window. Open as many as you like, each on a different screen

## 1.14.0
- Import items and inventory from a simple text file: one item per line (or separated by commas), with an optional number after each item for the stock amount — e.g. `Screws 4x40, 250`. On the inventory screen the number is booked as a stock count; on the item database it quickly adds items. Existing items (matched by name) are updated, not duplicated. Buttons: “Import list (.txt)” on the item database and “Import stock (.txt)” on inventory
- Planner note on the agenda: next to the normal notes for the employee, the planner can add a separate, important note on an appointment and tick whether the mechanic may see it. Office-only notes are hidden from the mechanic app and the mechanic’s agenda; shared notes show with a 📌 marker. A 📌 also appears on the planning board
- Bank portal in Sales & Finance: open your bank’s own secure online-banking login straight from the Bank screen. Pick your bank (ING, Rabobank, ABN AMRO, SNS, Knab, bunq, Triodos, KBC, Belfius, Revolut and more) or paste your own link. FieldPlan never stores or sees your bank username or password — you always sign in on the bank’s own website
- Building outline from a screenshot: on a location, under “Attachments & drawings”, turn a screenshot or photo (an aerial map, a façade photo or a floor plan) into a clean building outline, then drop labelled markers on it (main entrance, controller, relay cabinet, wind/sun/rain/temperature sensors, service switch). Save it to the location or download it. Works offline, no external services
- New built-in data sheet “Object registration (sunscreen automation)”: a full commissioning registration (controller check and three sensor zones with the complete wind, wind-direction, sun, season, time-block, rain, frost and temperature settings, plus findings). Fill it in on the phone and print it or save it as PDF via the data sheet layout
- Remote access: next to the QR code there is now the connection link in full — click to open, copy it, or send it (phone share sheet, or an email draft) so you can hand it to a mechanic

## 1.13.0
- More user roles when adding or editing a person, next to the administrator, planner, administration and mechanic you already had:
  - Allround office worker — all the everyday office options (work orders, planning, customers, locations, quotations, invoices, prices, measurements, templates, chat and e‑mail); only deleting records and overriding a payment hold stay with the administrator
  - Calculator — for making quotations and calculations: customers, locations, items and prices, measurements, quotations and templates, but not invoices or editing work orders
  - Viewer (read‑only) — can open the overview (dashboard, work orders, customers, quotations, invoices, prices, agendas and chat) without changing anything
- Every office role (including the new ones) can be assigned to a work order and scheduled on the planning board, and is shown with its role
- Going back to an earlier version keeps working: the new roles are stored in a way older versions can still read, so a rollback never loses or breaks a user

## 1.12.0
- Assign any employee to a work order, not only mechanics: planners, administration and the administrator can be assigned too (shown with their role). The same people can be scheduled on the planning board and in the appointment window. Planning someone also assigns them to the work order, exactly as before

## 1.11.0
- Invoices and quotations: just start typing in the search box to find a document by customer, object/location (name, address or city), number or subject — no scrolling. The location is shown under the customer in the list
- Password vault: a password can be linked to a subject (customer or location) and/or to a person. New "Personal" visibility makes a password private to that person (and the administrator). Search or filter the vault by person
- Remote access is for everyone, not just mechanics: office staff open the same address in a browser, sign in with their own account and get the full office screen (planning, invoices, everything); each person only sees what their account allows. The page and QR now make this clear
- Supplier recovery password: if the administrator forgets their password and nobody can reset it, the supplier can enter a recovery password on the sign-in screen (also over remote access). It never logs in by itself — it only resets the admin account to the standard (admin / admin123) and forces a new password at the next sign-in, and every use is written to the log. Stored as a hash; an installation can change it or switch it off (FIELDPLAN_RECOVERY_HASH environment variable)

## 1.10.0
- Who last worked on it: every change made in FieldPlan records the person and the time. Shown as a "Last change" column in the lists of work orders, customers, locations, items, quotations and invoices, as "Last worked on by …" at the top of every work order, customer, location, quotation and invoice, and on the job in the mechanic app
- Work on a work order counts for that work order: hours, materials, appointments, data sheets, photos and files, status changes and the customer signature. Document lines count for the quotation / invoice, measurements for the location, a registered payment for the invoice
- Existing records start with the best known value (the mechanic who last registered work, or who created the record)

## 1.9.0
- Going back to an earlier version (Updates → Version history & going back, administrator): choose any earlier version and FieldPlan reinstalls it safely:
  - a safety backup of all data is made first;
  - the installer of that version is downloaded from the official release and checked against its published checksum — a damaged or unofficial download is refused and nothing changes;
  - your data is kept (recommended), or — if you choose — put back from a backup made before an update;
  - automatic updates pause at that version until you resume them, so it does not update forward again by itself.
- Older versions work with newer data: database changes are only ever additions, so going back never damages data, and information of newer features comes back when you update again. Tested with versions 1.7.0, 1.5.0 and 1.3.3 on data of this version and back
- Workstations follow the main computer: if the main computer went back, other computers offer to install the same version
- The backups made right before updates and roll-backs (the 5 most recent) are always kept
- Fixed: two backups made in the same second (e.g. a double click) no longer fail

## 1.8.0
- Manuals in folders: make folders and subfolders (for example per brand, then per type of system: motors, remotes, sensors…), move manuals between folders, rename / move / delete folders (deleting a folder never deletes manuals; they move one level up). Existing categories became folders automatically. Search still looks through all folders and shows where each manual is. Also in the mechanic app, also offline
- Manufacturer manuals: a "Manufacturers" folder with links to the official manuals published by Somfy (Oximo io motors, Telis / Situo / Smoove / Centralis remotes, receivers, Eolis sensors, TaHoma compatibility, download centres), Vestamatic (motors, Touch Control, UNI, Vesta Building Controller, interfaces, WIFI Centre) and WAREMA (download centre, WMS radio support, KNX manual), and the one Tedsen manual found online. For Halenco, Zisco, Defa Controls and Optisol no manuals are published online; their folders are ready for the PDFs from your supplier. Added automatically for sunblind companies, otherwise with the "Manufacturer manuals" button
- "Save offline copy": the main computer downloads the manufacturer PDF and keeps it with the manual, so mechanics can read it without internet. Also for a whole folder at once

## 1.7.0
- Email: "Sign in to email" now opens a sign-in popup inside FieldPlan instead of another page. Enter your email address and password; FieldPlan finds the mail servers itself (known providers, the mail servers of your domain such as Google Workspace or Microsoft 365, the public provider database, or a best guess), tests the connection and links the mailbox. Server details stay available under "Advanced". Sending an email without a linked mailbox opens the same popup
- Several email addresses per user: sign in with as many mailboxes as you like (e.g. personal, sales@, service@). One is the default (★); when sending you choose the From address. Replies to all of them are recognised. Manage them under My account or the Email page (webmail link, make default, settings, sign out)
- The administrator can sign in the company email account the same way (Settings → Email)

## 1.6.0
- Backups: choose how often a backup is made (every 15 minutes up to once a week) under Backups or Settings. The standard is now once every 24 hours; installations still on the old standard (15 minutes) move along once. A backup is still made before every update
- Email page: "Sign in to email" opens the sign-in page of your mailbox (webmail) in the browser. Filled in automatically for Outlook / Microsoft 365, Gmail, iCloud, Yahoo and GMX; for other providers enter the webmail address under My account
- Dashboard: "Longest waiting" shows the active work order that has been waiting longest (with days waiting, status, next visit and mechanics), followed by the next ones
- Inventory (Data → Inventory): stock per item with a minimum, order quantity and storage location. Items at or below their minimum are shown at the top with how much is left and how much to order (also on the dashboard). Book received, issued and counted stock with a full history; materials registered on work orders are deducted automatically (and put back when removed). An existing "Min. stock" extra field becomes the minimum
- Windows app: "Minimize" button in the top bar — the window goes to the taskbar; click FieldPlan in the taskbar and it comes back in full screen

## 1.5.0
- Email: every user can link their own mailbox under "My account" (presets for Microsoft 365/Outlook, Gmail, iCloud, KPN, Ziggo, TransIP, Strato and more; password stored encrypted), and the administrator can add a company account as fallback. Send invoices, quotations, payment reminders, appointment confirmations, completed work orders and letters, or forward a record with its attachments. On the main computer documents are attached as real PDF files
- Automatic emails (optional, Settings → Email): an appointment confirmation when a work order is planned (one per visit, listing all mechanics) and the signed work order as PDF when the customer signs. All email texts can be changed, in the company language
- Replies are recognised: every email carries a key in its metadata; replies in a linked mailbox (IMAP) — or dropped in as .eml — are stored with the customer, work order or invoice they are about. New "Email" page with everything sent and received
- Overdue payments: when an invoice is overdue longer than the set number of days, Payment holds opens a popup "This payment is overdue — how do you want to continue?": send a reminder, draft a letter, put the customer on hold, payment arrangement, handed over for collection, or remind me later
- Payment letters: reminder, second reminder and final notice (with optional collection costs) are drafted automatically for customers who don't pay on time. Nothing is sent by itself — check the draft, then print (post) or email it
- New customer forms: design your own form (which questions, required or not, where each answer goes) and send it by email with a unique key. The customer fills it in online (with remote access) or simply replies to the email; the answer is recognised and a customer with work location is created or updated automatically. Incomplete answers wait for a check
- Archive (Data → Archive): archive work orders, quotations, invoices, customers and locations to clean up the lists; restore with one click. Optionally archive finished records automatically after X days
- Password vault per work order: tick on the work order which passwords of that work address the mechanic may see. Mechanics only see passwords of the address of their own job (customer-wide entries are no longer shown to mechanics)
- Users: the Status column is now a switch — deactivate an account without opening the profile, after "Are you sure you want to deactivate this user?" (Yes / No)
- Sign out button in the sidebar below Settings, plus "My account" (language, theme, password, email account) for every office user
- Information button (i) on every page, dialog and in the mechanic app: what the page is for, what each field is used for, and what is required or can be left empty
- The Windows app always opens full screen (F11 leaves full screen)

## 1.4.0
- First-time setup: on the main computer you choose once what kind of company you have — Landscaping, Installer, IT, Sunblind control (relay boxes and motor controllers) or Other. FieldPlan then fills in suitable work order types, object types, item categories, a starter item list and data sheets; everything stays editable
- Sunblind control: starter list with the most common components of Somfy, WAREMA (incl. Optisol / WMS), Tedsen, Vestamatic, Halenco, Zisco and Defa Controls, plus a "Motor controller / relay box installation" data sheet. Prices start at 0 — fill in your own purchase and sales prices
- Languages: Dutch, English, Spanish, German, Polish and French. The company language (Settings → Company) is used for printed quotations, invoices, work orders and data sheets and as default for everybody; every user can choose their own language at the top of the screen or on the "Me" page in the mechanic app
- Existing installations: the administrator is asked once for the type of company after updating; existing data is never changed, only items that don't exist yet are added

## 1.3.3
- Messages: see who is online (green dot) or when someone was last seen ("Last seen today at 14:05"); in group chats you see who is online right now
- Free remote access for mechanics: permanent https address via Tailscale Funnel — no domain, no subscription, no router settings; mechanics need nothing extra
- Login protection recognises the real address of visitors coming in through remote access

## 1.3.2
- Manuals are always available to every mechanic, whatever their permissions — also without connection: all manuals and their PDF attachments are stored on the phone, and searching works offline
- The "No connection" bar no longer covers the top of the mechanic app
- The Messages tab is hidden for mechanics whose messaging is switched off

## 1.3.1
- Fixed: the update check could show "error 404" — releases are now only published once all update files are present
- When no newer version exists yet, the update check simply reports that you have the latest version
- Includes everything from 1.3.0: internal messages (chat person to person, groups, "Everyone" and per work order)

## 1.3.0
- Internal messages: chat person to person, in group chats, in the "Everyone" channel and per work order
- New messages arrive instantly, with a sound, a desktop/phone notification and an unread counter
- Send photos and files (drag & drop or paste), reply to a message, edit or delete your own messages, see when a message was read
- Available in the office, in the desktop app and in the mechanic app; can be switched off per profile

## 1.2.1
- FieldPlan now checks for updates every 12 hours (and at start-up) instead of every 4 hours

## 1.2.0
- Light and dark mode (Light / Dark / Automatic), remembered per user
- Manuals: knowledge base with FieldPlan manual, product manuals and PDF attachments, also in the mechanic app
- Password vault: encrypted codes and passwords, linked to customers and locations, optionally visible for mechanics, every view logged
- Data sheet designer: design your own sheets with sections, column widths, units and required fields; print or save filled and empty sheets as PDF
- Hours are registered per quarter (0.25 = 15 minutes) and filled in automatically from start and end time
- Clear messages that point at the field that needs attention, instead of technical database errors
- Pages no longer refresh while you are working in a form or dropdown (e.g. Remote access)

## 1.1.0
- Windows desktop app with a main computer and workstations; several windows and users at the same time
- Mechanics can use FieldPlan anywhere (remote access) and install it on their phone as an app; their agenda stays readable without connection
- Payment hold for customers who don't pay (manual and automatic)
- Import of customers, objects, items and work orders from Excel/CSV (e.g. exports from Admicom)
- Custom titles and number formats for quotations and invoices
- Measurement forms for sunblind systems, roller shutters and screens (types, models, measurements, settings)
- Automatic backups every 15 minutes with a second backup location, and restore from within the app
- Administrator can reset passwords; temporary passwords must be changed at the next sign-in
- Updates are announced in the app; you choose when to install

## 1.0.0
- First version: work orders, planning board, mechanic app, quotations, invoices, bank, permissions
