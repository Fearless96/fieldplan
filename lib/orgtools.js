// Smaller organisation features:
//  - Former employees: a disabled account is already hidden from everyone but the administrator. Once it has
//    been inactive for more than 3 months it is marked a "former employee" and drops out of the admin list too
//    (the admin can still show it with a toggle). Historical names on old work orders stay intact.
//  - Building classification: an object/location can be an office, housing, care home or school. Housing can have
//    several occupant contacts (one per apartment), each reachable, and of course several work orders.
//  - Feature requests: anyone can send a request to the supplier. Every installation has its own account key, so
//    the supplier can see which company a request came from.
const crypto = require('crypto');
const FEATURE_EMAIL = 'TheFabulousSharkPC@hotmail.com';
const OVER_3_MONTHS = "datetime('now','-3 months')";

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, role, isOffice, getSettings, nowStr, FieldError } = c;
  const hasCol = (t, col) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === col);

  // ---- migrations ----
  if (!hasCol('users', 'hidden')) db.exec('ALTER TABLE users ADD COLUMN hidden INTEGER DEFAULT 0');
  if (!hasCol('users', 'inactive_since')) db.exec('ALTER TABLE users ADD COLUMN inactive_since TEXT');
  if (!hasCol('objects', 'building_class')) db.exec('ALTER TABLE objects ADD COLUMN building_class TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS object_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    unit_label TEXT, name TEXT, phone TEXT, email TEXT, notes TEXT,
    sort INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_objcontacts ON object_contacts(object_id);
  CREATE TABLE IF NOT EXISTS feature_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT, detail TEXT, category TEXT,
    account_key TEXT, company TEXT, version TEXT,
    sent INTEGER DEFAULT 0, user_id INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );`);
  // existing disabled accounts get a starting point for the 3-month clock
  run("UPDATE users SET inactive_since=COALESCE(inactive_since, datetime('now')) WHERE active=0 AND inactive_since IS NULL");

  // one-time account key for this installation (identifies the company to the supplier)
  if (!get("SELECT 1 FROM settings WHERE key='account_key'")) {
    const key = 'FP-' + Array.from({ length: 3 }, () => crypto.randomBytes(2).toString('hex').toUpperCase()).join('-');
    run("INSERT OR IGNORE INTO settings (key,value) VALUES ('account_key',?)", key);
  }

  // ---- former-employee sweep: hide accounts inactive for > 3 months ----
  function sweepFormerEmployees() {
    try { run(`UPDATE users SET hidden=1 WHERE active=0 AND COALESCE(hidden,0)=0 AND inactive_since IS NOT NULL AND inactive_since <= ${OVER_3_MONTHS}`); } catch (e) { console.error('employee sweep', e.message); }
  }
  c.sweepFormerEmployees = sweepFormerEmployees;
  sweepFormerEmployees();
  const sweepTimer = setInterval(sweepFormerEmployees, 12 * 3600 * 1000); sweepTimer.unref?.();

  // ---- object (building) contacts: occupants of a housing building etc. ----
  const canSeeObject = (req) => c.mechanicCanSeeObject(req.user, req.params.id);
  app.get('/api/objects/:id/contacts', wrap((req, res) => {
    if (!canSeeObject(req)) return res.status(403).json({ error: 'No permission' });
    res.json(all('SELECT * FROM object_contacts WHERE object_id=? ORDER BY sort, id', req.params.id));
  }));
  app.post('/api/objects/:id/contacts', need('objects.edit'), wrap((req, res) => {
    if (!get('SELECT 1 FROM objects WHERE id=?', req.params.id)) return res.status(404).json({ error: 'Object not found' });
    const d = c.pick(req.body, ['unit_label', 'name', 'phone', 'email', 'notes', 'sort']);
    if (!d.name && !d.unit_label && !d.phone) throw new FieldError('name', 'Enter at least a name, apartment or phone number');
    d.object_id = Number(req.params.id);
    res.json({ id: insert('object_contacts', d) });
  }));
  app.put('/api/object-contacts/:id', need('objects.edit'), wrap((req, res) => {
    if (!get('SELECT 1 FROM object_contacts WHERE id=?', req.params.id)) return res.status(404).json({ error: 'Not found' });
    c.update('object_contacts', req.params.id, c.pick(req.body, ['unit_label', 'name', 'phone', 'email', 'notes', 'sort']));
    res.json({ ok: true });
  }));
  app.delete('/api/object-contacts/:id', need('objects.edit'), wrap((req, res) => { run('DELETE FROM object_contacts WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // ---- feature requests to the supplier ----
  app.get('/api/account-key', (req, res) => res.json({ account_key: getSettings().account_key || '', support_email: FEATURE_EMAIL }));
  app.post('/api/feature-request', wrap(async (req, res) => {
    const title = String(req.body.title || '').trim();
    const detail = String(req.body.detail || '').trim();
    if (!title) throw new FieldError('title', 'Give your idea a short title');
    if (title.length > 200) throw new FieldError('title', 'Keep the title short (max 200 characters)');
    if (detail.length > 5000) throw new FieldError('detail', 'That is a lot of text — keep it under 5000 characters');
    const s = getSettings();
    const key = s.account_key || '';
    const company = s.company_name || '';
    const version = process.env.FIELDPLAN_VERSION || (() => { try { return require('../package.json').version; } catch { return ''; } })();
    const category = String(req.body.category || 'Feature').slice(0, 60);
    const id = insert('feature_requests', { title, detail, category, account_key: key, company, version, user_id: req.user.id });
    const subject = `FieldPlan feature request [${key}] — ${title}`;
    const body = `A FieldPlan user sent a feature request.\n\n`
      + `Account key: ${key}\nCompany: ${company}\nVersion: ${version}\nFrom: ${req.user.name} (${req.user.email || 'no email'})\nCategory: ${category}\n\n`
      + `Title: ${title}\n\nRequest:\n${detail}\n`;
    // Try to send it from the company / user mail account; if none is linked, hand the client a mailto fallback.
    let sent = false, error = null;
    try {
      if (c.sendMail) { await c.sendMail({ user: req.user, to: FEATURE_EMAIL, subject, body, kind: 'feature_request' }); sent = true; }
    } catch (e) { error = e.message; }
    if (sent) run('UPDATE feature_requests SET sent=1 WHERE id=?', id);
    res.json({ ok: true, id, sent, support_email: FEATURE_EMAIL, account_key: key,
      mailto: sent ? null : `mailto:${FEATURE_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
      body, subject });
  }));
}
module.exports = { register };
