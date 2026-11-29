// Which FieldPlan versions have used this data. After rolling back to an older version, the data can be newer
// than the program: that is safe, because database changes in FieldPlan are only ever ADDED (new tables / new
// columns, never removed or renamed). An older version simply ignores what it does not know, and everything comes
// back when you update again. This module records the versions and tells the administrator what is going on.
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
function register(app, c) {
  const { db, all, get, run, role } = c;
  const running = process.env.FIELDPLAN_VERSION || require('../package.json').version;
  db.exec(`CREATE TABLE IF NOT EXISTS app_versions (version TEXT PRIMARY KEY, first_started TEXT DEFAULT (datetime('now')), last_started TEXT DEFAULT (datetime('now')), starts INTEGER DEFAULT 1)`);
  // the highest version that ever used this data, as known before this start
  const before = all('SELECT version FROM app_versions').map((r) => r.version).sort(cmp).pop() || running;
  if (get('SELECT 1 FROM app_versions WHERE version=?', running)) run("UPDATE app_versions SET last_started=datetime('now'), starts=starts+1 WHERE version=?", running);
  else run('INSERT INTO app_versions (version) VALUES (?)', running);
  const info = () => {
    const versions = all('SELECT * FROM app_versions').sort((a, b) => cmp(b.version, a.version));
    const newest = versions[0]?.version || running;
    return { running, newest_used: newest, data_newer: cmp(newest, running) > 0, rolled_back: cmp(before, running) > 0 || cmp(newest, running) > 0, versions };
  };
  if (cmp(before, running) > 0) console.log(`  Note: this data was last used by FieldPlan ${before}; now running ${running} (rolled back). Data of newer features is kept.`);
  c.versionInfo = info;
  app.get('/api/version-info', role('admin'), (req, res) => res.json(info()));
}
module.exports = { register, cmp };
