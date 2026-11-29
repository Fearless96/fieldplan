// Automatic backups: consistent SQLite snapshots (VACUUM INTO) + mirror of uploaded files,
// optional second location (USB disk, NAS, OneDrive/Dropbox folder), retention and restore.
const fs = require('fs');
const path = require('path');

let ctx = null;
let writesSinceBackup = 1; // start with a backup soon after startup
let running = false;
const status = { last: null, last_error: null, extra_last: null, extra_error: null };

const backupRoot = () => process.env.BACKUP_DIR || path.join(ctx.DATA_DIR, 'backups');
const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[:T]/g, '-');
const sqlStr = (p) => "'" + p.replace(/'/g, "''") + "'";

function syncUploads(fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  let copied = 0;
  if (!fs.existsSync(fromDir)) return 0;
  for (const f of fs.readdirSync(fromDir)) {
    const src = path.join(fromDir, f), dst = path.join(toDir, f);
    const st = fs.statSync(src);
    if (!st.isFile()) continue;
    if (fs.existsSync(dst) && fs.statSync(dst).size === st.size) continue;
    fs.copyFileSync(src, dst); copied++;
  }
  return copied;
}
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}

function runBackup(reason = 'auto') {
  if (running) return null;
  running = true;
  const { db } = ctx;
  try {
    const root = backupRoot();
    const base = stamp() + (reason && reason !== 'auto' ? '_' + reason.replace(/[^a-z0-9-]/gi, '') : '');
    // two backups in the same second (e.g. a double click) each get their own folder
    let name = base, n = 2;
    while (fs.existsSync(path.join(root, 'snapshots', name))) name = `${base}-${n++}`;
    const dir = path.join(root, 'snapshots', name);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'fieldplan.db');
    db.exec(`VACUUM INTO ${sqlStr(file)}`);
    // verify the snapshot can be opened and is intact
    const { DatabaseSync } = require('node:sqlite');
    const check = new DatabaseSync(file, { readOnly: true });
    const ok = check.prepare('PRAGMA quick_check').get();
    const counts = {};
    for (const t of ['customers', 'objects', 'workorders', 'wo_entries', 'quotes', 'invoices', 'attachments']) counts[t] = check.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
    check.close();
    if (Object.values(ok)[0] !== 'ok') throw new Error('Snapshot integrity check failed');
    const vaultKey = path.join(ctx.DATA_DIR, 'vault.key');
    if (fs.existsSync(vaultKey)) fs.copyFileSync(vaultKey, path.join(dir, 'vault.key')); // needed to read the password vault after a restore
    const filesCopied = syncUploads(ctx.UPLOAD_DIR, path.join(root, 'uploads'));
    const manifest = { name, created: new Date().toISOString(), reason, version: process.env.FIELDPLAN_VERSION || require('../package.json').version, counts, size: fs.statSync(file).size };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    writesSinceBackup = 0;
    status.last = manifest; status.last_error = null;
    // second location
    const extra = (ctx.getSettings().backup_extra_dir || '').trim();
    if (extra) {
      try {
        copyDir(dir, path.join(extra, 'FieldPlan-backups', 'snapshots', name));
        syncUploads(ctx.UPLOAD_DIR, path.join(extra, 'FieldPlan-backups', 'uploads'));
        prune(path.join(extra, 'FieldPlan-backups', 'snapshots'));
        status.extra_last = new Date().toISOString(); status.extra_error = null;
      } catch (e) { status.extra_error = `Second location not reachable (${extra}): ${e.message}`; }
    }
    prune(path.join(root, 'snapshots'));
    return { ...manifest, files_copied: filesCopied };
  } catch (e) {
    status.last_error = e.message; console.error('Backup failed:', e);
    throw e;
  } finally { running = false; }
}

// Keep: everything from the last 24 h, one per day for `keep_days`, one per week for 26 weeks,
// and backups made before updates/restores for 90 days.
function prune(dir) {
  if (!fs.existsSync(dir)) return;
  const keepDays = Number(ctx.getSettings().backup_keep_days) || 30;
  const now = Date.now();
  const names = fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}/.test(n)).sort().reverse();
  const seenDay = new Set(), seenWeek = new Set();
  // the 5 most recent backups made before an update or roll-back are always kept (to go back to an older version)
  const versionPoints = new Set(names.filter((n) => /_(pre-update|pre-rollback)/.test(n)).slice(0, 5));
  for (const n of names) {
    const t = new Date(n.slice(0, 10) + 'T' + n.slice(11, 19).replace(/-/g, ':') + 'Z').getTime();
    const age = (now - t) / 864e5;
    const day = n.slice(0, 10), week = Math.floor(t / (7 * 864e5));
    let keep = age <= 1;
    if (/_(pre-update|pre-restore|pre-rollback|manual)/.test(n) && age <= 90) keep = true;
    if (versionPoints.has(n)) keep = true;
    if (!keep && age <= keepDays && !seenDay.has(day)) keep = true;
    if (!keep && age <= 182 && !seenWeek.has(week)) keep = true;
    seenDay.add(day); seenWeek.add(week);
    if (!keep) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  }
}

function list() {
  const dir = path.join(backupRoot(), 'snapshots');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().reverse().map((n) => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, n, 'manifest.json'), 'utf8')); } catch { return null; }
  }).filter(Boolean);
}

// Restore happens at the next start of the server (before the database is opened), see applyPendingRestore()
function scheduleRestore(snapshotDir, uploadsMirror) {
  if (!fs.existsSync(path.join(snapshotDir, 'fieldplan.db'))) throw new Error('No fieldplan.db found in that folder');
  runBackup('pre-restore');
  fs.writeFileSync(path.join(ctx.DATA_DIR, 'restore-pending.json'), JSON.stringify({ db: path.join(snapshotDir, 'fieldplan.db'), uploads: uploadsMirror }));
}

// Called from db.js BEFORE the database is opened
function applyPendingRestore(dataDir, uploadDir) {
  const marker = path.join(dataDir, 'restore-pending.json');
  if (!fs.existsSync(marker)) return;
  try {
    const r = JSON.parse(fs.readFileSync(marker, 'utf8'));
    const target = path.join(dataDir, 'fieldplan.db');
    for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
    fs.copyFileSync(r.db, target);
    const vk = path.join(path.dirname(r.db), 'vault.key');
    if (fs.existsSync(vk)) fs.copyFileSync(vk, path.join(dataDir, 'vault.key'));
    if (r.uploads && fs.existsSync(r.uploads)) syncUploadsStandalone(r.uploads, uploadDir);
    console.log('Backup restored from', r.db);
  } catch (e) { console.error('Restore failed:', e); }
  fs.rmSync(marker, { force: true });
}
function syncUploadsStandalone(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
}

function register(app, c) {
  ctx = c;
  const { role, wrap } = c;
  // count changes so we only snapshot when something happened
  app.use('/api', (req, res, next) => { if (req.method !== 'GET') writesSinceBackup++; next(); });
  app.get('/api/backups', role('admin'), (req, res) => res.json({ status, folder: backupRoot(), extra: c.getSettings().backup_extra_dir || '', backups: list() }));
  app.post('/api/backups', role('admin'), wrap((req, res) => res.json(runBackup('manual'))));
  app.post('/api/backups/restore', role('admin'), wrap((req, res) => {
    let dir;
    if (req.body.name) dir = path.join(backupRoot(), 'snapshots', path.basename(String(req.body.name)));
    else if (req.body.path) dir = String(req.body.path);
    else return res.status(400).json({ error: 'Choose a backup' });
    const mirror = req.body.path ? path.join(dir, '..', '..', 'uploads') : path.join(backupRoot(), 'uploads');
    scheduleRestore(dir, mirror);
    const supervised = process.env.FIELDPLAN_SUPERVISED === '1';
    res.json({ ok: true, restarting: supervised, message: supervised ? 'FieldPlan restarts now with the restored data.' : 'Restart FieldPlan to finish restoring.' });
    if (supervised) setTimeout(() => process.exit(75), 500);
  }));
  app.get('/api/backups/:name/download', role('admin'), (req, res) => {
    const f = path.join(backupRoot(), 'snapshots', path.basename(req.params.name), 'fieldplan.db');
    if (!fs.existsSync(f)) return res.status(404).end();
    res.download(f, `fieldplan-backup-${path.basename(req.params.name)}.db`);
  });
  // Used by the desktop app right before installing an update (localhost + internal token only)
  app.post('/internal/backup', wrap((req, res) => {
    const tok = process.env.FIELDPLAN_INTERNAL_TOKEN;
    if (!tok || req.headers['x-internal-token'] !== tok) return res.status(403).end();
    res.json(runBackup(String(req.body?.reason || 'pre-update')));
  }));

  // schedule: chosen under Settings / Backups (default once every 24 hours). A backup runs when the chosen time
  // has passed since the last one. With a short interval (< 1 hour) only when something changed, so nothing is copied for nothing.
  const tick = () => {
    const mins = Number(c.getSettings().backup_interval_minutes) || 1440;
    const lastT = status.last ? new Date(status.last.created).getTime() : 0;
    const age = (Date.now() - lastT) / 60000;
    if (age >= mins && (mins >= 60 || writesSinceBackup > 0 || age >= 1440)) { try { runBackup('auto'); } catch {} }
  };
  const existing = list()[0];
  if (existing) status.last = existing;
  setTimeout(tick, 15000);
  setInterval(tick, 60000).unref();
}

module.exports = { register, runBackup, applyPendingRestore, status };
