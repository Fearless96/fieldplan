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
  const { db, all, get, run, insert, wrap, need, can, getSettings, log, nowStr, FieldError } = c;
  for (const t of Object.values(TYPES)) {
    if (!db.prepare(`PRAGMA table_info(${t.table})`).all().some((x) => x.name === 'archived_at')) db.exec(`ALTER TABLE ${t.table} ADD COLUMN archived_at TEXT`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${t.table}_archived ON ${t.table}(archived_at)`);
    // custom archive folders: a record can be filed in a folder the user made
    if (!db.prepare(`PRAGMA table_info(${t.table})`).all().some((x) => x.name === 'archive_folder')) db.exec(`ALTER TABLE ${t.table} ADD COLUMN archive_folder INTEGER`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS archive_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT, created_at TEXT DEFAULT (datetime('now')))`);
  run("INSERT OR IGNORE INTO settings (key,value) VALUES ('auto_archive_days','0')");

  // how many archived records (of the types this user may see) sit in each folder, plus the unsorted count
  const folderCounts = (user) => {
    const vis = Object.values(TYPES).filter((x) => can(user, x.perm));
    const per = {}; let unsorted = 0;
    for (const f of all('SELECT id FROM archive_folders')) per[f.id] = 0;
    for (const t of vis) {
      for (const r of all(`SELECT archive_folder fid, COUNT(*) n FROM ${t.table} WHERE archived_at IS NOT NULL GROUP BY archive_folder`)) {
        if (r.fid == null) unsorted += r.n; else per[r.fid] = (per[r.fid] || 0) + r.n;
      }
    }
    return { per, unsorted };
  };
  const foldersPayload = (user) => { const fc = folderCounts(user); return { folders: all('SELECT id, name, color FROM archive_folders ORDER BY name').map((f) => ({ ...f, count: fc.per[f.id] || 0 })), unsorted: fc.unsorted }; };

  app.get('/api/archive/folders', need('archive'), (req, res) => res.json(foldersPayload(req.user)));
  app.post('/api/archive/folders', need('archive'), wrap((req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 60);
    if (!name) throw new FieldError('name', 'Give the folder a name');
    const id = insert('archive_folders', { name, color: String(req.body.color || '').slice(0, 20) || null });
    res.json({ id });
  }));
  app.put('/api/archive/folders/:id', need('archive'), wrap((req, res) => {
    if (!get('SELECT 1 FROM archive_folders WHERE id=?', req.params.id)) return res.status(404).json({ error: 'Not found' });
    const d = {};
    if (req.body.name !== undefined) { const n = String(req.body.name || '').trim().slice(0, 60); if (!n) throw new FieldError('name', 'Give the folder a name'); d.name = n; }
    if (req.body.color !== undefined) d.color = String(req.body.color || '').slice(0, 20) || null;
    const keys = Object.keys(d); if (keys.length) run(`UPDATE archive_folders SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), req.params.id);
    res.json({ ok: true });
  }));
  app.delete('/api/archive/folders/:id', need('archive'), wrap((req, res) => {
    // deleting a folder keeps the records; they simply become unsorted again
    for (const t of Object.values(TYPES)) run(`UPDATE ${t.table} SET archive_folder=NULL WHERE archive_folder=?`, req.params.id);
    run('DELETE FROM archive_folders WHERE id=?', req.params.id);
    res.json({ ok: true });
  }));
  // move an archived record into a folder (or null = unsorted)
  app.post('/api/archive/:type/:id/folder', need('archive'), wrap((req, res) => {
    const t = TYPES[req.params.type];
    if (!t || !can(req.user, t.perm)) return res.status(400).json({ error: 'Unknown type' });
    const fid = req.body.folder_id == null || req.body.folder_id === '' ? null : Number(req.body.folder_id);
    if (fid != null && !get('SELECT 1 FROM archive_folders WHERE id=?', fid)) throw new FieldError('folder_id', 'That folder no longer exists');
    run(`UPDATE ${t.table} SET archive_folder=? WHERE id=? AND archived_at IS NOT NULL`, fid, req.params.id);
    res.json({ ok: true });
  }));

  app.get('/api/archive', need('archive'), (req, res) => {
    const type = TYPES[req.query.type] ? req.query.type : 'workorder';
    const t = TYPES[type];
    if (!can(req.user, t.perm)) return res.status(403).json({ error: 'No permission' });
    const q = `%${req.query.q || ''}%`;
    // optional folder filter: a folder id, or "none" for unsorted
    let folderSql = '';
    const fparam = req.query.folder;
    if (fparam === 'none') folderSql = ' AND w.archive_folder IS NULL';
    else if (fparam != null && fparam !== '' && fparam !== 'all') folderSql = ' AND w.archive_folder=' + Number(fparam);
    const rows = all(`SELECT w.id, ${t.title} title, ${t.extra}, w.archived_at, w.archive_folder, c.name customer_name FROM ${t.table} w LEFT JOIN customers c ON c.id=${t.cust}
      WHERE w.archived_at IS NOT NULL${folderSql} AND ((${t.title}) LIKE ? OR COALESCE(c.name,'') LIKE ?) ORDER BY w.archived_at DESC LIMIT 500`, q, q);
    const counts = Object.fromEntries(Object.entries(TYPES).filter(([, x]) => can(req.user, x.perm)).map(([k, x]) => [k, get(`SELECT COUNT(*) n FROM ${x.table} WHERE archived_at IS NOT NULL`).n]));
    res.json({ type, rows, counts, types: Object.fromEntries(Object.entries(TYPES).filter(([, x]) => can(req.user, x.perm)).map(([k, x]) => [k, x.label])), ...foldersPayload(req.user) });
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
    // optionally file it straight into a folder when archiving; clear the folder when restoring
    if (on && req.body.folder_id != null && req.body.folder_id !== '' && get('SELECT 1 FROM archive_folders WHERE id=?', Number(req.body.folder_id))) run(`UPDATE ${t.table} SET archive_folder=? WHERE id=?`, Number(req.body.folder_id), id);
    if (!on) run(`UPDATE ${t.table} SET archive_folder=NULL WHERE id=?`, id);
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
