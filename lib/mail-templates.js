// Default email texts and dunning letter texts per language. Every text can be changed under Settings → Email.
// Placeholders: {{contact}} {{customer_name}} {{company_name}} {{sender_name}} {{invoice_number}} {{invoice_date}} {{amount}}
// {{amount_open}} {{due_date}} {{days_overdue}} {{company_iban}} {{quote_number}} {{valid_until}} {{wo_number}} {{wo_title}}
// {{date}} {{time_from}} {{time_to}} {{address}} {{mechanic}} {{form_link}} {{total_open}} {{pay_within_days}} {{costs}}
const SIG = { en: 'Kind regards,', nl: 'Met vriendelijke groet,', de: 'Mit freundlichen Grüßen', es: 'Atentamente,', fr: 'Cordialement,', pl: 'Z poważaniem' };
const DEAR = { en: 'Dear {{contact}},', nl: 'Beste {{contact}},', de: 'Guten Tag {{contact}},', es: 'Estimado/a {{contact}}:', fr: 'Bonjour {{contact}},', pl: 'Dzień dobry {{contact}},' };
const end = (l) => `\n\n${SIG[l]}\n{{sender_name}}\n{{company_name}}`;

const T = {
  en: {
    invoice: ['Invoice {{invoice_number}} from {{company_name}}', 'Please find attached invoice {{invoice_number}} for {{amount}}. We kindly ask you to pay it before {{due_date}}.'],
    quote: ['Quotation {{quote_number}} from {{company_name}}', 'Please find attached our quotation {{quote_number}}. It is valid until {{valid_until}}. Feel free to contact us with any questions.'],
    reminder: ['Payment reminder: invoice {{invoice_number}}', 'According to our records, invoice {{invoice_number}} of {{invoice_date}} for {{amount_open}} has not been paid yet. The due date was {{due_date}} ({{days_overdue}} days ago).\n\nWe kindly ask you to transfer the amount within 7 days to {{company_iban}}, quoting {{invoice_number}}. If you have already paid, please disregard this message.'],
    appointment: ['Appointment confirmation {{date}}', 'We hereby confirm our appointment:\n\nDate: {{date}}\nTime: {{time_from}} – {{time_to}}\nAddress: {{address}}\nMechanic: {{mechanic}}\nRegarding: {{wo_title}}\n\nIf this time does not suit you, please let us know as soon as possible.'],
    workorder: ['Work order {{wo_number}} completed', 'The work "{{wo_title}}" ({{wo_number}}) has been completed. Please find attached the work order with the work carried out.'],
    letter: ['{{letter_title}} — {{company_name}}', 'Please find attached our letter about your outstanding invoices ({{total_open}}).'],
    customer_form: ['Your details for {{company_name}}', 'To serve you well, we would like to receive your details.{{form_link_text}}\n\nYou can also simply reply to this email: fill in your details after the colons below and send it back.'],
    forward: ['', ''],
    form_link_text: '\n\nFill in the form online:\n{{form_link}}'
  },
  nl: {
    invoice: ['Factuur {{invoice_number}} van {{company_name}}', 'In de bijlage vindt u factuur {{invoice_number}} van {{amount}}. Wij verzoeken u vriendelijk deze vóór {{due_date}} te voldoen.'],
    quote: ['Offerte {{quote_number}} van {{company_name}}', 'In de bijlage vindt u onze offerte {{quote_number}}. Deze is geldig tot {{valid_until}}. Heeft u vragen, neem dan gerust contact met ons op.'],
    reminder: ['Betalingsherinnering: factuur {{invoice_number}}', 'Volgens onze administratie is factuur {{invoice_number}} van {{invoice_date}} ter hoogte van {{amount_open}} nog niet betaald. De vervaldatum was {{due_date}} ({{days_overdue}} dagen geleden).\n\nWij verzoeken u het bedrag binnen 7 dagen over te maken naar {{company_iban}} onder vermelding van {{invoice_number}}. Heeft u inmiddels betaald, dan kunt u dit bericht als niet verzonden beschouwen.'],
    appointment: ['Bevestiging afspraak {{date}}', 'Hierbij bevestigen wij onze afspraak:\n\nDatum: {{date}}\nTijd: {{time_from}} – {{time_to}}\nAdres: {{address}}\nMonteur: {{mechanic}}\nBetreft: {{wo_title}}\n\nKomt dit tijdstip u niet uit, laat het ons dan zo snel mogelijk weten.'],
    workorder: ['Werkbon {{wo_number}} afgerond', 'De werkzaamheden "{{wo_title}}" ({{wo_number}}) zijn afgerond. In de bijlage vindt u de werkbon met de uitgevoerde werkzaamheden.'],
    letter: ['{{letter_title}} — {{company_name}}', 'In de bijlage vindt u onze brief over uw openstaande facturen ({{total_open}}).'],
    customer_form: ['Uw gegevens voor {{company_name}}', 'Om u goed van dienst te kunnen zijn, ontvangen wij graag uw gegevens.{{form_link_text}}\n\nU kunt ook gewoon op deze e-mail antwoorden: vul uw gegevens in achter de dubbele punten hieronder en stuur de mail terug.'],
    forward: ['', ''],
    form_link_text: '\n\nVul het formulier online in:\n{{form_link}}'
  },
  de: {
    invoice: ['Rechnung {{invoice_number}} von {{company_name}}', 'anbei erhalten Sie die Rechnung {{invoice_number}} über {{amount}}. Wir bitten Sie, diese bis zum {{due_date}} zu begleichen.'],
    quote: ['Angebot {{quote_number}} von {{company_name}}', 'anbei erhalten Sie unser Angebot {{quote_number}}. Es ist gültig bis zum {{valid_until}}. Bei Fragen stehen wir Ihnen gerne zur Verfügung.'],
    reminder: ['Zahlungserinnerung: Rechnung {{invoice_number}}', 'laut unserer Buchhaltung ist die Rechnung {{invoice_number}} vom {{invoice_date}} über {{amount_open}} noch nicht bezahlt. Fällig war sie am {{due_date}} (vor {{days_overdue}} Tagen).\n\nBitte überweisen Sie den Betrag innerhalb von 7 Tagen auf {{company_iban}} mit dem Verwendungszweck {{invoice_number}}. Sollten Sie bereits gezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos.'],
    appointment: ['Terminbestätigung {{date}}', 'hiermit bestätigen wir unseren Termin:\n\nDatum: {{date}}\nUhrzeit: {{time_from}} – {{time_to}}\nAdresse: {{address}}\nMonteur: {{mechanic}}\nBetreff: {{wo_title}}\n\nFalls Ihnen dieser Termin nicht passt, geben Sie uns bitte so bald wie möglich Bescheid.'],
    workorder: ['Arbeitsauftrag {{wo_number}} abgeschlossen', 'die Arbeiten „{{wo_title}}“ ({{wo_number}}) sind abgeschlossen. Anbei erhalten Sie den Arbeitsauftrag mit den ausgeführten Arbeiten.'],
    letter: ['{{letter_title}} — {{company_name}}', 'anbei erhalten Sie unser Schreiben zu Ihren offenen Rechnungen ({{total_open}}).'],
    customer_form: ['Ihre Daten für {{company_name}}', 'damit wir Sie gut betreuen können, benötigen wir Ihre Daten.{{form_link_text}}\n\nSie können auch einfach auf diese E-Mail antworten: Tragen Sie Ihre Daten hinter den Doppelpunkten unten ein und senden Sie die Mail zurück.'],
    forward: ['', ''],
    form_link_text: '\n\nFormular online ausfüllen:\n{{form_link}}'
  },
  es: {
    invoice: ['Factura {{invoice_number}} de {{company_name}}', 'Adjuntamos la factura {{invoice_number}} por {{amount}}. Le rogamos que la abone antes del {{due_date}}.'],
    quote: ['Presupuesto {{quote_number}} de {{company_name}}', 'Adjuntamos nuestro presupuesto {{quote_number}}, válido hasta el {{valid_until}}. Si tiene alguna pregunta, no dude en contactarnos.'],
    reminder: ['Recordatorio de pago: factura {{invoice_number}}', 'Según nuestros registros, la factura {{invoice_number}} del {{invoice_date}} por {{amount_open}} aún no ha sido pagada. El vencimiento fue el {{due_date}} (hace {{days_overdue}} días).\n\nLe rogamos que transfiera el importe en un plazo de 7 días a {{company_iban}}, indicando {{invoice_number}}. Si ya ha pagado, ignore este mensaje.'],
    appointment: ['Confirmación de cita {{date}}', 'Le confirmamos nuestra cita:\n\nFecha: {{date}}\nHora: {{time_from}} – {{time_to}}\nDirección: {{address}}\nTécnico: {{mechanic}}\nAsunto: {{wo_title}}\n\nSi esta hora no le conviene, avísenos lo antes posible.'],
    workorder: ['Orden de trabajo {{wo_number}} finalizada', 'Los trabajos "{{wo_title}}" ({{wo_number}}) han finalizado. Adjuntamos la orden de trabajo con los trabajos realizados.'],
    letter: ['{{letter_title}} — {{company_name}}', 'Adjuntamos nuestra carta sobre sus facturas pendientes ({{total_open}}).'],
    customer_form: ['Sus datos para {{company_name}}', 'Para atenderle bien, nos gustaría recibir sus datos.{{form_link_text}}\n\nTambién puede responder a este correo: rellene sus datos después de los dos puntos y envíelo de vuelta.'],
    forward: ['', ''],
    form_link_text: '\n\nRellene el formulario en línea:\n{{form_link}}'
  },
  fr: {
    invoice: ['Facture {{invoice_number}} de {{company_name}}', 'Veuillez trouver ci-joint la facture {{invoice_number}} d’un montant de {{amount}}. Nous vous remercions de la régler avant le {{due_date}}.'],
    quote: ['Devis {{quote_number}} de {{company_name}}', 'Veuillez trouver ci-joint notre devis {{quote_number}}, valable jusqu’au {{valid_until}}. N’hésitez pas à nous contacter pour toute question.'],
    reminder: ['Rappel de paiement : facture {{invoice_number}}', 'Selon nos registres, la facture {{invoice_number}} du {{invoice_date}} d’un montant de {{amount_open}} n’a pas encore été réglée. L’échéance était le {{due_date}} (il y a {{days_overdue}} jours).\n\nNous vous prions de virer le montant sous 7 jours sur {{company_iban}} en indiquant {{invoice_number}}. Si vous avez déjà payé, veuillez ne pas tenir compte de ce message.'],
    appointment: ['Confirmation de rendez-vous {{date}}', 'Nous vous confirmons notre rendez-vous :\n\nDate : {{date}}\nHeure : {{time_from}} – {{time_to}}\nAdresse : {{address}}\nTechnicien : {{mechanic}}\nObjet : {{wo_title}}\n\nSi cet horaire ne vous convient pas, merci de nous prévenir dès que possible.'],
    workorder: ['Bon d’intervention {{wo_number}} terminé', 'Les travaux « {{wo_title}} » ({{wo_number}}) sont terminés. Veuillez trouver ci-joint le bon d’intervention avec les travaux réalisés.'],
    letter: ['{{letter_title}} — {{company_name}}', 'Veuillez trouver ci-joint notre courrier concernant vos factures impayées ({{total_open}}).'],
    customer_form: ['Vos coordonnées pour {{company_name}}', 'Afin de bien vous servir, nous souhaitons recevoir vos coordonnées.{{form_link_text}}\n\nVous pouvez aussi simplement répondre à cet e-mail : complétez vos coordonnées après les deux-points ci-dessous et renvoyez-le.'],
    forward: ['', ''],
    form_link_text: '\n\nRemplissez le formulaire en ligne :\n{{form_link}}'
  },
  pl: {
    invoice: ['Faktura {{invoice_number}} od {{company_name}}', 'W załączniku przesyłamy fakturę {{invoice_number}} na kwotę {{amount}}. Prosimy o zapłatę do {{due_date}}.'],
    quote: ['Oferta {{quote_number}} od {{company_name}}', 'W załączniku przesyłamy ofertę {{quote_number}}, ważną do {{valid_until}}. W razie pytań prosimy o kontakt.'],
    reminder: ['Przypomnienie o płatności: faktura {{invoice_number}}', 'Według naszych danych faktura {{invoice_number}} z dnia {{invoice_date}} na kwotę {{amount_open}} nie została jeszcze opłacona. Termin płatności upłynął {{due_date}} ({{days_overdue}} dni temu).\n\nProsimy o przelew w ciągu 7 dni na konto {{company_iban}} z tytułem {{invoice_number}}. Jeśli płatność została już dokonana, prosimy zignorować tę wiadomość.'],
    appointment: ['Potwierdzenie wizyty {{date}}', 'Potwierdzamy termin wizyty:\n\nData: {{date}}\nGodzina: {{time_from}} – {{time_to}}\nAdres: {{address}}\nMonter: {{mechanic}}\nDotyczy: {{wo_title}}\n\nJeśli ten termin nie odpowiada, prosimy o jak najszybszą informację.'],
    workorder: ['Zlecenie {{wo_number}} zakończone', 'Prace „{{wo_title}}” ({{wo_number}}) zostały zakończone. W załączniku przesyłamy zlecenie z opisem wykonanych prac.'],
    letter: ['{{letter_title}} — {{company_name}}', 'W załączniku przesyłamy pismo dotyczące nieopłaconych faktur ({{total_open}}).'],
    customer_form: ['Twoje dane dla {{company_name}}', 'Aby dobrze Cię obsłużyć, prosimy o przesłanie danych.{{form_link_text}}\n\nMożesz też po prostu odpowiedzieć na tę wiadomość: wpisz swoje dane po dwukropkach poniżej i odeślij.'],
    forward: ['', ''],
    form_link_text: '\n\nWypełnij formularz online:\n{{form_link}}'
  }
};

// Dunning letters: level 1 = friendly reminder, 2 = second reminder, 3 = final notice
const LETTERS = {
  en: {
    1: ['Payment reminder', 'We have not yet received payment for the invoice(s) below. Perhaps this has escaped your attention.\n\nWe kindly ask you to pay the outstanding amount of {{total_open}} within {{pay_within_days}} days to {{company_iban}}, quoting the invoice number(s). If you have already paid, please disregard this letter.'],
    2: ['Second reminder', 'Despite our earlier reminder, we have still not received payment for the invoice(s) below.\n\nWe urgently request that you pay the outstanding amount of {{total_open}} within {{pay_within_days}} days to {{company_iban}}. If you are unable to pay, please contact us to make an arrangement.'],
    3: ['Final notice', 'Despite previous reminders, the invoice(s) below remain unpaid. This is our final notice.\n\nWe give you a final opportunity to pay the outstanding amount of {{total_open}}{{costs_text}} within {{pay_within_days}} days to {{company_iban}}. If we have not received payment by then, we will hand the claim over for collection without further notice. All resulting costs will be charged to you.'],
    costs_text: ', plus collection costs of {{costs}} (total {{total_with_costs}})',
    table: ['Invoice', 'Invoice date', 'Due date', 'Days overdue', 'Open', 'Total']
  },
  nl: {
    1: ['Betalingsherinnering', 'Wij hebben de betaling van onderstaande factuur/facturen nog niet ontvangen. Mogelijk is dit aan uw aandacht ontsnapt.\n\nWij verzoeken u vriendelijk het openstaande bedrag van {{total_open}} binnen {{pay_within_days}} dagen over te maken naar {{company_iban}}, onder vermelding van het factuurnummer. Heeft u inmiddels betaald, dan kunt u deze brief als niet verzonden beschouwen.'],
    2: ['Tweede herinnering', 'Ondanks onze eerdere herinnering hebben wij de betaling van onderstaande factuur/facturen nog steeds niet ontvangen.\n\nWij verzoeken u dringend het openstaande bedrag van {{total_open}} binnen {{pay_within_days}} dagen over te maken naar {{company_iban}}. Kunt u niet betalen, neem dan contact met ons op om een betalingsregeling te treffen.'],
    3: ['Aanmaning / ingebrekestelling', 'Ondanks eerdere herinneringen zijn onderstaande facturen nog steeds niet betaald. Hierbij stellen wij u in gebreke.\n\nWij geven u een laatste gelegenheid om het openstaande bedrag van {{total_open}}{{costs_text}} binnen {{pay_within_days}} dagen over te maken naar {{company_iban}}. Hebben wij de betaling dan niet ontvangen, dan dragen wij de vordering zonder nadere aankondiging over aan een incassobureau. Alle daaruit voortvloeiende kosten komen voor uw rekening.'],
    costs_text: ', vermeerderd met incassokosten van {{costs}} (totaal {{total_with_costs}})',
    table: ['Factuur', 'Factuurdatum', 'Vervaldatum', 'Dagen te laat', 'Openstaand', 'Totaal']
  },
  de: {
    1: ['Zahlungserinnerung', 'Für die unten aufgeführte(n) Rechnung(en) konnten wir noch keinen Zahlungseingang feststellen. Vielleicht ist dies Ihrer Aufmerksamkeit entgangen.\n\nWir bitten Sie, den offenen Betrag von {{total_open}} innerhalb von {{pay_within_days}} Tagen auf {{company_iban}} unter Angabe der Rechnungsnummer zu überweisen. Sollten Sie bereits gezahlt haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.'],
    2: ['Zweite Mahnung', 'Trotz unserer Zahlungserinnerung ist die Zahlung der unten aufgeführten Rechnung(en) noch nicht eingegangen.\n\nWir fordern Sie dringend auf, den offenen Betrag von {{total_open}} innerhalb von {{pay_within_days}} Tagen auf {{company_iban}} zu überweisen. Wenn Sie nicht zahlen können, setzen Sie sich bitte mit uns in Verbindung, um eine Vereinbarung zu treffen.'],
    3: ['Letzte Mahnung', 'Trotz vorheriger Mahnungen sind die unten aufgeführten Rechnungen weiterhin unbezahlt. Dies ist unsere letzte Mahnung.\n\nWir geben Ihnen eine letzte Gelegenheit, den offenen Betrag von {{total_open}}{{costs_text}} innerhalb von {{pay_within_days}} Tagen auf {{company_iban}} zu überweisen. Andernfalls übergeben wir die Forderung ohne weitere Ankündigung einem Inkassounternehmen. Alle dadurch entstehenden Kosten gehen zu Ihren Lasten.'],
    costs_text: ' zuzüglich Mahnkosten von {{costs}} (insgesamt {{total_with_costs}})',
    table: ['Rechnung', 'Rechnungsdatum', 'Fällig am', 'Tage überfällig', 'Offen', 'Gesamt']
  },
  es: {
    1: ['Recordatorio de pago', 'Todavía no hemos recibido el pago de la(s) factura(s) indicada(s) a continuación. Quizás se le haya pasado por alto.\n\nLe rogamos que abone el importe pendiente de {{total_open}} en un plazo de {{pay_within_days}} días a {{company_iban}}, indicando el número de factura. Si ya ha pagado, ignore esta carta.'],
    2: ['Segundo recordatorio', 'A pesar de nuestro recordatorio anterior, aún no hemos recibido el pago de la(s) factura(s) indicada(s) a continuación.\n\nLe solicitamos con urgencia que abone el importe pendiente de {{total_open}} en un plazo de {{pay_within_days}} días a {{company_iban}}. Si no puede pagar, póngase en contacto con nosotros para llegar a un acuerdo.'],
    3: ['Último aviso', 'A pesar de los recordatorios anteriores, las facturas indicadas siguen sin pagarse. Este es nuestro último aviso.\n\nLe damos una última oportunidad para abonar el importe pendiente de {{total_open}}{{costs_text}} en un plazo de {{pay_within_days}} días a {{company_iban}}. Si para entonces no hemos recibido el pago, trasladaremos la reclamación a una agencia de cobros sin más aviso. Todos los costes derivados correrán a su cargo.'],
    costs_text: ', más gastos de cobro de {{costs}} (total {{total_with_costs}})',
    table: ['Factura', 'Fecha', 'Vencimiento', 'Días de retraso', 'Pendiente', 'Total']
  },
  fr: {
    1: ['Rappel de paiement', 'Nous n’avons pas encore reçu le paiement de la ou des facture(s) ci-dessous. Cela a peut-être échappé à votre attention.\n\nNous vous prions de régler le montant dû de {{total_open}} sous {{pay_within_days}} jours sur {{company_iban}}, en indiquant le numéro de facture. Si vous avez déjà payé, veuillez ne pas tenir compte de ce courrier.'],
    2: ['Deuxième rappel', 'Malgré notre précédent rappel, nous n’avons toujours pas reçu le paiement de la ou des facture(s) ci-dessous.\n\nNous vous demandons instamment de régler le montant dû de {{total_open}} sous {{pay_within_days}} jours sur {{company_iban}}. Si vous ne pouvez pas payer, contactez-nous pour convenir d’un échéancier.'],
    3: ['Mise en demeure', 'Malgré nos rappels, les factures ci-dessous restent impayées. Par la présente, nous vous mettons en demeure.\n\nNous vous accordons un dernier délai de {{pay_within_days}} jours pour régler le montant dû de {{total_open}}{{costs_text}} sur {{company_iban}}. À défaut, nous confierons le recouvrement à un organisme spécialisé sans autre préavis. Tous les frais en découlant seront à votre charge.'],
    costs_text: ', majoré de frais de recouvrement de {{costs}} (total {{total_with_costs}})',
    table: ['Facture', 'Date', 'Échéance', 'Jours de retard', 'Restant dû', 'Total']
  },
  pl: {
    1: ['Przypomnienie o płatności', 'Nie otrzymaliśmy jeszcze płatności za poniższą fakturę/faktury. Być może umknęło to Państwa uwadze.\n\nProsimy o wpłatę zaległej kwoty {{total_open}} w ciągu {{pay_within_days}} dni na konto {{company_iban}}, podając numer faktury. Jeśli płatność została już dokonana, prosimy zignorować to pismo.'],
    2: ['Drugie przypomnienie', 'Pomimo wcześniejszego przypomnienia nadal nie otrzymaliśmy płatności za poniższą fakturę/faktury.\n\nPilnie prosimy o wpłatę zaległej kwoty {{total_open}} w ciągu {{pay_within_days}} dni na konto {{company_iban}}. Jeśli nie mogą Państwo zapłacić, prosimy o kontakt w celu ustalenia warunków spłaty.'],
    3: ['Ostateczne wezwanie do zapłaty', 'Pomimo wcześniejszych przypomnień poniższe faktury pozostają nieopłacone. Niniejszym wzywamy do zapłaty.\n\nDajemy ostatnią możliwość wpłaty zaległej kwoty {{total_open}}{{costs_text}} w ciągu {{pay_within_days}} dni na konto {{company_iban}}. W przeciwnym razie przekażemy wierzytelność do windykacji bez dalszego uprzedzenia. Wszystkie związane z tym koszty poniosą Państwo.'],
    costs_text: ', powiększonej o koszty windykacji w wysokości {{costs}} (razem {{total_with_costs}})',
    table: ['Faktura', 'Data', 'Termin', 'Dni zwłoki', 'Do zapłaty', 'Razem']
  }
};

const LANGS = ['en', 'nl', 'de', 'es', 'fr', 'pl'];
const lang = (l) => (LANGS.includes(l) ? l : 'en');
function defaultMail(kind, l) {
  l = lang(l);
  const t = (T[l][kind] || T.en[kind] || ['', '']);
  if (kind === 'forward') return { subject: '', body: `${end(l).trim()}` };
  return { subject: t[0], body: `${DEAR[l]}\n\n${t[1]}${end(l)}` };
}
const formLinkText = (l) => T[lang(l)].form_link_text;
const letterText = (level, l) => { const x = LETTERS[lang(l)]; return { title: x[level][0], body: `${DEAR[lang(l)]}\n\n${x[level][1]}${end(lang(l))}` }; };
const letterExtra = (l) => ({ costs_text: LETTERS[lang(l)].costs_text, table: LETTERS[lang(l)].table });
function fill(text, vars) { return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : '')); }

module.exports = { defaultMail, formLinkText, letterText, letterExtra, fill, KINDS: ['invoice', 'quote', 'reminder', 'appointment', 'workorder', 'letter', 'customer_form'] };
