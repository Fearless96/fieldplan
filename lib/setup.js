// First-time company setup: type of company (only once) and company language.
const { INDUSTRIES, applyIndustry } = require('./industry');
const LANGS = ['nl', 'en', 'es', 'de', 'pl', 'fr'];

// Default document texts per language (used when the company language is chosen and the texts were not changed yet)
const DOC_DEFAULTS = {
  en: { quote: 'Quotation', invoice: 'Invoice',
    qIntro: 'Dear {{customer_contact}},\n\nThank you for your inquiry. As agreed we are pleased to offer you the following quotation.',
    qOutro: 'This quotation is valid until {{valid_until}}. We hope to have made you a suitable offer and look forward to your order.\n\nKind regards,\n{{company_name}}',
    iIntro: 'Dear {{customer_contact}},\n\nFor the work carried out we hereby invoice you as follows:' },
  nl: { quote: 'Offerte', invoice: 'Factuur',
    qIntro: 'Geachte {{customer_contact}},\n\nHartelijk dank voor uw aanvraag. Zoals afgesproken bieden wij u graag de volgende offerte aan.',
    qOutro: 'Deze offerte is geldig tot {{valid_until}}. Wij hopen u een passende aanbieding te hebben gedaan en zien uw opdracht graag tegemoet.\n\nMet vriendelijke groet,\n{{company_name}}',
    iIntro: 'Geachte {{customer_contact}},\n\nVoor de uitgevoerde werkzaamheden brengen wij u het volgende in rekening:' },
  es: { quote: 'Presupuesto', invoice: 'Factura',
    qIntro: 'Estimado/a {{customer_contact}}:\n\nGracias por su solicitud. Tal como acordamos, le ofrecemos el siguiente presupuesto.',
    qOutro: 'Este presupuesto es válido hasta el {{valid_until}}. Esperamos que la oferta sea de su interés y quedamos a la espera de su pedido.\n\nAtentamente,\n{{company_name}}',
    iIntro: 'Estimado/a {{customer_contact}}:\n\nPor los trabajos realizados le facturamos lo siguiente:' },
  de: { quote: 'Angebot', invoice: 'Rechnung',
    qIntro: 'Sehr geehrte(r) {{customer_contact}},\n\nvielen Dank für Ihre Anfrage. Wie besprochen unterbreiten wir Ihnen gerne folgendes Angebot.',
    qOutro: 'Dieses Angebot ist gültig bis {{valid_until}}. Wir hoffen, Ihnen ein passendes Angebot gemacht zu haben, und freuen uns auf Ihren Auftrag.\n\nMit freundlichen Grüßen\n{{company_name}}',
    iIntro: 'Sehr geehrte(r) {{customer_contact}},\n\nfür die ausgeführten Arbeiten berechnen wir Ihnen Folgendes:' },
  pl: { quote: 'Oferta', invoice: 'Faktura',
    qIntro: 'Szanowni Państwo,\n\ndziękujemy za zapytanie. Zgodnie z ustaleniami przedstawiamy następującą ofertę.',
    qOutro: 'Oferta jest ważna do {{valid_until}}. Mamy nadzieję, że oferta spełni Państwa oczekiwania, i czekamy na zamówienie.\n\nZ poważaniem\n{{company_name}}',
    iIntro: 'Szanowni Państwo,\n\nza wykonane prace wystawiamy następujący rachunek:' },
  fr: { quote: 'Devis', invoice: 'Facture',
    qIntro: 'Madame, Monsieur {{customer_contact}},\n\nNous vous remercions de votre demande. Comme convenu, nous avons le plaisir de vous proposer le devis suivant.',
    qOutro: "Ce devis est valable jusqu'au {{valid_until}}. Nous espérons que notre offre vous conviendra et restons dans l'attente de votre commande.\n\nCordialement,\n{{company_name}}",
    iIntro: 'Madame, Monsieur {{customer_contact}},\n\nPour les travaux réalisés, nous vous facturons ce qui suit :' }
};
const ALL_DEFAULT_TEXTS = (k) => Object.values(DOC_DEFAULTS).map((d) => d[k]);

function setCompanyLanguage(db, lang) {
  if (!LANGS.includes(lang)) return;
  const set = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const getS = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value;
  const d = DOC_DEFAULTS[lang];
  set.run('language', lang);
  // only replace texts that are still one of the standard texts (never overwrite your own wording)
  if (!getS('quote_title_default') || ALL_DEFAULT_TEXTS('quote').includes(getS('quote_title_default'))) set.run('quote_title_default', d.quote);
  if (!getS('invoice_title_default') || ALL_DEFAULT_TEXTS('invoice').includes(getS('invoice_title_default'))) set.run('invoice_title_default', d.invoice);
  for (const t of db.prepare('SELECT id, doc_type, intro_default, outro_default FROM templates').all()) {
    const upd = {};
    if (t.doc_type === 'quote') {
      if (!t.intro_default || ALL_DEFAULT_TEXTS('qIntro').includes(t.intro_default)) upd.intro_default = d.qIntro;
      if (!t.outro_default || ALL_DEFAULT_TEXTS('qOutro').includes(t.outro_default)) upd.outro_default = d.qOutro;
    }
    if (t.doc_type === 'invoice' && (!t.intro_default || ALL_DEFAULT_TEXTS('iIntro').includes(t.intro_default))) upd.intro_default = d.iIntro;
    for (const [k, v] of Object.entries(upd)) db.prepare(`UPDATE templates SET ${k}=? WHERE id=?`).run(v, t.id);
  }
}

function register(app, c) {
  const { db, getSettings, role, wrap, log } = c;
  // chosen in the desktop setup on the main computer → applied once at the first start
  const st = getSettings();
  if (st.language && !st.language_applied) { setCompanyLanguage(db, st.language); db.prepare("INSERT INTO settings (key,value) VALUES ('language_applied','1') ON CONFLICT(key) DO UPDATE SET value='1'").run(); }
  if (st.industry && st.industry_applied !== '1') { try { applyIndustry(db, st.industry, getSettings().language || 'en'); } catch (e) { console.error('industry', e); } }

  app.get('/api/setup/status', (req, res) => {
    const s = getSettings();
    res.json({ industry: s.industry || null, done: s.industry_applied === '1', language: s.language || null,
      industries: Object.entries(INDUSTRIES).map(([key, l]) => ({ key, label: l.en, label_nl: l.nl })) });
  });
  app.post('/api/setup/company', role('admin'), wrap((req, res) => {
    const s = getSettings();
    if (s.industry_applied === '1') return res.status(400).json({ error: 'The type of company was already chosen during the first setup' });
    const industry = String(req.body.industry || '');
    if (!INDUSTRIES[industry]) return res.status(400).json({ error: 'Choose the type of company', field: 'industry' });
    const lang = LANGS.includes(req.body.language) ? req.body.language : (s.language || 'en');
    setCompanyLanguage(db, lang);
    const r = applyIndustry(db, industry, lang);
    try { c.hooks?.industryApplied?.(industry); } catch (e) { console.error(e); }
    log('setup', 0, req.user.id, 'company type chosen', industry);
    res.json({ ok: true, ...r });
  }));
  // the company language can always be changed by the administrator
  app.put('/api/setup/language', role('admin'), wrap((req, res) => {
    if (!LANGS.includes(req.body.language)) return res.status(400).json({ error: 'Unknown language', field: 'language' });
    setCompanyLanguage(db, req.body.language);
    res.json({ ok: true });
  }));
}

module.exports = { register, setCompanyLanguage, LANGS };
