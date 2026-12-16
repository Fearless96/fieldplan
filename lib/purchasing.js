// Purchasing: purchase orders (inkooporders) with their own numbers and a supplier, item lines that can be
// linked to a work order so ordered parts are traceable to the job, goods receipt that updates stock, and
// supplier (purchase) invoices that feed the accounts-payable ledger and the payment batches in Bookkeeping.
// Also: update buy-in (cost) and retail (price) per supplier by a percentage.

function register(app, c) {
  const { db, all, get, run, insert, update, pick, wrap, need, getSettings, nowStr, today, num, FieldError } = c;
  const may = need('purchasing');
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const hasCol = (t, col) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === col);

  db.exec(`CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, number TEXT,
    supplier TEXT, supplier_email TEXT, workorder_id INTEGER REFERENCES workorders(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'draft', order_date TEXT, expected_date TEXT, reference TEXT, notes TEXT,
    created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS purchase_order_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT, po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
    description TEXT, qty REAL DEFAULT 1, qty_received REAL DEFAULT 0, unit TEXT, unit_cost REAL DEFAULT 0, vat_rate REAL DEFAULT 21,
    workorder_id INTEGER REFERENCES workorders(id) ON DELETE SET NULL, sort INTEGER DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_poline_po ON purchase_order_lines(po_id);
  CREATE TABLE IF NOT EXISTS supplier_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, po_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
    supplier TEXT, supplier_iban TEXT, supplier_bic TEXT, supplier_country TEXT DEFAULT 'NL',
    invoice_number TEXT, invoice_date TEXT, due_date TEXT, description TEXT,
    net_amount REAL DEFAULT 0, vat_amount REAL DEFAULT 0, gross_amount REAL DEFAULT 0,
    vat_code TEXT, gl_account TEXT, status TEXT DEFAULT 'open', paid_date TEXT, batch_ref TEXT,
    workorder_id INTEGER REFERENCES workorders(id) ON DELETE SET NULL,
    created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_supinv_status ON supplier_invoices(status);`);
  run("INSERT OR IGNORE INTO settings (key,value) VALUES ('po_prefix','INK')");

  const companyId = (req) => c.companyStamp ? c.companyStamp(req) : null;
  const poPrefix = (req) => (c.companyOverlay && companyId(req) ? (get('SELECT po_prefix FROM companies WHERE id=?', companyId(req))?.po_prefix) : null) || getSettings().po_prefix || 'INK';
  function nextPONumber(req) {
    const prefix = poPrefix(req), year = new Date().getFullYear();
    const like = `${prefix}${year}-%`;
    let max = 0;
    for (const r of all('SELECT number FROM purchase_orders WHERE number LIKE ?', like)) { const m = String(r.number).match(/-(\d+)$/); if (m) max = Math.max(max, Number(m[1])); }
    return `${prefix}${year}-${String(max + 1).padStart(4, '0')}`;
  }

  // ---- update prices per supplier by a percentage ----
  app.get('/api/suppliers', need('items.edit', 'purchasing'), (req, res) => {
    res.json(all(`SELECT COALESCE(NULLIF(TRIM(supplier),''),'') supplier, COUNT(*) n FROM items WHERE active=1 AND COALESCE(is_labour,0)=0 AND supplier IS NOT NULL AND TRIM(supplier)!='' GROUP BY lower(TRIM(supplier)) ORDER BY supplier`));
  });
  app.post('/api/items/supplier-reprice', need('items.edit'), wrap((req, res) => {
    const supplier = String(req.body.supplier || '').trim();
    if (!supplier) throw new FieldError('supplier', 'Choose a supplier');
    const costPct = req.body.cost_pct === '' || req.body.cost_pct == null ? null : Number(String(req.body.cost_pct).replace(',', '.'));
    const pricePct = req.body.price_pct === '' || req.body.price_pct == null ? null : Number(String(req.body.price_pct).replace(',', '.'));
    if (costPct == null && pricePct == null) throw new FieldError('price_pct', 'Enter a percentage for the buy-in and/or the retail price');
    for (const [k, v] of [['cost_pct', costPct], ['price_pct', pricePct]]) if (v != null && (!isFinite(v) || v < -100 || v > 1000)) throw new FieldError(k, 'Enter a percentage between -100 and 1000');
    const rows = all("SELECT id, cost, price FROM items WHERE active=1 AND COALESCE(is_labour,0)=0 AND lower(TRIM(supplier))=lower(?)", supplier);
    if (!rows.length) throw new FieldError('supplier', 'No items found for this supplier');
    const dry = req.body.dry_run === true || req.body.dry_run === '1';
    let updated = 0;
    c.tx(() => {
      for (const it of rows) {
        const d = {};
        if (costPct != null) d.cost = round2((Number(it.cost) || 0) * (1 + costPct / 100));
        if (pricePct != null) d.price = round2((Number(it.price) || 0) * (1 + pricePct / 100));
        if (!dry) update('items', it.id, d);
        updated++;
      }
    });
    res.json({ ok: true, supplier, items: rows.length, updated: dry ? 0 : updated, dry_run: dry });
  }));

  // ---- purchase orders ----
  function poTotals(id) {
    const lines = all('SELECT * FROM purchase_order_lines WHERE po_id=? ORDER BY sort, id', id);
    const net = round2(lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0));
    const vat = round2(lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0) * (Number(l.vat_rate) || 0) / 100, 0));
    return { lines, net, vat, gross: round2(net + vat) };
  }
  app.get('/api/purchase-orders', may, (req, res) => {
    const q = `%${req.query.q || ''}%`;
    const where = ["(po.number LIKE ? OR po.supplier LIKE ? OR po.reference LIKE ?)"]; const p = [q, q, q];
    if (req.query.status) { where.push('po.status=?'); p.push(req.query.status); }
    if (req.query.workorder_id) { where.push('(po.workorder_id=? OR EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.po_id=po.id AND l.workorder_id=?))'); p.push(Number(req.query.workorder_id), Number(req.query.workorder_id)); }
    const scope = c.companyScope ? c.companyScope(req, 'po') : '';
    res.json(all(`SELECT po.*, w.number wo_number, w.title wo_title,
      (SELECT COALESCE(SUM(l.qty*l.unit_cost),0) FROM purchase_order_lines l WHERE l.po_id=po.id) net,
      (SELECT COUNT(*) FROM purchase_order_lines l WHERE l.po_id=po.id) line_count
      FROM purchase_orders po LEFT JOIN workorders w ON w.id=po.workorder_id
      WHERE ${where.join(' AND ')} ${scope} ORDER BY po.id DESC LIMIT 500`, ...p));
  });
  function loadPO(id) {
    const po = get('SELECT * FROM purchase_orders WHERE id=?', id);
    if (!po) return null;
    const t = poTotals(id);
    po.lines = t.lines.map((l) => ({ ...l, wo_number: l.workorder_id ? get('SELECT number FROM workorders WHERE id=?', l.workorder_id)?.number : null, item_code: l.item_id ? get('SELECT code FROM items WHERE id=?', l.item_id)?.code : null }));
    po.totals = { net: t.net, vat: t.vat, gross: t.gross };
    po.workorder = po.workorder_id ? get('SELECT id, number, title FROM workorders WHERE id=?', po.workorder_id) : null;
    return po;
  }
  app.get('/api/purchase-orders/:id', may, (req, res) => { const po = loadPO(req.params.id); po ? res.json(po) : res.status(404).json({ error: 'Not found' }); });
  function saveLines(poId, lines) {
    run('DELETE FROM purchase_order_lines WHERE po_id=?', poId);
    (lines || []).forEach((l, i) => {
      let { item_id, description, qty, unit, unit_cost, vat_rate, workorder_id } = l;
      if (item_id) { const it = get('SELECT * FROM items WHERE id=?', item_id); if (it) { description = description || it.name; unit = unit || it.unit; if (unit_cost == null || unit_cost === '') unit_cost = it.cost; if (vat_rate == null || vat_rate === '') vat_rate = it.vat_rate; } }
      if (!description && !item_id) return;
      insert('purchase_order_lines', { po_id: poId, item_id: item_id || null, description: description || '', qty: num(qty, 1), unit: unit || '', unit_cost: num(unit_cost), vat_rate: num(vat_rate, 21), workorder_id: workorder_id || null, sort: i });
    });
  }
  app.post('/api/purchase-orders', may, wrap((req, res) => {
    const d = pick(req.body, ['supplier', 'supplier_email', 'workorder_id', 'order_date', 'expected_date', 'reference', 'notes', 'status']);
    if (!d.supplier) throw new FieldError('supplier', 'Enter the supplier');
    d.number = nextPONumber(req); d.order_date = d.order_date || today(); d.status = d.status || 'draft'; d.created_by = req.user.id; d.company_id = companyId(req);
    const id = c.tx(() => { const id = insert('purchase_orders', d); saveLines(id, req.body.lines); return id; });
    res.json({ id, number: d.number });
  }));
  app.put('/api/purchase-orders/:id', may, wrap((req, res) => {
    const po = get('SELECT * FROM purchase_orders WHERE id=?', req.params.id);
    if (!po) return res.status(404).json({ error: 'Not found' });
    c.tx(() => { update('purchase_orders', po.id, pick(req.body, ['supplier', 'supplier_email', 'workorder_id', 'order_date', 'expected_date', 'reference', 'notes', 'status'])); if (Array.isArray(req.body.lines)) saveLines(po.id, req.body.lines); });
    res.json({ ok: true });
  }));
  app.delete('/api/purchase-orders/:id', may, wrap((req, res) => { run('DELETE FROM purchase_orders WHERE id=?', req.params.id); res.json({ ok: true }); }));
  app.post('/api/purchase-orders/:id/status', may, wrap((req, res) => {
    if (!['draft', 'ordered', 'received', 'cancelled'].includes(req.body.status)) throw new FieldError('status', 'Invalid status');
    run('UPDATE purchase_orders SET status=? WHERE id=?', req.body.status, req.params.id);
    res.json({ ok: true });
  }));
  // receive goods: add the received quantity to stock for tracked items (through the audited stock path)
  app.post('/api/purchase-orders/:id/receive', may, wrap((req, res) => {
    const po = get('SELECT * FROM purchase_orders WHERE id=?', req.params.id);
    if (!po) return res.status(404).json({ error: 'Not found' });
    const got = req.body.lines || {}; // { lineId: qty }
    let booked = 0;
    c.tx(() => {
      for (const l of all('SELECT * FROM purchase_order_lines WHERE po_id=?', po.id)) {
        const qty = num(got[l.id], l.id in got ? 0 : Math.max((Number(l.qty) || 0) - (Number(l.qty_received) || 0), 0));
        if (qty <= 0) continue;
        run('UPDATE purchase_order_lines SET qty_received=COALESCE(qty_received,0)+? WHERE id=?', qty, l.id);
        if (l.item_id && c.bookStock && c.itemTracked && c.itemTracked(l.item_id)) c.bookStock(l.item_id, 'receive', qty, { note: 'purchase order ' + po.number, user: req.user });
        booked++;
      }
      const lines = all('SELECT qty, qty_received FROM purchase_order_lines WHERE po_id=?', po.id);
      const complete = lines.length && lines.every((x) => (Number(x.qty_received) || 0) >= (Number(x.qty) || 0) - 1e-9);
      run('UPDATE purchase_orders SET status=? WHERE id=?', complete ? 'received' : 'ordered', po.id);
    });
    res.json({ ok: true, received_lines: booked });
  }));

  // ---- supplier (purchase) invoices = accounts payable source ----
  const SI_COLS = ['po_id', 'supplier', 'supplier_iban', 'supplier_bic', 'supplier_country', 'invoice_number', 'invoice_date', 'due_date', 'description', 'net_amount', 'vat_amount', 'gross_amount', 'vat_code', 'gl_account', 'workorder_id'];
  app.get('/api/supplier-invoices', need('purchasing', 'bookkeeping'), (req, res) => {
    const where = ['1=1']; const p = [];
    if (req.query.status) { where.push('si.status=?'); p.push(req.query.status); }
    if (req.query.q) { where.push('(si.supplier LIKE ? OR si.invoice_number LIKE ?)'); const q = `%${req.query.q}%`; p.push(q, q); }
    const scope = c.companyScope ? c.companyScope(req, 'si') : '';
    res.json(all(`SELECT si.*, po.number po_number, w.number wo_number FROM supplier_invoices si LEFT JOIN purchase_orders po ON po.id=si.po_id LEFT JOIN workorders w ON w.id=si.workorder_id WHERE ${where.join(' AND ')} ${scope} ORDER BY si.status='paid', si.due_date, si.id DESC LIMIT 1000`, ...p));
  });
  function normalizeAmounts(d) {
    for (const k of ['net_amount', 'vat_amount', 'gross_amount']) if (d[k] !== undefined) d[k] = round2(num(d[k]));
    // fill the missing one of the three if possible
    if (d.gross_amount == null || d.gross_amount === '' || !d.gross_amount) { if (d.net_amount != null && d.vat_amount != null) d.gross_amount = round2(num(d.net_amount) + num(d.vat_amount)); }
    if ((d.net_amount == null || !d.net_amount) && d.gross_amount && d.vat_amount != null) d.net_amount = round2(num(d.gross_amount) - num(d.vat_amount));
    return d;
  }
  app.post('/api/supplier-invoices', need('purchasing', 'bookkeeping'), wrap((req, res) => {
    const d = normalizeAmounts(pick(req.body, SI_COLS));
    if (!d.supplier) throw new FieldError('supplier', 'Enter the supplier');
    if (!d.gross_amount) throw new FieldError('gross_amount', 'Enter the invoice amount');
    d.supplier_country = (d.supplier_country || 'NL').toUpperCase().slice(0, 2);
    d.invoice_date = d.invoice_date || today();
    d.due_date = d.due_date || d.invoice_date;
    d.status = 'open'; d.created_by = req.user.id; d.company_id = companyId(req);
    res.json({ id: insert('supplier_invoices', d) });
  }));
  app.put('/api/supplier-invoices/:id', need('purchasing', 'bookkeeping'), wrap((req, res) => {
    const si = get('SELECT * FROM supplier_invoices WHERE id=?', req.params.id);
    if (!si) return res.status(404).json({ error: 'Not found' });
    const d = normalizeAmounts(pick(req.body, SI_COLS));
    if (d.supplier_country) d.supplier_country = String(d.supplier_country).toUpperCase().slice(0, 2);
    update('supplier_invoices', si.id, d);
    res.json({ ok: true });
  }));
  app.post('/api/supplier-invoices/:id/pay', need('purchasing', 'bookkeeping'), wrap((req, res) => {
    run("UPDATE supplier_invoices SET status='paid', paid_date=? WHERE id=?", req.body.date || today(), req.params.id);
    res.json({ ok: true });
  }));
  app.delete('/api/supplier-invoices/:id', need('purchasing', 'bookkeeping'), wrap((req, res) => { run('DELETE FROM supplier_invoices WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // items ordered for a given work order (traceability on the WO page)
  app.get('/api/workorders/:id/purchases', (req, res) => {
    if (!c.mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
    const woId = Number(req.params.id);
    res.json({
      order_lines: all(`SELECT l.*, po.number po_number, po.supplier, po.status po_status FROM purchase_order_lines l JOIN purchase_orders po ON po.id=l.po_id WHERE l.workorder_id=? OR po.workorder_id=? ORDER BY po.id DESC`, woId, woId),
      supplier_invoices: c.can(req.user, 'purchasing', 'bookkeeping') ? all('SELECT id, supplier, invoice_number, gross_amount, status, invoice_date FROM supplier_invoices WHERE workorder_id=? ORDER BY id DESC', woId) : []
    });
  });

  c.poTotals = poTotals;
}
module.exports = { register };
