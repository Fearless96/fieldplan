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

function register(app, c) {
  const { db, all, get, run, insert, update, pick, wrap, need, getSettings, today, num, FieldError } = c;
  const may = need('bookkeeping');
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  db.exec(`CREATE TABLE IF NOT EXISTS gl_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name TEXT, type TEXT DEFAULT 'other', vat_code TEXT, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS vat_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name TEXT, rate REAL DEFAULT 0, kind TEXT DEFAULT 'both', rubriek TEXT, active INTEGER DEFAULT 1
  );`);

  // ---- seed a compact Dutch SME chart of accounts + VAT codes (only when empty) ----
  if (!get('SELECT 1 FROM gl_accounts LIMIT 1')) {
    const seed = [
      ['1000', 'Kas', 'asset'], ['1100', 'Bank', 'asset'], ['1300', 'Debiteuren', 'asset'],
      ['1500', 'Crediteuren', 'liability'], ['1520', 'Af te dragen btw hoog', 'vat'], ['1530', 'Af te dragen btw laag', 'vat'],
      ['1540', 'Te vorderen voorbelasting', 'vat'], ['1550', 'Af te dragen btw (saldo)', 'vat'],
      ['4000', 'Inkoop materialen', 'cost'], ['4300', 'Autokosten', 'cost'], ['4400', 'Huisvestingskosten', 'cost'],
      ['4500', 'Loonkosten', 'cost'], ['4600', 'Algemene kosten', 'cost'],
      ['8000', 'Omzet hoog (21%)', 'revenue', '21'], ['8010', 'Omzet laag (9%)', 'revenue', '9'],
      ['8020', 'Omzet 0% / verlegd', 'revenue', '0'], ['8100', 'Omzet arbeid', 'revenue', '21']
    ];
    const ins = db.prepare('INSERT INTO gl_accounts (code,name,type,vat_code,sort) VALUES (?,?,?,?,?)');
    seed.forEach((r, i) => ins.run(r[0], r[1], r[2], r[3] || null, i));
  }
  if (!get('SELECT 1 FROM vat_codes LIMIT 1')) {
    const seed = [
      ['H', 'Hoog tarief 21%', 21, 'both', '1a'], ['L', 'Laag tarief 9%', 9, 'both', '1b'],
      ['G', 'Overig verlaagd / overig', 0, 'both', '1c'], ['0', 'Nul tarief', 0, 'sale', '1e'],
      ['VL', 'Btw verlegd', 0, 'both', '2a'], ['EU', 'Levering/diensten binnen EU', 0, 'sale', '3b'],
      ['EX', 'Uitvoer buiten EU', 0, 'sale', '3a'], ['V', 'Voorbelasting', 21, 'purchase', '5b'], ['VRIJ', 'Vrijgesteld', 0, 'both', null]
    ];
    const ins = db.prepare('INSERT INTO vat_codes (code,name,rate,kind,rubriek) VALUES (?,?,?,?,?)');
    seed.forEach((r) => ins.run(...r));
  }

  // ================= GL accounts =================
  app.get('/api/gl-accounts', may, (req, res) => res.json(all('SELECT * FROM gl_accounts WHERE ?=1 OR active=1 ORDER BY sort, code', req.query.all === '1' ? 1 : 0)));
  app.post('/api/gl-accounts', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'type', 'vat_code', 'sort']);
    if (!d.code) throw new FieldError('code', 'Enter an account number');
    if (get('SELECT 1 FROM gl_accounts WHERE code=?', d.code)) throw new FieldError('code', 'This account number already exists');
    res.json({ id: insert('gl_accounts', d) });
  }));
  app.put('/api/gl-accounts/:id', may, wrap((req, res) => {
    const d = pick(req.body, ['code', 'name', 'type', 'vat_code', 'sort']);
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

  // ================= VAT return worksheet (NL rubrics) =================
  app.get('/api/bookkeeping/vat-return', may, (req, res) => {
    const p = period(req.query);
    const sales = salesByRate(req, p);
    const high = sales.filter((r) => Number(r.vat_rate) >= 20);
    const low = sales.filter((r) => Number(r.vat_rate) > 0 && Number(r.vat_rate) < 20);
    const zero = sales.filter((r) => Number(r.vat_rate) === 0);
    const sum = (arr, k) => r2(arr.reduce((a, r) => a + (r[k] || 0), 0));
    const inputVat = get(`SELECT ROUND(COALESCE(SUM(vat_amount),0),2) v, ROUND(COALESCE(SUM(net_amount),0),2) n FROM supplier_invoices si WHERE invoice_date>=? AND invoice_date<=? ${coScope(req, 'si')}`, p.from, p.to);
    const r1a = { net: sum(high, 'net'), vat: sum(high, 'vat') };
    const r1b = { net: sum(low, 'net'), vat: sum(low, 'vat') };
    const r1e = { net: sum(zero, 'net') };
    const outputVat = r2(r1a.vat + r1b.vat);
    const r5b = inputVat?.v || 0;
    res.json({
      period: p,
      rubrieken: {
        '1a': { label: 'Leveringen/diensten belast met hoog tarief', ...r1a },
        '1b': { label: 'Leveringen/diensten belast met laag tarief', ...r1b },
        '1e': { label: 'Leveringen/diensten belast met 0% of niet bij u belast', ...r1e },
        '5a': { label: 'Verschuldigde omzetbelasting (1a+1b)', vat: outputVat },
        '5b': { label: 'Voorbelasting', vat: r5b, net: inputVat?.n || 0 },
        '5c': { label: 'Te betalen / terug te vragen (5a−5b)', vat: r2(outputVat - r5b) }
      },
      note: 'Worksheet generated from the invoices in FieldPlan. Verify against the bookkeeping before filing.'
    });
  });

  // ================= posting journal (Poster Journaal) =================
  // Double-entry lines generated from sales invoices and purchase invoices in the period.
  app.get('/api/bookkeeping/journal', may, (req, res) => {
    const p = period(req.query);
    const entries = [];
    const acc = (type, rate) => {
      if (type === 'AR') return '1300'; if (type === 'AP') return '1500';
      if (type === 'VAT_OUT') return Number(rate) >= 20 ? '1520' : '1530';
      if (type === 'VAT_IN') return '1540';
      if (type === 'REV') return Number(rate) >= 20 ? '8000' : (Number(rate) > 0 ? '8010' : '8020');
      return '4000';
    };
    for (const d of all(`SELECT d.id, d.number, d.invoice_date, d.customer_id, cu.name customer_name FROM invoices d LEFT JOIN customers cu ON cu.id=d.customer_id WHERE d.status NOT IN ('draft','cancelled') AND d.invoice_date>=? AND d.invoice_date<=? ${coScope(req, 'd')} ORDER BY d.invoice_date, d.id`, p.from, p.to)) {
      const byRate = all(`SELECT l.vat_rate, ROUND(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)),2) net, ROUND(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*l.vat_rate/100.0),2) vat FROM doc_lines l WHERE l.doc_type='invoice' AND l.doc_id=? AND l.line_type!='text' GROUP BY l.vat_rate`, d.id);
      const gross = r2(byRate.reduce((a, r) => a + r.net + r.vat, 0));
      const lines = [{ account: acc('AR'), name: 'Debiteuren', debit: gross, credit: 0 }];
      for (const r of byRate) { lines.push({ account: acc('REV', r.vat_rate), name: 'Omzet', debit: 0, credit: r2(r.net) }); if (r.vat) lines.push({ account: acc('VAT_OUT', r.vat_rate), name: 'Af te dragen btw', debit: 0, credit: r2(r.vat) }); }
      entries.push({ kind: 'sale', date: d.invoice_date, doc: d.number, relation: d.customer_name, lines });
    }
    for (const si of all(`SELECT * FROM supplier_invoices si WHERE invoice_date>=? AND invoice_date<=? ${coScope(req, 'si')} ORDER BY invoice_date, id`, p.from, p.to)) {
      const lines = [{ account: si.gl_account || acc('COST'), name: 'Kosten/inkoop', debit: r2(si.net_amount), credit: 0 }];
      if (si.vat_amount) lines.push({ account: acc('VAT_IN'), name: 'Te vorderen voorbelasting', debit: r2(si.vat_amount), credit: 0 });
      lines.push({ account: acc('AP'), name: 'Crediteuren', debit: 0, credit: r2(si.gross_amount) });
      entries.push({ kind: 'purchase', date: si.invoice_date, doc: si.invoice_number || ('#' + si.id), relation: si.supplier, lines });
    }
    entries.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const totDebit = r2(entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.debit, 0), 0));
    const totCredit = r2(entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.credit, 0), 0));
    res.json({ period: p, entries, total_debit: totDebit, total_credit: totCredit });
  });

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
