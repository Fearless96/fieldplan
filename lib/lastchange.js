// "Last worked on by": columns on the main records + a starting value for existing data.
// (The tracking itself happens in server.js insert/update for every change made through the app.)
const TABLES = { customer: 'customers', object: 'objects', workorder: 'workorders', quote: 'quotes', invoice: 'invoices', item: 'items', letter: 'dunning_letters' };
function register(app, c) {
  const { db, get, run, isOffice, can } = c;
  for (const t of Object.values(TABLES)) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name);
    if (!cols.length) continue;
    if (!cols.includes('last_by')) db.exec(`ALTER TABLE ${t} ADD COLUMN last_by INTEGER`);
    if (!cols.includes('last_at')) db.exec(`ALTER TABLE ${t} ADD COLUMN last_at TEXT`);
  }
  // once: existing records get the best known value (latest work of a mechanic, or who created it)
  if (!get("SELECT 1 FROM settings WHERE key='last_change_v1'")) {
    db.exec(`UPDATE workorders SET last_by=(SELECT e.user_id FROM wo_entries e WHERE e.workorder_id=workorders.id ORDER BY COALESCE(e.updated_at,e.created_at) DESC LIMIT 1),
      last_at=(SELECT COALESCE(e.updated_at,e.created_at) FROM wo_entries e WHERE e.workorder_id=workorders.id ORDER BY COALESCE(e.updated_at,e.created_at) DESC LIMIT 1) WHERE last_by IS NULL AND EXISTS (SELECT 1 FROM wo_entries e WHERE e.workorder_id=workorders.id)`);
    for (const t of ['workorders', 'quotes', 'invoices']) db.exec(`UPDATE ${t} SET last_by=created_by, last_at=created_at WHERE last_by IS NULL AND created_by IS NOT NULL`);
    try { db.exec('UPDATE dunning_letters SET last_by=created_by, last_at=created_at WHERE last_by IS NULL AND created_by IS NOT NULL'); } catch {}
    run("INSERT INTO settings (key,value) VALUES ('last_change_v1','1')");
  }
  // who last worked on one record (for the line on the record page and in the mechanic app)
  app.get('/api/last-change/:type/:id', (req, res) => {
    const t = TABLES[req.params.type];
    if (!t) return res.status(404).json({ error: 'Unknown type' });
    if (!isOffice(req.user) && !(req.params.type === 'workorder' && c.mechanicCanSeeWO(req.user, req.params.id))) return res.status(403).json({ error: 'No permission' });
    const r = get(`SELECT x.last_at, x.last_by, u.name by_name, u.color by_color FROM ${t} x LEFT JOIN users u ON u.id=x.last_by WHERE x.id=?`, req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    res.json({ at: r.last_at, by: r.by_name || null, color: r.by_color || null, user_id: r.last_by });
  });
}
module.exports = { register, TABLES };
