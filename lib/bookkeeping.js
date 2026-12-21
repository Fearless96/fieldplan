// Bookkeeping / financial segment:
//  - General ledger account numbers (grootboekrekeningen) + VAT codes (btw-codes), both seeded with a small NL chart.
//  - Posting journal ("Poster Journaal"): double-entry journal lines derived from sales invoices and purchase invoices.
//  - VAT return worksheet (btw-aangifte) with the Dutch rubrics for a chosen period — figures to CHECK before filing.
//  - Revenue per month and per year, an annual overview and the data for a revenue graph from the earliest date.
//  - Accounts receivable (debiteuren) and accounts payable (crediteuren) ledgers + a reconciliation that shows the
//    difference between what is owed to us and what we owe ("payment on its way").
//  - Payment batches, including to suppliers in other countries (Germany, Poland), exported as SEPA pain.001.
//
// NOTE: VAT and revenue figures are worksheets generated from the invoices in this system. They must be verified
// against the bookkeeping before they are used for an official VAT return or annual accounts.
const bank = require('./bank');
const taxnl = require('./tax-nl');

function register(app, c) {
  const { db, all, get, run, insert, update, pick, wrap, need, role, getSettings, today, num, FieldError } = c;
  const crypto = c.crypto || require('crypto');
  const may = need('bookkeeping');
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  // resolve a ledger account number by its role, so renumbering by the bookkeeper flows through everywhere
  const DEFAULT_CODE = { debtors: '1300', creditors: '1500', vat_out_high: '1520', vat_out_low: '1530', vat_out_other: '1535', vat_reverse: '1536', vat_in: '1540', vat_suspense: '1550', rev_high: '8000', rev_low: '8010', rev_zero: '8020', rev_reverse: '8030', rev_export: '8040', rev_eu: '8050', cost: '4000' };
  const accByRole = (role2) => (get('SELECT code FROM gl_accounts WHERE role=? AND active=1 ORDER BY id LIMIT 1', role2) || {}).code || DEFAULT_CODE[role2] || '';

  db.exec(`CREATE TABLE IF NOT EXISTS gl_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name TEXT, type TEXT DEFAULT 'other', vat_code TEXT, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS vat_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name TEXT, rate REAL DEFAULT 0, kind TEXT DEFAULT 'both', rubriek TEXT, active INTEGER DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS vat_filings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, period_from TEXT, period_to TEXT, period_label TEXT, type TEXT,
    to_pay REAL, status TEXT DEFAULT 'prepared', method TEXT, reference TEXT, message TEXT, payload TEXT, filed_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS vpb_years (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, year INTEGER,
    opening_loss REAL DEFAULT 0, result_override REAL, adjustments TEXT, notes TEXT, updated_at TEXT
  );`);
  // additive migration: a role so a ledger account keeps its meaning even when the bookkeeper renumbers it
  if (!db.prepare('PRAGMA table_info(gl_accounts)').all().some((x) => x.name === 'role')) db.exec('ALTER TABLE gl_accounts ADD COLUMN role TEXT');
  // additive migration: the VAT scenario of a sales invoice (domestic / EU / export / reverse charge / exempt)
  if (!db.prepare('PRAGMA table_info(invoices)').all().some((x) => x.name === 'vat_scenario')) db.exec("ALTER TABLE invoices ADD COLUMN vat_scenario TEXT DEFAULT 'domestic'");
  // tax-filing settings (RSIN for the tax identity + optional Digipoort transmission the company configures itself)
  for (const [k, v] of [['company_rsin', ''], ['tax_digipoort_enabled', '0'], ['tax_digipoort_endpoint', ''], ['tax_digipoort_cert', ''], ['company_vpb_liable', '1']]) run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', k, v);

  // ---- seed a Dutch SME chart of accounts with roles + the official BTW codes (only when empty) ----
  // role keys used across the bookkeeping: debtors, creditors, vat_out_high, vat_out_low, vat_out_other,
  // vat_reverse, vat_in, vat_suspense, rev_high, rev_low, rev_zero, rev_reverse, rev_export, rev_eu, cost
  if (!get('SELECT 1 FROM gl_accounts LIMIT 1')) {
    const seed = [
      ['1000', 'Kas', 'asset', null, null], ['1100', 'Bank', 'asset', null, null], ['1300', 'Debiteuren', 'asset', null, 'debtors'],
      ['1500', 'Crediteuren', 'liability', null, 'creditors'], ['1520', 'Af te dragen btw hoog', 'vat', null, 'vat_out_high'],
      ['1530', 'Af te dragen btw laag', 'vat', null, 'vat_out_low'], ['1535', 'Af te dragen btw overig', 'vat', null, 'vat_out_other'],
      ['1536', 'Btw verlegd', 'vat', null, 'vat_reverse'], ['1540', 'Te vorderen voorbelasting', 'vat', null, 'vat_in'],
      ['1550', 'Af te dragen btw (saldo)', 'vat', null, 'vat_suspense'],
      ['4000', 'Inkoop materialen', 'cost', null, 'cost'], ['4300', 'Autokosten', 'cost', null, null], ['4400', 'Huisvestingskosten', 'cost', null, null],
      ['4500', 'Loonkosten', 'cost', null, null], ['4600', 'Algemene kosten', 'cost', null, null],
      ['8000', 'Omzet hoog (21%)', 'revenue', '21', 'rev_high'], ['8010', 'Omzet laag (9%)', 'revenue', '9', 'rev_low'],
      ['8020', 'Omzet 0% / onbelast', 'revenue', '0', 'rev_zero'], ['8030', 'Omzet btw verlegd', 'revenue', '0', 'rev_reverse'],
      ['8040', 'Omzet uitvoer (buiten EU)', 'revenue', '0', 'rev_export'], ['8050', 'Omzet binnen EU', 'revenue', '0', 'rev_eu'],
      ['8100', 'Omzet arbeid', 'revenue', '21', null]
    ];
    const ins = db.prepare('INSERT INTO gl_accounts (code,name,type,vat_code,role,sort) VALUES (?,?,?,?,?,?)');
    seed.forEach((r, i) => ins.run(r[0], r[1], r[2], r[3], r[4], i));
  } else {
    // backfill roles on an existing chart (by the standard code) so renumbering flows everywhere, and add the
    // few accounts that older installs miss — never touching numbers the bookkeeper may already have changed
    const roleByCode = { '1300': 'debtors', '1500': 'creditors', '1520': 'vat_out_high', '1530': 'vat_out_low', '1540': 'vat_in', '1550': 'vat_suspense', '8000': 'rev_high', '8010': 'rev_low', '8020': 'rev_zero' };
    for (const [code, role] of Object.entries(roleByCode)) run('UPDATE gl_accounts SET role=? WHERE code=? AND (role IS NULL OR role="")', role, code);
    const extra = [['1535', 'Af te dragen btw overig', 'vat', 'vat_out_other'], ['1536', 'Btw verlegd', 'vat', 'vat_reverse'], ['8030', 'Omzet btw verlegd', 'revenue', 'rev_reverse'], ['8040', 'Omzet uitvoer (buiten EU)', 'revenue', 'rev_export'], ['8050', 'Omzet binnen EU', 'revenue', 'rev_eu']];
    const insX = db.prepare('INSERT OR IGNORE INTO gl_accounts (code,name,type,role,sort) VALUES (?,?,?,?,99)');
    for (const [code, name, type, role] of extra) if (!get('SELECT 1 FROM gl_accounts WHERE role=?', role)) insX.run(code, name, type, role);
  }
  // Official Dutch BTW codes mapped to their aangifte rubric. Upserted so every install has the full set.
  {
    const seed = [
      ['H', 'Hoog tarief 21%', 21, 'both', '1a'], ['L', 'Laag tarief 9%', 9, 'both', '1b'],
      ['OV', 'Overig tarief', 0, 'both', '1c'], ['PRIV', 'Privégebruik', 21, 'sale', '1d'],
      ['0', 'Nul tarief (binnenland)', 0, 'sale', '1e'], ['VRIJ', 'Vrijgesteld van btw', 0, 'both', null],
      ['VERL', 'Btw verlegd naar afnemer', 0, 'sale', '1e'], ['VERL_IN', 'Btw naar u verlegd', 21, 'purchase', '2a'],
      ['UITV', 'Uitvoer buiten de EU', 0, 'sale', '3a'], ['ICL', 'Intracommunautaire levering (EU)', 0, 'sale', '3b'],
      ['AFST', 'Afstandsverkopen/installatie binnen EU', 0, 'sale', '3c'],
      ['INV', 'Invoer van buiten de EU', 21, 'purchase', '4a'], ['ICV', 'Intracommunautaire verwerving (EU)', 21, 'purchase', '4b'],
      ['V', 'Voorbelasting (inkoop binnenland)', 21, 'purchase', '5b'], ['V9', 'Voorbelasting laag (9%)', 9, 'purchase', '5b'],
      ['GEEN', 'Geen btw / buiten de btw', 0, 'both', null]
    ];
    // add any missing official code; never overwrite a code the bookkeeper already has
    const insOnly = db.prepare('INSERT OR IGNORE INTO vat_codes (code,name,rate,kind,rubriek) VALUES (?,?,?,?,?)');
    seed.forEach((r) => insOnly.run(...r));
  }

  // ================= GL accounts =================
  app.get('/api/gl-accounts', may, (req, res) => res.json(all('SELECT * FROM gl_accounts WHERE ?=1 OR active=1 ORDER BY sort, code', req.query.all === '1' ? 1 : 0)));
  app.post('/api/gl-accounts', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'type', 'vat_code', 'role', 'sort']);
    if (!d.code) throw new FieldError('code', 'Enter an account number');
    if (get('SELECT 1 FROM gl_accounts WHERE code=?', String(d.code).trim())) throw new FieldError('code', 'This account number already exists');
    d.code = String(d.code).trim();
    res.json({ id: insert('gl_accounts', d) });
  }));
  // Renumbering is ALWAYS allowed — the bookkeeper can set any free number on any account (even the VAT/debtor/
  // revenue accounts), because the system follows each account by its role, not its number. The only thing
  // refused is giving two accounts the exact same number.
  app.put('/api/gl-accounts/:id', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'type', 'vat_code', 'role', 'sort']);
    if (d.code !== undefined) {
      d.code = String(d.code).trim();
      if (!d.code) throw new FieldError('code', 'Enter an account number');
      const clash = get('SELECT id FROM gl_accounts WHERE code=? AND id!=?', d.code, req.params.id);
      if (clash) throw new FieldError('code', 'Another account already uses this number — pick a free number');
    }
    if (req.body.active !== undefined) d.active = req.body.active ? 1 : 0;
    update('gl_accounts', req.params.id, d); res.json({ ok: true });
  }));
  app.delete('/api/gl-accounts/:id', may, wrap((req, res) => { run('UPDATE gl_accounts SET active=0 WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // ================= VAT codes =================
  app.get('/api/vat-codes', may, (req, res) => res.json(all('SELECT * FROM vat_codes WHERE active=1 ORDER BY rate DESC, code')));
  app.post('/api/vat-codes', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'rate', 'kind', 'rubriek']);
    if (!d.code) throw new FieldError('code', 'Enter a code');
    d.rate = num(d.rate);
    if (get('SELECT 1 FROM vat_codes WHERE code=?', d.code)) throw new FieldError('code', 'This code already exists');
    res.json({ id: insert('vat_codes', d) });
  }));
  app.put('/api/vat-codes/:id', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'rate', 'kind', 'rubriek']);
    if (d.rate !== undefined) d.rate = num(d.rate);
    if (req.body.active !== undefined) d.active = req.body.active ? 1 : 0;
    update('vat_codes', req.params.id, d); res.json({ ok: true });
  }));

  // period helpers: accept ?from=YYYY-MM-DD&to=... or ?year=YYYY or ?year=YYYY&quarter=1..4 or ?year&month=1..12
  function period(q) {
    if (q.from || q.to) return { from: q.from || '0000-01-01', to: q.to || '9999-12-31', label: `${q.from || ''} – ${q.to || ''}` };
    const y = Number(q.year) || new Date().getFullYear();
    if (q.quarter) { const qq = Math.min(4, Math.max(1, Number(q.quarter))); const m0 = (qq - 1) * 3 + 1; return { from: `${y}-${String(m0).padStart(2, '0')}-01`, to: `${y}-${String(m0 + 2).padStart(2, '0')}-31`, label: `Q${qq} ${y}` }; }
    if (q.month) { const m = Math.min(12, Math.max(1, Number(q.month))); const mm = String(m).padStart(2, '0'); return { from: `${y}-${mm}-01`, to: `${y}-${mm}-31`, label: `${y}-${mm}` }; }
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
  }
  const coScope = (req, alias) => (c.companyScope ? c.companyScope(req, alias) : '');

  // sales invoice net/vat per vat_rate for a period (exclude drafts & cancelled)
  function salesByRate(req, p) {
    return all(`SELECT l.vat_rate,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) net,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*l.vat_rate/100.0),0),2) vat
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice'
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=? ${coScope(req, 'd')}
      GROUP BY l.vat_rate ORDER BY l.vat_rate DESC`, p.from, p.to);
  }

  // ================= revenue per month / year =================
  app.get('/api/bookkeeping/revenue', may, (req, res) => {
    const grp = req.query.group === 'year' ? '%Y' : '%Y-%m';
    const rows = all(`SELECT strftime('${grp}', d.invoice_date) period,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) net,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*l.vat_rate/100.0),0),2) vat
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice'
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date IS NOT NULL ${coScope(req, 'd')}
      GROUP BY period ORDER BY period`);
    rows.forEach((r) => r.gross = r2(r.net + r.vat));
    const firstInv = get(`SELECT MIN(d.invoice_date) f FROM invoices d WHERE d.status NOT IN ('draft','cancelled') ${coScope(req, 'd')}`);
    res.json({ group: req.query.group === 'year' ? 'year' : 'month', rows, earliest: firstInv?.f || null, total_net: r2(rows.reduce((a, r) => a + r.net, 0)), total_gross: r2(rows.reduce((a, r) => a + r.gross, 0)) });
  });

  // annual overview: revenue + costs (purchase invoices) + gross margin per year
  app.get('/api/bookkeeping/annual', may, (req, res) => {
    const rev = all(`SELECT strftime('%Y', d.invoice_date) y, ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) net
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice'
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date IS NOT NULL ${coScope(req, 'd')} GROUP BY y`);
    const cost = all(`SELECT strftime('%Y', invoice_date) y, ROUND(COALESCE(SUM(net_amount),0),2) net FROM supplier_invoices si WHERE invoice_date IS NOT NULL ${coScope(req, 'si')} GROUP BY y`);
    const years = {};
    rev.forEach((r) => { (years[r.y] = years[r.y] || { year: r.y, revenue: 0, cost: 0 }).revenue = r.net; });
    cost.forEach((r) => { (years[r.y] = years[r.y] || { year: r.y, revenue: 0, cost: 0 }).cost = r.net; });
    const rows = Object.values(years).sort((a, b) => a.year.localeCompare(b.year)).map((y) => ({ ...y, margin: r2(y.revenue - y.cost) }));
    res.json({ rows });
  });

  // ================= VAT return (btw-aangifte) — full Dutch rubrics, whole euros =================
  // the company's tax identity, used on the return / filing / auditfile
  function vatIdentity(req) { const s = companySettings(req); return { name: s.company_name || '', vat: s.company_vat || '', rsin: s.company_rsin || '', kvk: s.company_coc || '' }; }
  // compute every rubric from sales (by VAT scenario) and purchases (by VAT code) for a period
  function computeReturn(req, p) {
    const rateMap = Object.fromEntries(all('SELECT code,rate FROM vat_codes').map((r) => [r.code, Number(r.rate) || 0]));
    const a = { high: { net: 0, vat: 0 }, low: { net: 0, vat: 0 }, other: { net: 0, vat: 0 }, zero: { net: 0 }, export: { net: 0 }, euGoods: { net: 0 }, euInstall: { net: 0 }, privateUse: { net: 0, vat: 0 }, reverseToYou: { net: 0, vat: 0 }, importOutsideEu: { net: 0, vat: 0 }, importInsideEu: { net: 0, vat: 0 } };
    for (const r of all(`SELECT COALESCE(d.vat_scenario,'domestic') scen, l.vat_rate,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) net,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*l.vat_rate/100.0),0),2) vat
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice'
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=? ${coScope(req, 'd')}
      GROUP BY scen, l.vat_rate`, p.from, p.to)) {
      const rate = Number(r.vat_rate) || 0, net = r.net || 0, vat = r.vat || 0, scen = r.scen;
      if (scen === 'exempt') continue;
      else if (scen === 'export') a.export.net += net;
      else if (scen === 'eu_goods' || scen === 'eu_services') a.euGoods.net += net;
      else if (scen === 'eu_install') a.euInstall.net += net;
      else if (scen === 'reverse_charge') a.zero.net += net; // btw verlegd naar afnemer → rubriek 1e
      else if (rate >= 20) { a.high.net += net; a.high.vat += vat; }
      else if (rate > 0) { a.low.net += net; a.low.vat += vat; }
      else a.zero.net += net;
    }
    let inputVat = 0;
    for (const r of all(`SELECT COALESCE(vat_code,'') code, ROUND(COALESCE(SUM(net_amount),0),2) net, ROUND(COALESCE(SUM(vat_amount),0),2) vat FROM supplier_invoices si WHERE invoice_date>=? AND invoice_date<=? ${coScope(req, 'si')} GROUP BY code`, p.from, p.to)) {
      const code = r.code, net = r.net || 0; let vat = r.vat || 0;
      if (!vat && rateMap[code]) vat = r2(net * rateMap[code] / 100);
      if (code === 'VERL_IN') { a.reverseToYou.net += net; a.reverseToYou.vat += vat; inputVat += vat; }
      else if (code === 'INV') { a.importOutsideEu.net += net; a.importOutsideEu.vat += vat; inputVat += vat; }
      else if (code === 'ICV') { a.importInsideEu.net += net; a.importInsideEu.vat += vat; inputVat += vat; }
      else if (code === 'VRIJ' || code === 'GEEN') { /* no deductible VAT */ }
      else inputVat += (r.vat || 0);
    }
    const src = { ...a, inputVat: r2(inputVat) };
    return { rubrieken: taxnl.computeRubrieken(src), raw: src };
  }
  app.get('/api/bookkeeping/vat-return', may, (req, res) => {
    const p = period(req.query);
    const { rubrieken } = computeReturn(req, p);
    const ident = vatIdentity(req);
    const missing = []; if (!ident.vat) missing.push('company_vat'); if (!ident.name) missing.push('company_name');
    res.json({ period: p, rubrieken, identity: ident, missing_fields: missing, to_pay: rubrieken['5c'].vat,
      note: 'Figures are in whole euros, generated from the invoices in FieldPlan. Check against your bookkeeping before filing.' });
  });

  // intra-community (EU) supplies per customer VAT number, for the Opgaaf ICP
  function icpLines(req, p) {
    return all(`SELECT cu.country, cu.vat_number,
        ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) amount,
        CASE WHEN COALESCE(d.vat_scenario,'')='eu_services' THEN 'D' ELSE 'L' END kind
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice' JOIN customers cu ON cu.id=d.customer_id
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=?
        AND COALESCE(d.vat_scenario,'') IN ('eu_goods','eu_services','eu_install') ${coScope(req, 'd')}
      GROUP BY cu.country, cu.vat_number, kind HAVING amount>0 ORDER BY cu.vat_number`, p.from, p.to);
  }
  app.get('/api/bookkeeping/icp', may, (req, res) => { const p = period(req.query); res.json({ period: p, lines: icpLines(req, p) }); });

  // ================= posting journal (Poster Journaal) =================
  // which ledger NUMBER to use for a role right now (follows renumbering by the bookkeeper)
  function entryAcc(type, rate) {
    if (type === 'AR') return accByRole('debtors');
    if (type === 'AP') return accByRole('creditors');
    if (type === 'VAT_OUT') return Number(rate) >= 20 ? accByRole('vat_out_high') : accByRole('vat_out_low');
    if (type === 'VAT_IN') return accByRole('vat_in');
    if (type === 'REV') return Number(rate) >= 20 ? accByRole('rev_high') : (Number(rate) > 0 ? accByRole('rev_low') : accByRole('rev_zero'));
    return accByRole('cost');
  }
  function journalEntries(req, p) {
    const entries = [];
    for (const d of all(`SELECT d.id, d.number, d.invoice_date, d.customer_id, cu.name customer_name FROM invoices d LEFT JOIN customers cu ON cu.id=d.customer_id WHERE d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=? ${coScope(req, 'd')} ORDER BY d.invoice_date, d.id`, p.from, p.to)) {
      const byRate = all(`SELECT l.vat_rate, ROUND(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),2) net, ROUND(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*l.vat_rate/100.0),2) vat FROM doc_lines l WHERE l.doc_type='invoice' AND l.doc_id=? AND l.line_type!='text' GROUP BY l.vat_rate`, d.id);
      const gross = r2(byRate.reduce((acc, r) => acc + r.net + r.vat, 0));
      const lines = [{ account: entryAcc('AR'), name: 'Debiteuren', debit: gross, credit: 0 }];
      for (const r of byRate) { lines.push({ account: entryAcc('REV', r.vat_rate), name: 'Omzet', debit: 0, credit: r2(r.net) }); if (r.vat) lines.push({ account: entryAcc('VAT_OUT', r.vat_rate), name: 'Af te dragen btw', debit: 0, credit: r2(r.vat) }); }
      entries.push({ kind: 'sale', date: d.invoice_date, doc: d.number, relation: d.customer_name, lines });
    }
    for (const si of all(`SELECT * FROM supplier_invoices si WHERE invoice_date>=? AND invoice_date<=? ${coScope(req, 'si')} ORDER BY invoice_date, id`, p.from, p.to)) {
      const lines = [{ account: si.gl_account || entryAcc('COST'), name: 'Kosten/inkoop', debit: r2(si.net_amount), credit: 0 }];
      if (si.vat_amount) lines.push({ account: entryAcc('VAT_IN'), name: 'Te vorderen voorbelasting', debit: r2(si.vat_amount), credit: 0 });
      lines.push({ account: entryAcc('AP'), name: 'Crediteuren', debit: 0, credit: r2(si.gross_amount) });
      entries.push({ kind: 'purchase', date: si.invoice_date, doc: si.invoice_number || ('#' + si.id), relation: si.supplier, lines });
    }
    entries.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return entries;
  }
  app.get('/api/bookkeeping/journal', may, (req, res) => {
    const p = period(req.query);
    const entries = journalEntries(req, p);
    const totDebit = r2(entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.debit, 0), 0));
    const totCredit = r2(entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.credit, 0), 0));
    res.json({ period: p, entries, total_debit: totDebit, total_credit: totCredit });
  });

  // ================= tax exports + filing (XBRL / aangifte XML / XAF auditfile / Digipoort) =================
  const sendFile = (res, name, type, body) => { res.setHeader('Content-Type', type); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.end(body); };
  // BTW-aangifte as a clean XML (for the accountant / archive)
  app.get('/api/bookkeeping/vat-return.xml', may, (req, res) => { const p = period(req.query); const { rubrieken } = computeReturn(req, p); sendFile(res, `btw-aangifte-${p.label.replace(/\s+/g, '')}.xml`, 'application/xml', taxnl.buildAangifteXml(vatIdentity(req), p, rubrieken)); });
  // BTW-aangifte as an SBR/XBRL instance (the source document for Digipoort filing)
  app.get('/api/bookkeeping/vat-return.xbrl', may, (req, res) => { const p = period(req.query); const { rubrieken } = computeReturn(req, p); sendFile(res, `btw-aangifte-${p.label.replace(/\s+/g, '')}.xbrl`, 'application/xml', taxnl.buildVatXbrl(vatIdentity(req), p, rubrieken)); });
  // Opgaaf ICP as XML
  app.get('/api/bookkeeping/icp.xml', may, (req, res) => { const p = period(req.query); sendFile(res, `icp-${p.label.replace(/\s+/g, '')}.xml`, 'application/xml', taxnl.buildIcpXml(vatIdentity(req), p, icpLines(req, p))); });
  // XML Auditfile Financieel (XAF 3.2) — the standard file accountants / the tax office can read
  app.get('/api/bookkeeping/auditfile.xaf', may, (req, res) => {
    const p = period(req.query);
    const entries = journalEntries(req, p);
    const periodNo = (date) => Number(String(date).slice(5, 7)) || 1;
    const jmap = { sale: { id: 'VRK', desc: 'Verkoop', type: 'S', transactions: [] }, purchase: { id: 'INK', desc: 'Inkoop', type: 'P', transactions: [] } };
    entries.forEach((e, i) => { jmap[e.kind].transactions.push({ nr: i + 1, desc: e.relation || e.doc, period: periodNo(e.date), date: e.date,
      lines: e.lines.map((l, j) => ({ nr: j + 1, account: l.account, docRef: e.doc, date: e.date, desc: l.name, amount: l.debit || l.credit, side: l.debit ? 'D' : 'C' })) }); });
    const ident = vatIdentity(req);
    const xaf = taxnl.buildXaf({ company: { name: ident.name, vat: ident.vat, kvk: ident.kvk }, fiscalYear: Number(String(p.from).slice(0, 4)), start: p.from, end: p.to, created: today(),
      software: 'FieldPlan', version: process.env.FIELDPLAN_VERSION || (c.runtime && c.runtime.version) || '',
      accounts: all('SELECT code,name,type FROM gl_accounts ORDER BY code'), journals: Object.values(jmap).filter((j) => j.transactions.length) });
    sendFile(res, `auditfile-${p.label.replace(/\s+/g, '')}.xaf`, 'application/xml', xaf);
  });
  // Digipoort / filing configuration (admin only)
  app.get('/api/tax/filing-config', role('admin'), (req, res) => {
    const s = getSettings();
    res.json({ enabled: s.tax_digipoort_enabled === '1', endpoint: s.tax_digipoort_endpoint || '', cert_set: !!s.tax_digipoort_cert, company_vat: s.company_vat || '', company_rsin: s.company_rsin || '', company_name: s.company_name || '', company_coc: s.company_coc || '' });
  });
  // File the VAT return. When the company has configured its own Digipoort certificate + endpoint we transmit;
  // otherwise we prepare the complete return + file for Mijn Belastingdienst Zakelijk / the accountant, and log it.
  app.post('/api/bookkeeping/vat-return/file', role('admin'), wrap(async (req, res) => {
    const p = period(req.query.year || req.query.quarter || req.query.month ? req.query : req.body || {});
    const ident = vatIdentity(req);
    if (!ident.vat) throw new FieldError(null, 'Enter your VAT number (Settings → Company) before filing.');
    const { rubrieken } = computeReturn(req, p);
    const xbrl = taxnl.buildVatXbrl(ident, p, rubrieken);
    const s = getSettings();
    const toPay = rubrieken['5c'].vat;
    const companyId = c.activeCompanyId ? c.activeCompanyId(req) : null;
    const logFiling = (status, method, reference, message) => insert('vat_filings', { company_id: companyId, period_from: p.from, period_to: p.to, period_label: p.label, type: taxnl.tijdvakType(p), to_pay: toPay, status, method, reference: reference || null, message: message || null, payload: xbrl, filed_by: req.user?.id || null });
    if (s.tax_digipoort_enabled === '1' && s.tax_digipoort_endpoint && s.tax_digipoort_cert) {
      // real transmission is attempted only when the company configured its own PKIoverheid certificate + endpoint
      try {
        const out = c.taxSubmit ? await c.taxSubmit({ endpoint: s.tax_digipoort_endpoint, cert: s.tax_digipoort_cert, xbrl, ident, period: p }) : null;
        if (!out || !out.ok) throw new Error(out && out.error ? out.error : 'Digipoort transmission is not available in this build.');
        const id = logFiling('submitted', 'digipoort', out.reference, 'Submitted to Digipoort');
        return res.json({ ok: true, submitted: true, filing_id: id, reference: out.reference, to_pay: toPay });
      } catch (e) {
        logFiling('error', 'digipoort', null, String(e.message || e));
        return res.json({ ok: false, submitted: false, error: String(e.message || e), to_pay: toPay, xbrl, filename: `btw-aangifte-${p.label.replace(/\s+/g, '')}.xbrl` });
      }
    }
    const id = logFiling('prepared', 'manual', null, 'Prepared for manual filing (Digipoort certificate not configured)');
    res.json({ ok: true, submitted: false, prepared: true, filing_id: id, to_pay: toPay, xbrl, filename: `btw-aangifte-${p.label.replace(/\s+/g, '')}.xbrl`,
      instructions: 'Automatic transmission to the Belastingdienst needs your own PKIoverheid services certificate and Digipoort activation (Settings → Tax filing). Until then, file this return via Mijn Belastingdienst Zakelijk or hand the downloaded file to your accountant — the figures are complete and in whole euros.' });
  }));
  app.get('/api/bookkeeping/filings', may, (req, res) => res.json(all('SELECT id, period_label, type, to_pay, status, method, reference, message, created_at FROM vat_filings ORDER BY id DESC LIMIT 100')));

  // ================= Vennootschapsbelasting (VPB — corporate income tax) =================
  // the commercial result (profit before tax) for a year, from the invoices/costs in FieldPlan
  function commercialResult(req, year) {
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const rev = get(`SELECT ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),0),2) net
      FROM doc_lines l JOIN invoices d ON d.id=l.doc_id AND l.doc_type='invoice'
      WHERE l.line_type!='text' AND d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=? ${coScope(req, 'd')}`, from, to)?.net || 0;
    const cost = get(`SELECT ROUND(COALESCE(SUM(net_amount),0),2) net FROM supplier_invoices si WHERE invoice_date>=? AND invoice_date<=? ${coScope(req, 'si')}`, from, to)?.net || 0;
    return { revenue: r2(rev), cost: r2(cost), result: r2(rev - cost) };
  }
  // stored manual inputs (opening loss, fiscal corrections, optional result override, notes) per company+year
  function vpbRow(req, year) {
    const cid = c.activeCompanyId ? c.activeCompanyId(req) : null;
    const row = cid == null
      ? get('SELECT * FROM vpb_years WHERE year=? AND company_id IS NULL', year)
      : get('SELECT * FROM vpb_years WHERE year=? AND company_id=?', year, cid);
    return row || null;
  }
  function parseAdjustments(json) { try { const a = JSON.parse(json || '[]'); return Array.isArray(a) ? a.filter((x) => x && x.label != null).map((x) => ({ label: String(x.label), amount: num(x.amount) })) : []; } catch { return []; } }
  function computeVpbFor(req, year) {
    const row = vpbRow(req, year);
    const cr = commercialResult(req, year);
    const override = row && row.result_override != null && row.result_override !== '' ? num(row.result_override) : null;
    const vpb = taxnl.computeVpb({ year, commercialResult: override != null ? override : cr.result, adjustments: parseAdjustments(row && row.adjustments), openingLoss: row ? num(row.opening_loss) : 0 });
    return { vpb, breakdown: cr, override, notes: (row && row.notes) || '' };
  }
  function vpbIdentity(req) { return vatIdentity(req); }

  app.get('/api/bookkeeping/vpb-return', may, (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const s = companySettings(req);
    const { vpb, breakdown, override, notes } = computeVpbFor(req, year);
    const ident = vpbIdentity(req);
    const missing = []; if (!ident.rsin) missing.push('company_rsin'); if (!ident.name) missing.push('company_name');
    res.json({ year, vpb, breakdown, result_override: override, notes,
      liable: s.company_vpb_liable !== '0', identity: ident, missing_fields: missing, to_pay: vpb.taxDue,
      note: 'The result is taken from the invoices and cost invoices in FieldPlan (revenue − costs). Add your fiscal corrections and any losses to carry forward, and check the figures with your accountant before filing — wages, depreciation and provisions are only included if they are booked as cost invoices in FieldPlan.' });
  });
  app.put('/api/bookkeeping/vpb-return', may, wrap((req, res) => {
    const year = Number(req.query.year || req.body.year) || new Date().getFullYear();
    const cid = c.activeCompanyId ? c.activeCompanyId(req) : null;
    const adj = Array.isArray(req.body.adjustments) ? req.body.adjustments.filter((x) => x && (x.label || x.amount)).map((x) => ({ label: String(x.label || '').slice(0, 120), amount: num(x.amount) })) : [];
    const fields = { opening_loss: num(req.body.opening_loss), result_override: (req.body.result_override === '' || req.body.result_override == null) ? null : num(req.body.result_override), adjustments: JSON.stringify(adj), notes: String(req.body.notes || '').slice(0, 2000), updated_at: c.nowStr ? c.nowStr() : new Date().toISOString() };
    const existing = vpbRow(req, year);
    if (existing) update('vpb_years', existing.id, fields);
    else insert('vpb_years', { company_id: cid, year, ...fields });
    res.json({ ok: true });
  }));
  app.get('/api/bookkeeping/vpb-return.xml', may, (req, res) => { const year = Number(req.query.year) || new Date().getFullYear(); const { vpb } = computeVpbFor(req, year); sendFile(res, `vpb-aangifte-${year}.xml`, 'application/xml', taxnl.buildVpbXml(vpbIdentity(req), vpb)); });
  app.get('/api/bookkeeping/vpb-return.xbrl', may, (req, res) => { const year = Number(req.query.year) || new Date().getFullYear(); const { vpb } = computeVpbFor(req, year); sendFile(res, `vpb-aangifte-${year}.xbrl`, 'application/xml', taxnl.buildVpbXbrl(vpbIdentity(req), vpb)); });
  // File the VPB return — same honest transmission model as the VAT return (Digipoort only with the company's own certificate).
  app.post('/api/bookkeeping/vpb-return/file', role('admin'), wrap(async (req, res) => {
    const year = Number(req.query.year || req.body.year) || new Date().getFullYear();
    const ident = vpbIdentity(req);
    if (!ident.rsin && !ident.vat) throw new FieldError(null, 'Enter your RSIN (Settings → Company) before filing the corporation tax return.');
    const { vpb } = computeVpbFor(req, year);
    const xbrl = taxnl.buildVpbXbrl(ident, vpb);
    const s = getSettings();
    const toPay = vpb.taxDue;
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const companyId = c.activeCompanyId ? c.activeCompanyId(req) : null;
    const logFiling = (status, method, reference, message) => insert('vat_filings', { company_id: companyId, period_from: from, period_to: to, period_label: `VPB ${year}`, type: 'vpb', to_pay: toPay, status, method, reference: reference || null, message: message || null, payload: xbrl, filed_by: req.user?.id || null });
    if (s.tax_digipoort_enabled === '1' && s.tax_digipoort_endpoint && s.tax_digipoort_cert) {
      try {
        const out = c.taxSubmit ? await c.taxSubmit({ endpoint: s.tax_digipoort_endpoint, cert: s.tax_digipoort_cert, xbrl, ident, period: { from, to, label: `VPB ${year}` }, kind: 'vpb' }) : null;
        if (!out || !out.ok) throw new Error(out && out.error ? out.error : 'Digipoort transmission is not available in this build.');
        const id = logFiling('submitted', 'digipoort', out.reference, 'Submitted to Digipoort');
        return res.json({ ok: true, submitted: true, filing_id: id, reference: out.reference, to_pay: toPay });
      } catch (e) {
        logFiling('error', 'digipoort', null, String(e.message || e));
        return res.json({ ok: false, submitted: false, error: String(e.message || e), to_pay: toPay, xbrl, filename: `vpb-aangifte-${year}.xbrl` });
      }
    }
    const id = logFiling('prepared', 'manual', null, 'Prepared for manual filing (Digipoort certificate not configured)');
    res.json({ ok: true, submitted: false, prepared: true, filing_id: id, to_pay: toPay, xbrl, filename: `vpb-aangifte-${year}.xbrl`,
      instructions: 'Automatic transmission to the Belastingdienst needs your own PKIoverheid services certificate and Digipoort activation (Settings → Tax filing). Until then, file this corporation tax return via Mijn Belastingdienst Zakelijk or hand the downloaded file to your accountant — the figures are in whole euros.' });
  }));

  // ================= AR (debiteuren) and AP (crediteuren) ledgers =================
  app.get('/api/bookkeeping/receivables', may, (req, res) => {
    const rows = all(`SELECT * FROM (SELECT d.id, d.number, d.invoice_date, d.due_date, d.status, cu.name customer_name,
        ${c.TOTAL_SQL('invoice', 'd')} total, d.paid_amount,
        ROUND(${c.TOTAL_SQL('invoice', 'd')}-COALESCE(d.paid_amount,0),2) outstanding
      FROM invoices d LEFT JOIN customers cu ON cu.id=d.customer_id
      WHERE d.status NOT IN ('draft','cancelled','paid') ${coScope(req, 'd')}) WHERE outstanding > 0.01 ORDER BY due_date, id`);
    res.json({ rows, total: r2(rows.reduce((a, r) => a + r.outstanding, 0)) });
  });
  app.get('/api/bookkeeping/payables', may, (req, res) => {
    const rows = all(`SELECT si.*, po.number po_number FROM supplier_invoices si LEFT JOIN purchase_orders po ON po.id=si.po_id
      WHERE si.status IN ('open','in_payment') ${coScope(req, 'si')} ORDER BY si.due_date, si.id`);
    res.json({ rows, total: r2(rows.reduce((a, r) => a + (r.gross_amount || 0), 0)) });
  });

  // ================= reconciliation (difference AR vs AP) =================
  app.get('/api/bookkeeping/reconciliation', may, (req, res) => {
    const ar = get(`SELECT ROUND(COALESCE(SUM(${c.TOTAL_SQL('invoice', 'd')}-COALESCE(d.paid_amount,0)),0),2) t FROM invoices d WHERE d.status NOT IN ('draft','cancelled','paid') ${coScope(req, 'd')}`)?.t || 0;
    const ap = get(`SELECT ROUND(COALESCE(SUM(gross_amount),0),2) t FROM supplier_invoices si WHERE si.status IN ('open','in_payment') ${coScope(req, 'si')}`)?.t || 0;
    const inPayment = get(`SELECT ROUND(COALESCE(SUM(gross_amount),0),2) t, COUNT(*) n FROM supplier_invoices si WHERE si.status='in_payment' ${coScope(req, 'si')}`);
    const overdueAr = get(`SELECT COUNT(*) n FROM invoices d WHERE d.status NOT IN ('draft','cancelled','paid') AND d.due_date < ? ${coScope(req, 'd')}`, today())?.n || 0;
    const overdueAp = get(`SELECT COUNT(*) n FROM supplier_invoices si WHERE si.status IN ('open','in_payment') AND si.due_date < ? ${coScope(req, 'si')}`, today())?.n || 0;
    res.json({ receivable: r2(ar), payable: r2(ap), net_position: r2(ar - ap), in_payment: r2(inPayment?.t || 0), in_payment_count: inPayment?.n || 0, overdue_receivable: overdueAr, overdue_payable: overdueAp });
  });

  // ================= payment batches (SEPA credit transfer, incl. DE/PL) =================
  function companySettings(req) { const id = c.activeCompanyId ? c.activeCompanyId(req) : null; return { ...getSettings(), ...(c.companyOverlay ? c.companyOverlay(id) : {}) }; }
  app.post('/api/bookkeeping/payment-batch', need('bookkeeping', 'bank'), wrap((req, res) => {
    const ids = (req.body.invoice_ids || []).map(Number).filter(Boolean);
    if (!ids.length) throw new FieldError('invoice_ids', 'Select at least one purchase invoice to pay');
    const execDate = req.body.execution_date || today();
    const rows = ids.map((id) => get('SELECT * FROM supplier_invoices WHERE id=?', id)).filter(Boolean);
    const missing = rows.filter((r) => !r.supplier_iban);
    if (missing.length) throw new FieldError('invoice_ids', `Missing IBAN for: ${missing.map((m) => m.supplier).join(', ')}`);
    const batchRef = 'BATCH-' + Date.now();
    const payments = rows.map((r) => ({ number: r.invoice_number, name: r.supplier, iban: r.supplier_iban, bic: r.supplier_bic, amount: r.gross_amount, reference: r.invoice_number || batchRef, country: r.supplier_country }));
    const xml = bank.buildPain001(companySettings(req), payments, execDate);
    if (req.body.confirm) c.tx(() => { for (const r of rows) run("UPDATE supplier_invoices SET status='in_payment', batch_ref=? WHERE id=?", batchRef, r.id); });
    res.json({ batch_ref: batchRef, count: payments.length, total: r2(payments.reduce((a, p) => a + Number(p.amount || 0), 0)), execution_date: execDate, pain001: xml, confirmed: !!req.body.confirm });
  }));
  app.post('/api/bookkeeping/payment-batch/:ref/complete', need('bookkeeping', 'bank'), wrap((req, res) => {
    run("UPDATE supplier_invoices SET status='paid', paid_date=? WHERE batch_ref=? AND status='in_payment'", req.body.date || today(), req.params.ref);
    res.json({ ok: true });
  }));
}
module.exports = { register };
