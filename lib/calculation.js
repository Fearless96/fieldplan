// Calculation tab: estimate up front what a job will cost (labour + materials + other), see margin, optionally
// turn the estimate into a quotation, and — once the work is done — compare the estimate against the actual
// registered hours and materials to spot overruns (what went over budget). A calculation can be linked to a
// work order and marked fixed-price/contract so the overrun is measured against the agreed amount.

function register(app, c) {
  const { db, all, get, run, insert, update, pick, wrap, need, getSettings, today, num, FieldError } = c;
  const viewP = need('quotes.view', 'invoices.view');
  const editP = need('quotes.edit');
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  db.exec(`CREATE TABLE IF NOT EXISTS calculations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, number TEXT, title TEXT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    object_id INTEGER REFERENCES objects(id) ON DELETE SET NULL,
    workorder_id INTEGER REFERENCES workorders(id) ON DELETE SET NULL,
    quote_id INTEGER, status TEXT DEFAULT 'draft', fixed_price INTEGER DEFAULT 0,
    agreed_amount REAL, markup_pct REAL DEFAULT 0, notes TEXT,
    created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS calculation_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT, calc_id INTEGER NOT NULL REFERENCES calculations(id) ON DELETE CASCADE,
    kind TEXT DEFAULT 'material', item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
    description TEXT, qty REAL DEFAULT 1, unit TEXT, unit_cost REAL DEFAULT 0, unit_price REAL DEFAULT 0, vat_rate REAL DEFAULT 21, sort INTEGER DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_calcline ON calculation_lines(calc_id);`);
  // quick = a fast, non-binding estimate: no customer/location needed, the sell total is uplifted and rounded up.
  try { db.exec('ALTER TABLE calculations ADD COLUMN quick INTEGER DEFAULT 0'); } catch {}
  const QUICK_MARKUP = 10; // % added to a quick non-binding estimate

  function nextCalcNumber(req) {
    const year = new Date().getFullYear(), like = `CALC${year}-%`;
    let max = 0;
    for (const r of all('SELECT number FROM calculations WHERE number LIKE ?', like)) { const m = String(r.number).match(/-(\d+)$/); if (m) max = Math.max(max, Number(m[1])); }
    return `CALC${year}-${String(max + 1).padStart(4, '0')}`;
  }
  function totals(id) {
    const lines = all('SELECT * FROM calculation_lines WHERE calc_id=? ORDER BY sort, id', id);
    let cost = 0, sellRaw = 0, hours = 0;
    for (const l of lines) { const q = Number(l.qty) || 0; cost += q * (Number(l.unit_cost) || 0); sellRaw += q * (Number(l.unit_price) || 0); if (l.kind === 'labour') hours += q; }
    const calc = get('SELECT markup_pct, quick FROM calculations WHERE id=?', id) || {};
    const markup = Number(calc.markup_pct) || 0;
    let sell = sellRaw * (1 + markup / 100);
    if (calc.quick) sell = Math.ceil(sell); // non-binding estimate: always round the total up
    cost = r2(cost); sell = r2(sell); sellRaw = r2(sellRaw);
    return { lines, cost, sell, sell_raw: sellRaw, markup_pct: markup, quick: calc.quick ? 1 : 0, hours: r2(hours), margin: r2(sell - cost), margin_pct: sell ? r2((sell - cost) / sell * 100) : 0 };
  }

  // actual cost/hours booked on a work order, to compare against an estimate
  function actuals(woId) {
    const rate = num(getSettings().default_hourly_rate, 65), travelRate = num(getSettings().default_travel_rate, 45);
    let hours = 0, travel = 0, labourSell = 0;
    for (const e of all('SELECT e.hours, e.travel_hours, u.hourly_rate FROM wo_entries e LEFT JOIN users u ON u.id=e.user_id WHERE e.workorder_id=?', woId)) {
      const h = Number(e.hours) || 0, t = Number(e.travel_hours) || 0, r = num(e.hourly_rate, rate);
      hours += h; travel += t; labourSell += h * r + t * travelRate;
    }
    let matSell = 0, matCost = 0;
    for (const m of all('SELECT m.qty, m.unit_price, i.cost FROM wo_materials m LEFT JOIN items i ON i.id=m.item_id WHERE m.workorder_id=?', woId)) {
      const q = Number(m.qty) || 0; matSell += q * (Number(m.unit_price) || 0); matCost += q * (Number(m.cost) || 0);
    }
    // amount actually invoiced for this work order (if any)
    const inv = get(`SELECT COALESCE(SUM(${c.TOTAL_SQL('invoice', 'd')}),0) t FROM invoices d WHERE d.workorder_id=?`, woId);
    return { hours: r2(hours), travel_hours: r2(travel), labour_sell: r2(labourSell), material_sell: r2(matSell), material_cost: r2(matCost), sell: r2(labourSell + matSell), invoiced: r2(inv?.t || 0) };
  }
  function compare(calc) {
    if (!calc.workorder_id) return null;
    const est = totals(calc.id), act = actuals(calc.workorder_id);
    const budget = calc.fixed_price && calc.agreed_amount != null ? Number(calc.agreed_amount) : est.sell;
    return {
      budget: r2(budget), est_hours: est.hours, est_cost: est.cost, est_sell: est.sell,
      actual_hours: act.hours, actual_sell: act.sell, actual_cost: act.material_cost, invoiced: act.invoiced,
      hours_over: r2(act.hours - est.hours), sell_over: r2(act.sell - budget),
      over_pct: budget ? r2((act.sell - budget) / budget * 100) : 0,
      overrun: act.sell - budget > 0.01
    };
  }

  function loadCalc(id) {
    const calc = get('SELECT * FROM calculations WHERE id=?', id);
    if (!calc) return null;
    const t = totals(id);
    calc.lines = t.lines.map((l) => ({ ...l, item_code: l.item_id ? get('SELECT code FROM items WHERE id=?', l.item_id)?.code : null }));
    calc.totals = { cost: t.cost, sell: t.sell, sell_raw: t.sell_raw, markup_pct: t.markup_pct, quick: t.quick, hours: t.hours, margin: t.margin, margin_pct: t.margin_pct };
    calc.customer = calc.customer_id ? get('SELECT id,name FROM customers WHERE id=?', calc.customer_id) : null;
    calc.object = calc.object_id ? get('SELECT id,name,city FROM objects WHERE id=?', calc.object_id) : null;
    calc.workorder = calc.workorder_id ? get('SELECT id,number,title FROM workorders WHERE id=?', calc.workorder_id) : null;
    calc.compare = compare(calc);
    return calc;
  }

  app.get('/api/calculations', viewP, (req, res) => {
    const where = ['1=1']; const p = [];
    if (req.query.q) { where.push('(cal.number LIKE ? OR cal.title LIKE ?)'); const q = `%${req.query.q}%`; p.push(q, q); }
    if (req.query.workorder_id) { where.push('cal.workorder_id=?'); p.push(Number(req.query.workorder_id)); }
    if (req.query.status) { where.push('cal.status=?'); p.push(req.query.status); }
    const scope = c.companyScope ? c.companyScope(req, 'cal') : '';
    res.json(all(`SELECT cal.*, cu.name customer_name, w.number wo_number,
      (SELECT COALESCE(SUM(qty*unit_price),0) FROM calculation_lines l WHERE l.calc_id=cal.id) sell,
      (SELECT COALESCE(SUM(qty*unit_cost),0) FROM calculation_lines l WHERE l.calc_id=cal.id) cost
      FROM calculations cal LEFT JOIN customers cu ON cu.id=cal.customer_id LEFT JOIN workorders w ON w.id=cal.workorder_id
      WHERE ${where.join(' AND ')} ${scope} ORDER BY cal.id DESC LIMIT 500`, ...p));
  });
  app.get('/api/calculations/:id', viewP, (req, res) => { const cal = loadCalc(req.params.id); cal ? res.json(cal) : res.status(404).json({ error: 'Not found' }); });

  function saveLines(calcId, lines) {
    run('DELETE FROM calculation_lines WHERE calc_id=?', calcId);
    (lines || []).forEach((l, i) => {
      let { kind, item_id, description, qty, unit, unit_cost, unit_price, vat_rate } = l;
      if (item_id) { const it = get('SELECT * FROM items WHERE id=?', item_id); if (it) { description = description || it.name; unit = unit || it.unit; if (unit_cost == null || unit_cost === '') unit_cost = it.cost; if (unit_price == null || unit_price === '') unit_price = it.price; if (vat_rate == null || vat_rate === '') vat_rate = it.vat_rate; if (!kind) kind = it.is_labour ? 'labour' : 'material'; } }
      if (!description && !item_id) return;
      insert('calculation_lines', { calc_id: calcId, kind: kind || 'material', item_id: item_id || null, description: description || '', qty: num(qty, 1), unit: unit || '', unit_cost: num(unit_cost), unit_price: num(unit_price), vat_rate: num(vat_rate, 21), sort: i });
    });
  }
  const HEAD = ['title', 'customer_id', 'object_id', 'workorder_id', 'status', 'notes', 'markup_pct', 'agreed_amount', 'quick'];
  // empty links must become NULL, otherwise '' violates the foreign keys — a calculation can stand on its own
  const nullLinks = (d) => { for (const k of ['customer_id', 'object_id', 'workorder_id']) if (d[k] === '' || d[k] === undefined) d[k] = null; if (d.agreed_amount === '') d.agreed_amount = null; return d; };
  app.post('/api/calculations', editP, wrap((req, res) => {
    const d = nullLinks(pick(req.body, HEAD));
    d.quick = req.body.quick ? 1 : 0;
    if (!d.title) d.title = d.quick ? 'Quick estimate' : null;
    if (!d.title) throw new FieldError('title', 'Enter a title');
    d.fixed_price = req.body.fixed_price ? 1 : 0;
    if (d.quick && (d.markup_pct == null || d.markup_pct === '')) d.markup_pct = QUICK_MARKUP;
    d.number = nextCalcNumber(req); d.status = d.status || 'draft'; d.created_by = req.user.id; d.company_id = c.companyStamp ? c.companyStamp(req) : null;
    const id = c.tx(() => { const id = insert('calculations', d); saveLines(id, req.body.lines); return id; });
    res.json({ id, number: d.number });
  }));
  app.put('/api/calculations/:id', editP, wrap((req, res) => {
    const cal = get('SELECT * FROM calculations WHERE id=?', req.params.id);
    if (!cal) return res.status(404).json({ error: 'Not found' });
    const d = nullLinks(pick(req.body, HEAD));
    if (req.body.fixed_price !== undefined) d.fixed_price = req.body.fixed_price ? 1 : 0;
    if (req.body.quick !== undefined) d.quick = req.body.quick ? 1 : 0;
    c.tx(() => { update('calculations', cal.id, d); if (Array.isArray(req.body.lines)) saveLines(cal.id, req.body.lines); });
    res.json({ ok: true });
  }));
  app.delete('/api/calculations/:id', editP, wrap((req, res) => { run('DELETE FROM calculations WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // turn a calculation into a quotation (sell prices become the quote lines)
  app.post('/api/calculations/:id/to-quote', need('quotes.edit'), wrap((req, res) => {
    const cal = get('SELECT * FROM calculations WHERE id=?', req.params.id);
    if (!cal) return res.status(404).json({ error: 'Not found' });
    const lines = all('SELECT * FROM calculation_lines WHERE calc_id=? ORDER BY sort, id', cal.id);
    const id = c.tx(() => {
      const qid = insert('quotes', { number: c.nextNumber('quotes', 'quote_prefix'), customer_id: cal.customer_id, object_id: cal.object_id, quote_date: today(), status: 'draft', subject: cal.title, workorder_id: cal.workorder_id, company_id: cal.company_id, created_by: req.user.id });
      lines.forEach((l, i) => insert('doc_lines', { doc_type: 'quote', doc_id: qid, item_id: l.item_id, line_type: 'item', code: l.item_id ? get('SELECT code FROM items WHERE id=?', l.item_id)?.code : null, description: l.description, qty: l.qty, unit: l.unit, unit_price: l.unit_price, vat_rate: l.vat_rate, sort: i }));
      // Carry the mark-up / rounding of a (quick) calculation into the quotation so the totals match.
      const tt = totals(cal.id);
      const uplift = r2(tt.sell - tt.sell_raw);
      if (uplift > 0.004) insert('doc_lines', { doc_type: 'quote', doc_id: qid, line_type: 'item', description: cal.quick ? `Estimate surcharge (${tt.markup_pct || QUICK_MARKUP}%, rounded)` : `Mark-up ${tt.markup_pct}%`, qty: 1, unit: '', unit_price: uplift, vat_rate: num(getSettings().default_vat, 21), sort: lines.length });
      run('UPDATE calculations SET quote_id=?, status=? WHERE id=?', qid, 'quoted', cal.id);
      return qid;
    });
    res.json({ quote_id: id });
  }));

  // comparison for the work-order page
  app.get('/api/workorders/:id/calculation', (req, res) => {
    if (!c.mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
    if (!c.can(req.user, 'quotes.view', 'invoices.view', 'prices.view')) return res.json({ calculations: [], compare: null });
    const cals = all('SELECT id, number, title, fixed_price, agreed_amount FROM calculations WHERE workorder_id=? ORDER BY id DESC', Number(req.params.id));
    const main = cals[0] ? loadCalc(cals[0].id) : null;
    res.json({ calculations: cals, actuals: actuals(Number(req.params.id)), compare: main ? main.compare : null, calc_id: main ? main.id : null });
  });

  c.calcActuals = actuals;
}
module.exports = { register };
