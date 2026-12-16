// Multiple companies (side businesses) under one login.
// One installation can hold several companies. Staff sign in with the same account and, when there is more than
// one company, pick which business they want to work in. Each company has its own identity (name, address, VAT,
// IBAN, document prefixes, logo) that is used on its documents. Customers, objects, work orders, quotations,
// invoices, purchase orders, supplier invoices and calculations each belong to one company and are only shown
// when that company is the active one. Employees and the item/price database are shared across the companies.
//
// Design note: when only ONE company exists (every existing installation, and all automated tests), nothing is
// filtered and behaviour is unchanged. Scoping only switches on once a second company is added.

const COMPANY_COLS = ['name', 'legal_name', 'address', 'zip', 'city', 'country', 'phone', 'email', 'website',
  'vat', 'coc', 'iban', 'bic', 'sepa_creditor_id', 'quote_prefix', 'invoice_prefix', 'workorder_prefix',
  'po_prefix', 'customer_prefix', 'logo_attachment_id', 'color', 'active'];
// tables that carry a company_id and are scoped to the active company
const SCOPED_TABLES = ['customers', 'objects', 'workorders', 'quotes', 'invoices'];
// company field -> the settings key it overrides when that company prints a document
const OVERLAY = {
  name: 'company_name', legal_name: 'company_legal_name', address: 'company_address', zip: 'company_zip',
  city: 'company_city', phone: 'company_phone', email: 'company_email', website: 'company_website',
  vat: 'company_vat', coc: 'company_coc', iban: 'company_iban', bic: 'company_bic',
  sepa_creditor_id: 'sepa_creditor_id', quote_prefix: 'quote_prefix', invoice_prefix: 'invoice_prefix',
  workorder_prefix: 'workorder_prefix', customer_prefix: 'customer_prefix'
};

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, role, can, isOffice, getSettings, nowStr, FieldError } = c;

  // ---- schema ----
  db.exec(`CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, legal_name TEXT,
    address TEXT, zip TEXT, city TEXT, country TEXT DEFAULT 'NL',
    phone TEXT, email TEXT, website TEXT,
    vat TEXT, coc TEXT, iban TEXT, bic TEXT, sepa_creditor_id TEXT,
    quote_prefix TEXT, invoice_prefix TEXT, workorder_prefix TEXT, po_prefix TEXT, customer_prefix TEXT,
    logo_attachment_id INTEGER, color TEXT DEFAULT '#1f4e8c',
    is_main INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );`);
  const hasCol = (t, col) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === col);
  for (const t of [...SCOPED_TABLES, 'items']) if (!hasCol(t, 'company_id')) db.exec(`ALTER TABLE ${t} ADD COLUMN company_id INTEGER`);
  if (!hasCol('sessions', 'company_id')) db.exec('ALTER TABLE sessions ADD COLUMN company_id INTEGER');

  // seed the main company from the current company_* settings (once)
  if (get('SELECT COUNT(*) n FROM companies').n === 0) {
    const s = getSettings();
    insert('companies', {
      name: s.company_name || 'Your company', legal_name: s.company_legal_name || null,
      address: s.company_address, zip: s.company_zip, city: s.company_city, country: 'NL',
      phone: s.company_phone, email: s.company_email, website: s.company_website,
      vat: s.company_vat, coc: s.company_coc, iban: s.company_iban, bic: s.company_bic, sepa_creditor_id: s.sepa_creditor_id,
      quote_prefix: s.quote_prefix, invoice_prefix: s.invoice_prefix, workorder_prefix: s.workorder_prefix,
      po_prefix: s.po_prefix || 'INK', customer_prefix: s.customer_prefix, is_main: 1, active: 1
    });
  }
  const mainId = () => get('SELECT id FROM companies ORDER BY is_main DESC, id LIMIT 1')?.id || 1;
  // existing rows with no company yet belong to the main company
  for (const t of SCOPED_TABLES) run(`UPDATE ${t} SET company_id=? WHERE company_id IS NULL`, mainId());

  const companyCount = () => get('SELECT COUNT(*) n FROM companies WHERE active=1').n;

  // ---- helpers exposed on ctx (used by other modules + server.js) ----
  // the company the signed-in session is working in (defaults to the main/first company)
  c.activeCompanyId = (req) => {
    const id = req?.user?.company_id;
    if (id && get('SELECT 1 FROM companies WHERE id=? AND active=1', id)) return id;
    return mainId();
  };
  // SQL fragment to limit a query to the active company (empty while only one company exists → tests unaffected)
  c.companyScope = (req, alias) => {
    if (companyCount() <= 1) return '';
    const a = alias ? alias + '.' : '';
    return ` AND ${a}company_id=${Number(c.activeCompanyId(req))}`;
  };
  c.companyStamp = (req) => (companyCount() <= 1 ? mainId() : c.activeCompanyId(req));
  // settings overlay so a document prints with ITS company's identity
  c.companyOverlay = (companyId) => {
    if (!companyId) return {};
    const co = get('SELECT * FROM companies WHERE id=?', companyId);
    if (!co) return {};
    const out = {};
    for (const [field, key] of Object.entries(OVERLAY)) if (co[field]) out[key] = co[field];
    return out;
  };
  c.companyName = (id) => get('SELECT name FROM companies WHERE id=?', id)?.name || null;

  // ---- API ----
  // everyone who is logged in can see the list (to switch) and which one is active
  app.get('/api/companies', (req, res) => {
    const list = all('SELECT id,name,legal_name,city,color,is_main,active FROM companies ORDER BY is_main DESC, name');
    res.json({ companies: list, active: c.activeCompanyId(req), multi: companyCount() > 1, can_manage: req.user.role === 'admin' });
  });
  // switch the active company for this session
  app.post('/api/companies/switch', wrap((req, res) => {
    const id = Number(req.body.company_id);
    const co = get('SELECT id FROM companies WHERE id=? AND active=1', id);
    if (!co) throw new FieldError('company_id', 'Unknown company');
    const token = (req.headers.cookie || '').match(/fp_token=([^;]+)/)?.[1] || (req.headers.authorization || '').replace('Bearer ', '');
    if (token) run('UPDATE sessions SET company_id=? WHERE token=?', id, decodeURIComponent(token));
    res.json({ ok: true, active: id });
  }));
  app.get('/api/companies/:id', role('admin'), (req, res) => {
    const co = get('SELECT * FROM companies WHERE id=?', req.params.id);
    co ? res.json(co) : res.status(404).json({ error: 'Not found' });
  });
  app.post('/api/companies', role('admin'), wrap((req, res) => {
    const d = c.pick(req.body, COMPANY_COLS);
    if (!d.name) throw new FieldError('name', 'Company name is required');
    d.po_prefix = d.po_prefix || 'INK';
    const id = insert('companies', d);
    res.json({ id });
  }));
  app.put('/api/companies/:id', role('admin'), wrap((req, res) => {
    const d = c.pick(req.body, COMPANY_COLS);
    if (d.name === '') throw new FieldError('name', 'Company name is required');
    c.update('companies', req.params.id, d);
    // keep the main company and the global company_* settings in step (so existing single-company flows match)
    const co = get('SELECT * FROM companies WHERE id=?', req.params.id);
    if (co && co.is_main) {
      const set = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      for (const [field, key] of Object.entries(OVERLAY)) if (co[field] != null) set.run(key, String(co[field]));
    }
    res.json({ ok: true });
  }));
  app.delete('/api/companies/:id', role('admin'), wrap((req, res) => {
    const co = get('SELECT * FROM companies WHERE id=?', req.params.id);
    if (!co) return res.status(404).json({ error: 'Not found' });
    if (co.is_main) throw new FieldError(null, 'The main company cannot be removed');
    const used = SCOPED_TABLES.some((t) => get(`SELECT 1 FROM ${t} WHERE company_id=? LIMIT 1`, co.id));
    if (used) { run('UPDATE companies SET active=0 WHERE id=?', co.id); return res.json({ ok: true, deactivated: true }); }
    run('DELETE FROM companies WHERE id=?', co.id);
    res.json({ ok: true });
  }));
}
module.exports = { register, SCOPED_TABLES };
