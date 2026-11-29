// Archive: finished work orders, paid invoices, old quotations, former customers and locations can be archived.
// Archived records disappear from the normal lists but stay complete and searchable under Data → Archive,
// and can be restored with one click. Optional: archive finished records automatically after X days.
const TYPES = {
  workorder: { table: 'workorders', label: 'Work orders', perm: 'workorders.view', title: "w.number || ' — ' || w.title", alias: 'w', cust: 'w.customer_id', extra: 'w.status, w.completed_at date_done' },
  quote: { table: 'quotes', label: 'Quotations', perm: 'quotes.view', title: "w.number || ' — ' || COALESCE(w.subject,'')", alias: 'w', cust: 'w.customer_id', extra: 'w.status, w.quote_date date_done' },
  invoice: { table: 'invoices', label: 'Invoices', perm: 'invoices.view', title: "w.number || ' — ' || COALESCE(w.subject,'')", alias: 'w', cust: 'w.customer_id', extra: 'w.status, w.paid_at date_done' },
  customer: { table: 'customers', label: 'Customers', perm: 'customers.view', title: "COALESCE(w.number,'') || ' — ' || w.name", alias: 'w', cust: 'w.id', extra: "w.city status, NULL date_done" },
  object: { table: 'objects', label: 'Objects / locations', perm: 'objects.view', title: "w.name || ' — ' || COALESCE(w.address,'') || ' ' || COALESCE(w.city,'')", alias: 'w', cust: 'w.customer_id', extra: 'w.object_type status, NULL date_done' }
};

function register(app, c) {
  const { db, all, get, run, wrap, need, can, getSettings, log, nowStr } = c;
  for (const t of Object.values(TYPES)) {
    if (!db.prepare(`PRAGMA table_info(${t.table})`).all().some((x) => x.name === 'archived_at')) db.exec(`ALTER TABLE ${t.table} ADD COLUMN archived_at TEXT`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${t.table}_archived ON ${t.table}(archived_at)`);
  }
  run("INSERT OR IGNORE INTO settings (key,value) VALUES ('auto_archive_days','0')");

  app.get('/api/archive', need('archive'), (req, res) => {
    const type = TYPES[req.query.type] ? req.query.type : 'workorder';
    const t = TYPES[type];
    if (!can(req.user, t.perm)) return res.status(403).json({ error: 'No permission' });
    const q = `%${req.query.q || ''}%`;
    const rows = all(`SELECT w.id, ${t.title} title, ${t.extra}, w.archived_at, c.name customer_name FROM ${t.table} w LEFT JOIN customers c ON c.id=${t.cust}
      WHERE w.archived_at IS NOT NULL AND ((${t.title}) LIKE ? OR COALESCE(c.name,'') LIKE ?) ORDER BY w.archived_at DESC LIMIT 500`, q, q);
    const counts = Object.fromEntries(Object.entries(TYPES).filter(([, x]) => can(req.user, x.perm)).map(([k, x]) => [k, get(`SELECT COUNT(*) n FROM ${x.table} WHERE archived_at IS NOT NULL`).n]));
    res.json({ type, rows, counts, types: Object.fromEntries(Object.entries(TYPES).filter(([, x]) => can(req.user, x.perm)).map(([k, x]) => [k, x.label])) });
  });
  // archive / restore one record. A customer takes its locations along (and brings them back on restore).
  app.post('/api/archive/:type/:id', need('archive'), wrap((req, res) => {
    const t = TYPES[req.params.type];
    if (!t || !can(req.user, t.perm)) return res.status(400).json({ error: 'This cannot be archived' });
    const id = Number(req.params.id);
    const row = get(`SELECT * FROM ${t.table} WHERE id=?`, id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const on = req.body.archive !== false && req.body.archive !== 0;
    run(`UPDATE ${t.table} SET archived_at=? WHERE id=?`, on ? nowStr() : null, id);
    if (req.params.type === 'customer') {
      if (on) run('UPDATE objects SET archived_at=? WHERE customer_id=? AND archived_at IS NULL', nowStr(), id);
      else run('UPDATE objects SET archived_at=NULL WHERE customer_id=? AND archived_at >= ?', id, row.archived_at || '0');
    }
    log(req.params.type, id, req.user.id, on ? 'archived' : 'restored from archive');
    res.json({ ok: true, archived: on });
  }));
  // automatic archiving of finished records
  function autoArchive(daysArg) {
    const days = Number(daysArg ?? getSettings().auto_archive_days) || 0;
    if (days <= 0) return null;
    const before = new Date(Date.now() - days * 864e5).toISOString().slice(0, 19).replace('T', ' ');
    const n = {};
    n.workorder = run(`UPDATE workorders SET archived_at=? WHERE archived_at IS NULL AND ((status='invoiced') OR (status='cancelled') OR (status='completed' AND invoice_id IS NOT NULL))
      AND COALESCE(completed_at, created_at) < ?`, nowStr(), before).changes;
    n.invoice = run("UPDATE invoices SET archived_at=? WHERE archived_at IS NULL AND status='paid' AND COALESCE(paid_at, invoice_date) < ?", nowStr(), before).changes;
    n.quote = run("UPDATE quotes SET archived_at=? WHERE archived_at IS NULL AND status IN ('rejected','expired','accepted') AND COALESCE(quote_date, created_at) < ?", nowStr(), before).changes;
    if (n.workorder + n.invoice + n.quote) log('archive', 0, null, 'archived automatically', JSON.stringify(n));
    return n;
  }
  app.post('/api/archive-run', need('archive'), wrap((req, res) => res.json(autoArchive(req.body.days) || { workorder: 0, invoice: 0, quote: 0 })));
  setTimeout(() => { try { autoArchive(); } catch (e) { console.error('archive', e); } }, 15000).unref?.();
  setInterval(() => { try { autoArchive(); } catch (e) { console.error('archive', e); } }, 6 * 3600e3).unref();
}
module.exports = { register, TYPES };
