/* FieldPlan — the ⓘ information button on every page and form: what the page is for, what each field is used
   for, and what is required or can be left empty. Required/optional is read from the form itself, so it is
   always correct; the explanations below are per field (with page-specific wording where a name means
   something else on another page). English and Dutch; other languages show the English text. */
'use strict';
const H = (en, nl) => ({ en, nl });

const PAGE_HELP = [
  [/^#\/dashboard/, H('Your daily overview: work orders that still need planning, today’s appointments, open quotations and unpaid invoices. Click a tile or line to open it.', 'Je dagelijkse overzicht: werkbonnen die nog gepland moeten worden, de afspraken van vandaag, openstaande offertes en onbetaalde facturen. Klik op een tegel of regel om die te openen.')],
  [/^#\/messages/, H('Internal chat with colleagues: person to person, in groups, in the “Everyone” channel and per work order. A green dot means the person is online now.', 'Interne chat met collega’s: persoonlijk, in groepen, in het kanaal “Iedereen” en per werkbon. Een groene stip betekent dat iemand nu online is.')],
  [/^#\/mail/, H('All emails FieldPlan sent (with status) and the replies it received. Replies are recognised by the hidden key in the email and stored with the customer, work order or invoice they belong to. Without a linked mailbox you can drop a reply (.eml) here.', 'Alle e-mails die FieldPlan verstuurde (met status) en de ontvangen antwoorden. Antwoorden worden herkend aan de verborgen sleutel in de e-mail en opgeslagen bij de klant, werkbon of factuur waar ze over gaan. Zonder gekoppelde mailbox kun je een antwoord (.eml) hier neerzetten.')],
  [/^#\/workorders\/new/, H('Create a work order: who it is for (customer and location), what has to be done, and which mechanics do it. Only the title is required; the rest can be added later.', 'Maak een werkbon: voor wie (klant en locatie), wat er moet gebeuren en welke monteurs het doen. Alleen de titel is verplicht; de rest kan later worden aangevuld.')],
  [/^#\/workorders\/\d+/, H('Everything about one job: details, the work report of every mechanic (customer text and internal notes), materials, data sheets, chat, photos, the customer signature and the location history. Use “Email to customer” to send the work order, and tick under “Passwords for this job” what the mechanic may see.', 'Alles over één klus: gegevens, het werkverslag van elke monteur (klanttekst en interne notities), materialen, datasheets, chat, foto’s, de handtekening van de klant en de historie van de locatie. Met “E-mail naar klant” verstuur je de werkbon, en onder “Wachtwoorden voor deze klus” vink je aan wat de monteur mag zien.')],
  [/^#\/workorders/, H('All work orders. Filter on status or search on number, customer or address. Archived work orders are not shown here (see Data → Archive).', 'Alle werkbonnen. Filter op status of zoek op nummer, klant of adres. Gearchiveerde werkbonnen staan hier niet (zie Gegevens → Archief).')],
  [/^#\/planning/, H('Drag work orders onto a mechanic and a day to plan them. Day view shows the hours. Customers on payment hold cannot be planned (unless you have permission). With automatic confirmations switched on, the customer gets an email.', 'Sleep werkbonnen naar een monteur en dag om ze te plannen. De dagweergave toont de uren. Klanten met een betalingsblokkade kunnen niet worden ingepland (tenzij je daar recht op hebt). Met automatische bevestigingen aan krijgt de klant een e-mail.')],
  [/^#\/agenda-preview/, H('See the agenda exactly as each mechanic sees it on the phone.', 'Bekijk de agenda precies zoals elke monteur die op de telefoon ziet.')],
  [/^#\/customers\/\d+/, H('A customer with its locations, work orders, quotations and invoices. “Customer form” asks the customer to complete their details; the answers are filled in automatically.', 'Een klant met locaties, werkbonnen, offertes en facturen. Met “Klantformulier” vraag je de klant zijn gegevens aan te vullen; de antwoorden worden automatisch ingevuld.')],
  [/^#\/customers/, H('Your customers (relations). Only the name is required. The email address is used for invoices, reminders and confirmations; IBAN and mandate only for direct debit.', 'Je klanten (relaties). Alleen de naam is verplicht. Het e-mailadres wordt gebruikt voor facturen, herinneringen en bevestigingen; IBAN en machtiging alleen voor automatische incasso.')],
  [/^#\/objects/, H('Locations / installations where work is done. Everything about the place: address, on-site contact, access information, installation details, measurements and the complete history.', 'Locaties / installaties waar gewerkt wordt. Alles over de plek: adres, contactpersoon ter plaatse, toegangsinformatie, installatiegegevens, metingen en de volledige historie.')],
  [/^#\/customer-forms/, H('Send new customers a form you designed yourself. They fill it in online or reply to the email; the key (FP-…) in the email recognises the answer and a customer (and work location) is created automatically. Answers missing required fields wait here for a check.', 'Stuur nieuwe klanten een formulier dat je zelf ontwerpt. Ze vullen het online in of antwoorden op de e-mail; de sleutel (FP-…) in de e-mail herkent het antwoord en er wordt automatisch een klant (en werklocatie) aangemaakt. Antwoorden waarin verplichte velden ontbreken wachten hier op controle.')],
  [/^#\/quotes/, H('Quotations: lines from the item database or free text, your own layout and title. A quotation can become a work order and later an invoice.', 'Offertes: regels uit het artikelbestand of vrije tekst, je eigen opmaak en titel. Een offerte kan een werkbon en later een factuur worden.')],
  [/^#\/invoices/, H('Invoices with payment status. Payments are matched automatically from the bank import. Overdue invoices can get a payment reminder by email.', 'Facturen met betaalstatus. Betalingen worden automatisch gekoppeld via de bankimport. Achterstallige facturen kunnen per e-mail een betalingsherinnering krijgen.')],
  [/^#\/bank/, H('Import bank statements (CAMT.053, MT940 or CSV). Payments are matched to invoices automatically; check the ones that could not be matched.', 'Importeer bankafschriften (CAMT.053, MT940 of CSV). Betalingen worden automatisch aan facturen gekoppeld; controleer de betalingen die niet gekoppeld konden worden.')],
  [/^#\/holds/, H('Customers on payment hold and customers with overdue invoices. When an invoice is overdue longer than the set number of days, a popup asks how to continue: reminder, letter, hold, arrangement or collection.', 'Klanten met een betalingsblokkade en klanten met achterstallige facturen. Staat een factuur langer open dan het ingestelde aantal dagen, dan vraagt een popup hoe je verder wilt: herinnering, brief, blokkade, regeling of incasso.')],
  [/^#\/letters/, H('Payment reminder letters. FieldPlan drafts them automatically (reminder → second reminder → final notice) but never sends them by itself: open a draft, check the text, then print (post) or email it.', 'Betalingsherinneringen per brief. FieldPlan maakt ze automatisch als concept (herinnering → tweede herinnering → aanmaning) maar verstuurt ze nooit zelf: open een concept, controleer de tekst en print (post) of e-mail hem.')],
  [/^#\/manuals/, H('Knowledge base: the FieldPlan manual and your own product manuals with PDF attachments. Also available offline in the mechanic app.', 'Kennisbank: de FieldPlan-handleiding en je eigen producthandleidingen met PDF-bijlagen. Ook offline beschikbaar in de monteursapp.')],
  [/^#\/vault/, H('Encrypted storage for codes and passwords (Wi-Fi, alarm, key box, portals). Link an entry to a location; on a work order at that address you choose which entries the mechanic may see. Every view is logged.', 'Versleutelde opslag voor codes en wachtwoorden (wifi, alarm, sleutelkastje, portalen). Koppel een item aan een locatie; op een werkbon op dat adres kies je welke items de monteur mag zien. Elke weergave wordt gelogd.')],
  [/^#\/inventory/, H('Stock per item. Items at or below their minimum are shown at the top with how much is left and how much to order. Book what is received (+), issued (−) or counted; materials registered on work orders are deducted automatically. ⚙ sets the minimum, order quantity and location.', 'Voorraad per artikel. Artikelen op of onder hun minimum staan bovenaan met hoeveel er nog is en hoeveel je moet bestellen. Boek wat binnenkomt (+), wat eruit gaat (−) of wat geteld is; materialen op werkbonnen worden automatisch afgeboekt. Met ⚙ stel je minimum, bestelhoeveelheid en locatie in.')],
  [/^#\/items/, H('Your item database: materials, products and labour with prices. Used on quotations, invoices and by mechanics to register materials.', 'Je artikelbestand: materialen, producten en arbeid met prijzen. Gebruikt op offertes, facturen en door monteurs om materialen te registreren.')],
  [/^#\/templates/, H('Layouts for quotations, invoices and work orders: logo, colours, header, footer and default texts.', 'Opmaak van offertes, facturen en werkbonnen: logo, kleuren, kop- en voettekst en standaardteksten.')],
  [/^#\/(datasheets|measurement-forms)/, H('Design your own data sheets and measurement forms. Mechanics fill them in on the phone; they can be printed empty or filled in.', 'Ontwerp je eigen datasheets en meetformulieren. Monteurs vullen ze in op de telefoon; ze zijn leeg of ingevuld af te drukken.')],
  [/^#\/import/, H('Import customers, locations, items and work orders from Excel or CSV (e.g. Admicom). Start with customers; use the test run first.', 'Importeer klanten, locaties, artikelen en werkbonnen uit Excel of CSV (bijv. Admicom). Begin met klanten; doe eerst een proefrun.')],
  [/^#\/archive/, H('Archived records: hidden from the normal lists but complete and restorable. You can archive records yourself (button on the record) or automatically after a number of days (Settings).', 'Gearchiveerde gegevens: verborgen uit de normale lijsten maar volledig en terug te zetten. Archiveer zelf (knop op het record) of automatisch na een aantal dagen (Instellingen).')],
  [/^#\/users/, H('Only the system administrator manages profiles. The switch in the Status column activates or deactivates an account immediately (deactivated users are signed out everywhere). Open a profile to change the role and individual permissions.', 'Alleen de systeembeheerder beheert profielen. De schakelaar in de kolom Status zet een account direct aan of uit (uitgeschakelde gebruikers worden overal afgemeld). Open een profiel om de rol en losse rechten te wijzigen.')],
  [/^#\/backups/, H('Automatic backups and restore. Choose a second location (USB disk, NAS, cloud folder) so you are protected if this computer breaks.', 'Automatische back-ups en terugzetten. Kies een tweede locatie (USB-schijf, NAS, cloudmap) zodat je beschermd bent als deze computer kapotgaat.')],
  [/^#\/remote/, H('Make FieldPlan reachable for mechanics outside the office (free via Tailscale, or Cloudflare). This address is also used for the online customer forms.', 'Maak FieldPlan bereikbaar voor monteurs buiten kantoor (gratis via Tailscale, of Cloudflare). Dit adres wordt ook gebruikt voor de online klantformulieren.')],
  [/^#\/updates/, H('Check for new versions and choose yourself when to install them. A backup is made before every update.', 'Controleer op nieuwe versies en kies zelf wanneer je ze installeert. Voor elke update wordt een back-up gemaakt.')],
  [/^#\/settings/, H('Company details, numbering, rates, payment holds and reminder letters, archive, email (company account, automatic messages, email texts), backups, sign-in length and your own lists. Click “Save settings” at the top to save the fields of the main form; the email account and email texts have their own save button.', 'Bedrijfsgegevens, nummering, tarieven, betalingsblokkades en herinneringsbrieven, archief, e-mail (bedrijfsaccount, automatische berichten, e-mailteksten), back-ups, aanmeldduur en je eigen lijsten. Klik bovenaan op “Instellingen opslaan” voor de velden van het hoofdformulier; het e-mailaccount en de e-mailteksten hebben een eigen opslagknop.')],
  [/^#\/account/, H('Your own account: language, light/dark mode, password and your linked email account. Emails you send to customers go out from your own address when you link it here.', 'Je eigen account: taal, licht/donker, wachtwoord en je gekoppelde e-mailaccount. E-mails die je naar klanten stuurt gaan vanaf je eigen adres als je dat hier koppelt.')],
  [/^#\/m\/agenda/, H('Your appointments per week. Tap an appointment to open the work order. Use ◀ ▶ to change week. The agenda is also available without connection.', 'Je afspraken per week. Tik op een afspraak om de werkbon te openen. Met ◀ ▶ wissel je van week. De agenda is ook zonder verbinding beschikbaar.')],
  [/^#\/m\/orders/, H('All work orders you are assigned to.', 'Alle werkbonnen waaraan je bent toegewezen.')],
  [/^#\/m\/wo/, H('The job: information, your work report (customer text + internal note), materials, photos, data sheets and the customer signature. Under “Codes & passwords” you only see what the office shared for this address.', 'De klus: informatie, je werkverslag (klanttekst + interne notitie), materialen, foto’s, datasheets en de handtekening van de klant. Onder “Codes & wachtwoorden” zie je alleen wat kantoor voor dit adres heeft gedeeld.')],
  [/^#\/m\/profile/, H('Your profile: language, light/dark mode, password and sign out.', 'Je profiel: taal, licht/donker, wachtwoord en afmelden.')],
  [/^#\/m\/(messages|manuals)/, H('Messages with colleagues and the office, and the manuals (also offline).', 'Berichten met collega’s en kantoor, en de handleidingen (ook offline).')]
];

// field explanations: generic, then per page (key = first part of the address, e.g. "customers")
const FIELD_HELP = {
  name: H('The name as it appears in lists and on documents.', 'De naam zoals die in lijsten en op documenten staat.'),
  title: H('Short description that appears in lists and on documents.', 'Korte omschrijving die in lijsten en op documenten staat.'),
  number: H('Your own number. Leave empty to get the next number automatically.', 'Je eigen nummer. Laat leeg voor automatisch het volgende nummer.'),
  code: H('Short code for quick searching. Leave empty for an automatic code.', 'Korte code om snel te zoeken. Laat leeg voor een automatische code.'),
  contact: H('The person you deal with; used in the greeting of emails and letters (“Dear …”).', 'De persoon met wie je contact hebt; gebruikt in de aanhef van e-mails en brieven (“Beste …”).'),
  email: H('Email address. Invoices, quotations, reminders and confirmations are sent here.', 'E-mailadres. Facturen, offertes, herinneringen en bevestigingen gaan hierheen.'),
  phone: H('Phone number; mechanics can tap it to call (if allowed).', 'Telefoonnummer; monteurs kunnen erop tikken om te bellen (als dat mag).'),
  address: H('Street and house number.', 'Straat en huisnummer.'), zip: H('Postal code.', 'Postcode.'), city: H('Place / city.', 'Plaats.'), country: H('Country code, e.g. NL, BE, DE.', 'Landcode, bijv. NL, BE, DE.'),
  vat_number: H('VAT number of a business customer; printed on the invoice. Leave empty for private customers.', 'Btw-nummer van een zakelijke klant; komt op de factuur. Leeg laten voor particulieren.'),
  coc_number: H('Chamber of Commerce number (businesses). Optional.', 'KvK-nummer (bedrijven). Optioneel.'),
  iban: H('Bank account of the customer. Only needed for direct debit and to recognise their payments.', 'Bankrekening van de klant. Alleen nodig voor automatische incasso en om betalingen te herkennen.'),
  bic: H('BIC of the bank (only for foreign direct debits). Usually empty.', 'BIC van de bank (alleen voor buitenlandse incasso). Meestal leeg.'),
  mandate_id: H('Reference of the signed SEPA mandate. Fill in only when the customer pays by direct debit.', 'Kenmerk van de getekende SEPA-machtiging. Alleen invullen als de klant via incasso betaalt.'),
  mandate_date: H('Date the direct-debit mandate was signed.', 'Datum waarop de incassomachtiging is getekend.'),
  payment_days: H('Payment term in days for this customer’s invoices. Empty = the default from Settings.', 'Betaaltermijn in dagen voor facturen van deze klant. Leeg = standaard uit Instellingen.'),
  notes: H('Free notes for the office. Not shown to the customer.', 'Vrije notities voor kantoor. Niet zichtbaar voor de klant.'),
  external_ref: H('Number in your previous system (from an import). Optional.', 'Nummer in je vorige systeem (uit een import). Optioneel.'),
  customer_id: H('The customer this belongs to. Determines where invoices and emails go.', 'De klant waar dit bij hoort. Bepaalt waar facturen en e-mails heen gaan.'),
  object_id: H('The location / installation where the work is done (work address). Needed to share passwords of that address with the mechanic.', 'De locatie / installatie waar gewerkt wordt (werkadres). Nodig om wachtwoorden van dat adres met de monteur te delen.'),
  object_type: H('Kind of installation; the list is set under Settings.', 'Soort installatie; de lijst stel je in onder Instellingen.'),
  contact_name: H('Who is on site (e.g. tenant, caretaker). Used for appointment confirmations.', 'Wie er ter plaatse is (bijv. huurder, beheerder). Gebruikt voor afspraakbevestigingen.'),
  contact_phone: H('Phone of the on-site contact.', 'Telefoon van de contactpersoon ter plaatse.'),
  contact_email: H('Email of the on-site contact; appointment confirmations go here first.', 'E-mail van de contactpersoon ter plaatse; afspraakbevestigingen gaan hier eerst heen.'),
  access_info: H('Keys, codes, parking, where to report. Shown to the mechanic on the job. Put real passwords in the password vault instead.', 'Sleutels, codes, parkeren, waar melden. De monteur ziet dit bij de klus. Echte wachtwoorden horen in de wachtwoordkluis.'),
  brand: H('Brand of the installation.', 'Merk van de installatie.'), model: H('Model / type.', 'Model / type.'), serial_number: H('Serial number, for warranty and history.', 'Serienummer, voor garantie en historie.'),
  install_date: H('When it was installed. Optional.', 'Wanneer het is geplaatst. Optioneel.'), warranty_until: H('End of the warranty. Optional.', 'Einde van de garantie. Optioneel.'),
  maintenance_interval: H('How often maintenance is due, e.g. “yearly”. Optional.', 'Hoe vaak onderhoud nodig is, bijv. “jaarlijks”. Optioneel.'),
  next_maintenance: H('Date of the next maintenance; shown on the dashboard when due.', 'Datum van het volgende onderhoud; verschijnt op het dashboard als het nodig is.'),
  order_type: H('Kind of job (repair, maintenance …); the list is set under Settings.', 'Soort klus (reparatie, onderhoud …); de lijst stel je in onder Instellingen.'),
  priority: H('How urgent the job is; urgent jobs stand out on the planning board.', 'Hoe dringend de klus is; spoedklussen vallen op het planbord op.'),
  reference: H('Order number or reference of the customer; printed on the work order and invoice. Optional.', 'Ordernummer of kenmerk van de klant; komt op de werkbon en factuur. Optioneel.'),
  description: H('Explanation or instructions. Optional.', 'Toelichting of instructies. Optioneel.'),
  status: H('Where it stands now. Changes automatically in most cases (planned, signed, paid).', 'Waar het nu staat. Verandert meestal automatisch (gepland, getekend, betaald).'),
  work_date: H('Day the work was done.', 'Dag waarop het werk is gedaan.'), start_time: H('Start time; with the end time the hours are calculated automatically.', 'Begintijd; met de eindtijd worden de uren automatisch berekend.'), end_time: H('End time.', 'Eindtijd.'),
  hours: H('Hours worked in quarters (0.25 = 15 min). Leave empty to calculate from start and end time.', 'Gewerkte uren in kwartieren (0,25 = 15 min). Leeg laten om te berekenen uit begin- en eindtijd.'),
  travel_hours: H('Travel time in quarters. Optional; invoiced at the travel rate.', 'Reistijd in kwartieren. Optioneel; gefactureerd tegen het reistarief.'),
  work_text: H('What was done, in words the customer understands. Appears on the work order and invoice.', 'Wat er is gedaan, in woorden die de klant begrijpt. Komt op de werkbon en factuur.'),
  internal_text: H('Notes for the office only (never shown to the customer).', 'Notities alleen voor kantoor (nooit zichtbaar voor de klant).'),
  qty: H('Quantity.', 'Aantal.'), unit: H('Unit (pcs, m, hour …).', 'Eenheid (st, m, uur …).'), unit_price: H('Price per unit excl. VAT.', 'Prijs per eenheid excl. btw.'), vat_rate: H('VAT percentage.', 'Btw-percentage.'),
  price: H('Sales price per unit excl. VAT.', 'Verkoopprijs per eenheid excl. btw.'), cost: H('Purchase price; only for your own margin overview. Optional.', 'Inkoopprijs; alleen voor je eigen marge-overzicht. Optioneel.'),
  category: H('Group to find things quickly.', 'Groep om dingen snel terug te vinden.'), supplier: H('Where you buy it. Optional.', 'Waar je het koopt. Optioneel.'), ean: H('Barcode. Optional.', 'Barcode. Optioneel.'),
  stock: H('Number in stock. Optional; leave empty if you do not keep stock.', 'Aantal op voorraad. Optioneel; leeg laten als je geen voorraad bijhoudt.'),
  is_labour: H('Tick for hours/labour (used when invoicing hours from a work order).', 'Aanvinken voor uren/arbeid (gebruikt bij het factureren van uren van een werkbon).'),
  favorite: H('Favourites are shown first to mechanics.', 'Favorieten worden eerst getoond aan monteurs.'), active: H('Switched off = hidden but kept.', 'Uit = verborgen maar bewaard.'),
  username: H('Name used to sign in.', 'Naam waarmee je inlogt.'), password: H('At least 6 characters.', 'Minimaal 6 tekens.'), password2: H('Type the same password again.', 'Typ hetzelfde wachtwoord nog eens.'), current: H('Your present password.', 'Je huidige wachtwoord.'),
  role: H('Determines the standard permissions; can be refined per permission.', 'Bepaalt de standaardrechten; per recht te verfijnen.'), color: H('Colour of this person on the planning board.', 'Kleur van deze persoon op het planbord.'),
  hourly_rate: H('Rate used when invoicing this person’s hours.', 'Tarief voor het factureren van de uren van deze persoon.'),
  session_days: H('How long this person stays signed in. Empty = the default for the role.', 'Hoe lang deze persoon ingelogd blijft. Leeg = standaard voor de rol.'),
  // email
  from_name: H('Name the recipient sees as sender.', 'Naam die de ontvanger als afzender ziet.'),
  smtp_host: H('Server for sending mail; your provider tells you (choose the provider above to fill it in).', 'Server om mail te versturen; je provider geeft deze op (kies hierboven de provider om hem in te vullen).'),
  smtp_port: H('Usually 587 (STARTTLS) or 465 (SSL).', 'Meestal 587 (STARTTLS) of 465 (SSL).'), smtp_security: H('Must match the port: 587 = STARTTLS, 465 = SSL.', 'Moet bij de poort passen: 587 = STARTTLS, 465 = SSL.'),
  imap_enabled: H('Let FieldPlan read replies in this mailbox. Only emails that are replies to FieldPlan emails/forms (recognised by their key) are processed; other mail is left alone.', 'Laat FieldPlan antwoorden in deze mailbox lezen. Alleen antwoorden op FieldPlan-e-mails/formulieren (herkend aan hun sleutel) worden verwerkt; andere mail blijft onaangeroerd.'),
  imap_host: H('Server for reading mail (IMAP). Only needed when reading replies is switched on.', 'Server om mail te lezen (IMAP). Alleen nodig als antwoorden lezen aan staat.'), imap_port: H('Usually 993.', 'Meestal 993.'),
  bcc_self: H('You receive a copy of everything you send.', 'Je krijgt een kopie van alles wat je verstuurt.'), signature: H('Added under every email you send. Optional.', 'Komt onder elke e-mail die je verstuurt. Optioneel.'),
  to: H('Recipient(s), separated by commas. Filled in from the customer / location.', 'Ontvanger(s), gescheiden door komma’s. Ingevuld vanuit de klant / locatie.'), cc: H('Extra recipients who get a copy. Optional.', 'Extra ontvangers die een kopie krijgen. Optioneel.'),
  subject: H('Subject line of the email.', 'Onderwerpregel van de e-mail.'), body: H('The text. Check and adjust it before sending.', 'De tekst. Controleer en pas aan voor het versturen.'),
  // reminders
  decision: H('How to continue with the overdue payment.', 'Hoe je verdergaat met de achterstallige betaling.'), snooze_until: H('Date by which everything must be paid; FieldPlan asks again after that date.', 'Datum waarop alles betaald moet zijn; daarna vraagt FieldPlan het opnieuw.'),
  note: H('What was agreed, for your colleagues. Optional.', 'Wat er is afgesproken, voor je collega’s. Optioneel.'),
  level: H('Payment reminder, second reminder or final notice. Changing it replaces the text with the standard text of that kind.', 'Betalingsherinnering, tweede herinnering of aanmaning. Wijzigen vervangt de tekst door de standaardtekst van die soort.'),
  letter_date: H('Date printed on the letter.', 'Datum die op de brief komt.'), pay_within_days: H('Number of days the customer gets to pay.', 'Aantal dagen dat de klant krijgt om te betalen.'),
  costs: H('Collection costs added in the final notice. 0 = none.', 'Incassokosten die bij de aanmaning worden opgeteld. 0 = geen.'),
  // customer forms
  form_id: H('Which of your forms to send.', 'Welk van je formulieren je verstuurt.'), intro: H('Text above the online form. Optional.', 'Tekst boven het online formulier. Optioneel.'), thanks: H('Shown after the customer sent the form. Optional.', 'Getoond nadat de klant het formulier heeft verstuurd. Optioneel.'),
  create_object: H('For a new customer also create a work location from the address.', 'Maak voor een nieuwe klant ook een werklocatie aan op het adres.'),
  // inventory & backups & email
  min_stock: H('When the stock reaches this number, the item is shown at the top of Inventory and on the dashboard. Empty = never warn.', 'Bij deze voorraad staat het artikel bovenaan in Voorraad en op het dashboard. Leeg = nooit waarschuwen.'),
  reorder_qty: H('How much you normally order; shown as advice when the stock is low. Optional.', 'Hoeveel je normaal bestelt; wordt als advies getoond bij lage voorraad. Optioneel.'),
  stock_location: H('Where it is stored (rack, shelf, van). Optional.', 'Waar het ligt (stelling, schap, bus). Optioneel.'),
  start_stock: H('What you have now; from here every movement is booked.', 'Wat je nu hebt; vanaf hier wordt elke mutatie geboekt.'),
  inventory_auto_deduct: H('Materials that mechanics register on a work order are taken off the stock automatically.', 'Materialen die monteurs op een werkbon registreren worden automatisch van de voorraad afgeboekt.'),
  backup_interval_minutes: H('How often a backup is made. Standard: once every 24 hours. Before every update a backup is made anyway.', 'Hoe vaak er een back-up wordt gemaakt. Standaard: eens per 24 uur. Voor elke update wordt sowieso een back-up gemaakt.'),
  backup_keep_days: H('How many days a daily backup is kept.', 'Hoeveel dagen een dagelijkse back-up bewaard blijft.'),
  webmail_url: H('Web address where you sign in to your mailbox (used by the “Sign in to email” button). Filled in when you choose a provider.', 'Webadres waar je inlogt op je mailbox (voor de knop “Inloggen bij e-mail”). Wordt ingevuld als je een provider kiest.'),
  // settings
  auto_hold_days: H('Customers are put on payment hold automatically after this many days overdue. 0 = only manually.', 'Klanten krijgen automatisch een betalingsblokkade na zoveel dagen achterstand. 0 = alleen handmatig.'),
  overdue_popup_days: H('From this many days overdue, Payment holds asks how to continue with the invoice.', 'Vanaf zoveel dagen achterstand vraagt Betalingsblokkades hoe je verder wilt met de factuur.'),
  dunning_auto_draft: H('Letters are prepared automatically; you always check and send them yourself.', 'Brieven worden automatisch klaargezet; je controleert en verstuurt ze altijd zelf.'),
  auto_archive_days: H('Finished records are archived after this many days. 0 = only manually.', 'Afgeronde records worden na zoveel dagen gearchiveerd. 0 = alleen handmatig.'),
  mail_auto_appointment: H('When a work order is planned, the customer gets a confirmation by email (one per visit).', 'Bij het inplannen van een werkbon krijgt de klant een bevestiging per e-mail (één per bezoek).'),
  mail_auto_workorder: H('When the customer signs, the work order is emailed as PDF.', 'Als de klant tekent, wordt de werkbon als PDF gemaild.'),
  company_iban: H('Your bank account; printed on invoices and letters and used for the payment QR code.', 'Je bankrekening; komt op facturen en brieven en wordt gebruikt voor de betaal-QR-code.'),
  sepa_creditor_id: H('Only needed for SEPA direct debit.', 'Alleen nodig voor SEPA-incasso.')
};
const FIELD_HELP_PAGE = {
  items: { name: H('Item name as it appears on quotations and invoices.', 'Artikelnaam zoals die op offertes en facturen staat.'), description: H('Longer description shown on quotations. Optional.', 'Langere omschrijving op offertes. Optioneel.') },
  objects: { name: H('Name of the location, e.g. “Bakery – shop” or the address.', 'Naam van de locatie, bijv. “Bakkerij – winkel” of het adres.'), code: H('Location code. Leave empty for an automatic code.', 'Locatiecode. Leeg laten voor een automatische code.') },
  workorders: { title: H('Short description of the job; the mechanic sees it in the agenda.', 'Korte omschrijving van de klus; de monteur ziet die in de agenda.'), description: H('Instructions for the mechanic. Optional.', 'Instructies voor de monteur. Optioneel.') },
  vault: { title: H('What the code is for, e.g. “Alarm shop”.', 'Waar de code voor is, bijv. “Alarm winkel”.'), visibility: H('“Office only”, or shared with every mechanic on jobs at this address. You can also share an entry per work order.', '“Alleen kantoor”, of gedeeld met elke monteur op klussen op dit adres. Je kunt een item ook per werkbon delen.'), object_id: H('The address this code belongs to. Only codes with an address can be shared with mechanics.', 'Het adres waar deze code bij hoort. Alleen codes met een adres kunnen met monteurs worden gedeeld.'), notes: H('Extra information, stored encrypted. Optional.', 'Extra informatie, versleuteld opgeslagen. Optioneel.') },
  inventory: { qty: H('Number of units (in the unit of the item).', 'Aantal (in de eenheid van het artikel).'), note: H('What it is about, e.g. supplier delivery or packing slip. Optional.', 'Waar het over gaat, bijv. levering of pakbon. Optioneel.') },
  letters: { title: H('Heading of the letter.', 'Kop van de brief.'), body: H('Letter text. {{invoice_table}} marks where the invoice list appears.', 'Tekst van de brief. {{invoice_table}} geeft aan waar de factuurlijst komt.') },
  'customer-forms': { name: H('Name of the form (only for you), or the name of the customer you send it to.', 'Naam van het formulier (alleen voor jou), of de naam van de klant aan wie je het stuurt.'), email: H('Where the form is sent to.', 'Waar het formulier heen gaat.') },
  users: { name: H('Full name, shown in the agenda and on work orders.', 'Volledige naam, zichtbaar in de agenda en op werkbonnen.'), email: H('Email of this user. Optional.', 'E-mail van deze gebruiker. Optioneel.'), active: H('Switched off = cannot sign in.', 'Uit = kan niet inloggen.') },
  templates: { name: H('Name of the layout (only for you).', 'Naam van de opmaak (alleen voor jou).'), title: H('Title printed on the document.', 'Titel die op het document komt.') }
};

function showHelp(scope, dialogTitle) {
  const nl = (typeof LANG !== 'undefined' && LANG === 'nl');
  const T = (h) => (h ? (nl ? h.nl : h.en) : '');
  const hash = location.hash || '';
  const ctx = (hash.match(/^#\/(m\/[a-z-]+|[a-z-]+)/) || [])[1] || '';
  scope = scope || document.getElementById('main') || document.getElementById('m-body') || document.body;
  const intro = dialogTitle ? '' : T((PAGE_HELP.find(([re]) => re.test(hash)) || [])[1]);
  const seen = new Set();
  const rows = [];
  for (const i of scope.querySelectorAll('input[name], select[name], textarea[name]')) {
    if (i.type === 'hidden' || seen.has(i.name) || i.closest('.info-skip')) continue;
    if (!i.offsetParent && !i.closest('details')) continue; // not visible
    seen.add(i.name);
    const lbl = i.closest('label');
    let label = (lbl?.querySelector('span')?.textContent || lbl?.textContent || i.placeholder || i.name).replace(/\s*\*\s*$/, '').trim();
    if (label.length > 90) label = label.slice(0, 87) + '…';
    const required = i.required || /\*\s*$/.test(lbl?.querySelector('span')?.textContent || '');
    const key = i.name.replace(/^custom:/, '');
    const text = T(FIELD_HELP_PAGE[ctx]?.[key] || FIELD_HELP[key]) || (i.name.startsWith('custom:') ? (nl ? 'Eigen extra veld (Instellingen). Optioneel.' : 'Your own extra field (Settings). Optional.') : '');
    rows.push({ label, required, text, type: i.type });
  }
  const pageTitle = dialogTitle || $('#main .page-head h1')?.childNodes[0]?.textContent || $('#mTitle')?.textContent || 'FieldPlan';
  modal({ title: 'ⓘ ' + pageTitle, wide: true,
    body: `<div class="help-pop">${intro ? `<p>${esc(intro)}</p>` : ''}
      ${rows.length ? `<table class="list help-table"><thead><tr><th>Field</th><th></th><th>What it is for</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.label)}</b></td><td>${r.required ? '<span class="badge rejected">Required</span>' : '<span class="badge">Optional</span>'}</td><td class="small">${esc(r.text)}</td></tr>`).join('')}</tbody></table>
      <p class="small muted">${nl ? '“Verplicht” moet ingevuld zijn voordat je kunt opslaan. “Optioneel” mag leeg blijven.' : '“Required” must be filled in before you can save. “Optional” can be left empty.'}</p>` : `<p class="small muted">${nl ? 'Op dit scherm staan geen invulvelden.' : 'There are no fields to fill in on this screen.'}</p>`}</div>`,
    buttons: [{ label: 'Close' }] });
}
