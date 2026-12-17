// Installable add-ons.
//
// A small registry of optional modules that an administrator can install or remove. Each add-on has a
// fixed definition here; whether it is installed (and any saved configuration) lives in the `addons`
// table. An add-on may be "available" (ready to install and use) or "preview" (installable, but its
// functionality is not implemented yet — installing it only reserves/enables the slot so it can be
// switched on by a later FieldPlan update). This keeps optional/experimental features out of the core
// product until a company opts in.
'use strict';

// The catalogue of add-ons FieldPlan knows about. `implemented:false` means the add-on can be
// installed but does nothing yet — the UI makes that explicit so nobody is misled.
const CATALOG = [
  {
    key: 'db-sharding',
    name: 'Database sharding (multi-file storage)',
    category: 'Scale & storage',
    implemented: false,
    summary: 'Spread the database across several files so total storage can grow beyond a single file\u2019s ~281 TB limit (toward 1 PB and more).',
    details: 'A single FieldPlan database file can hold roughly 281 TB (SQLite\u2019s maximum). This add-on will split data across multiple database files \u2014 for example hot vs. archived records, or one file per company or year \u2014 behind a shard router, so the total capacity scales far past that ceiling. Installing it now reserves the add-on; activation ships in a later update. No data is moved or changed by installing it.',
    config: { shards: 4, strategy: 'by-year' }
  }
];
const byKey = Object.fromEntries(CATALOG.map((a) => [a.key, a]));

function register(app, ctx) {
  const { db, all, get, run, need, role, wrap, nowStr, FieldError } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS addons (
    key TEXT PRIMARY KEY,
    installed INTEGER DEFAULT 0,
    installed_at TEXT, installed_by INTEGER,
    config_json TEXT DEFAULT '{}'
  )`);

  const state = (key) => get('SELECT * FROM addons WHERE key=?', key);
  const view = (a) => {
    const s = state(a.key);
    return {
      key: a.key, name: a.name, category: a.category, summary: a.summary, details: a.details,
      implemented: a.implemented, status: a.implemented ? 'available' : 'preview',
      installed: !!(s && s.installed),
      installed_at: s?.installed_at || null,
      config: { ...(a.config || {}), ...(s && s.config_json ? safeJson(s.config_json) : {}) }
    };
  };
  const safeJson = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

  // list all add-ons with their installed state (any office user may see the catalogue)
  app.get('/api/addons', (req, res) => res.json(CATALOG.map(view)));

  // install / enable an add-on (administrator only)
  app.post('/api/addons/:key/install', role('admin'), wrap((req, res) => {
    const a = byKey[req.params.key];
    if (!a) throw Object.assign(new FieldError('key', 'Unknown add-on'), { status: 404 });
    const cfg = req.body && typeof req.body.config === 'object' ? JSON.stringify(req.body.config) : '{}';
    run(`INSERT INTO addons (key, installed, installed_at, installed_by, config_json) VALUES (?,1,?,?,?)
         ON CONFLICT(key) DO UPDATE SET installed=1, installed_at=excluded.installed_at, installed_by=excluded.installed_by, config_json=excluded.config_json`,
      a.key, nowStr(), req.user.id, cfg);
    // NOTE: add-ons with implemented:false intentionally perform no activation here — the slot is only
    // reserved. Implemented add-ons would run their enable hook at this point.
    res.json({ ...view(a), message: a.implemented ? 'Add-on installed.' : 'Add-on reserved. It will become active in a future FieldPlan update — nothing changes in the meantime.' });
  }));

  app.post('/api/addons/:key/uninstall', role('admin'), wrap((req, res) => {
    const a = byKey[req.params.key];
    if (!a) throw Object.assign(new FieldError('key', 'Unknown add-on'), { status: 404 });
    run('UPDATE addons SET installed=0 WHERE key=?', a.key);
    res.json(view(a));
  }));

  // helper other modules can use later to check whether an add-on is active
  ctx.addonInstalled = (key) => { const s = state(key); return !!(s && s.installed && byKey[key]?.implemented); };
}

module.exports = { register, CATALOG };
