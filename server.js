// FieldPlan — work order processing, planning, quotations, invoicing and bank integration
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { db, getSettings, nextNumber, tx, DATA_DIR } = require('./lib/db');
const perf = require('./lib/perf');
const bank = require('./lib/bank');
const render = require('./lib/render');
const { PERMISSIONS, ROLE_DEFAULTS, OFFICE_ROLES, effectivePermissions } = require('./lib/permissions');
const runtime = require('./lib/runtime');
const os = require('os');

const app = express();
const portArg = process.argv.indexOf('--port');
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT) || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(express.json({ limit: '15mb' }));
if (runtime.isPackaged) app.use(runtime.embeddedStatic); else app.use(express.static(path.join(__dirname, 'public')));

const OFFICE = OFFICE_ROLES; // admin, allround office, planner, administration, calculator, viewer
const hooks = {}; // filled by modules (automatic emails etc.)

// ---------- helpers ----------
const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const nowStr = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(date + 'T12:00'); d.setDate(d.getDate() + Number(n)); return d.toISOString().slice(0, 10); };
const num = (v, d = 0) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? d : Number(v));
const log = (type, id, userId, action, details = '') => run('INSERT INTO activity_log (entity_type,entity_id,user_id,action,details) VALUES (?,?,?,?,?)', type, id, userId, action, details);

// ---------- who last worked on what ----------
// Every change made through the app records the person and the time on the record itself (last_by / last_at).
// Work on a work order (hours, materials, appointments, data sheets, photos) counts for that work order; files and
// document lines count for the record they belong to. The person comes from the request (AsyncLocalStorage).
const { AsyncLocalStorage } = require('async_hooks');
const reqStore = new AsyncLocalStorage();
const LAST_TRACKED = new Set(['customers', 'objects', 'workorders', 'quotes', 'invoices', 'items', 'dunning_letters']);
const ENTITY_TABLE = { workorder: 'workorders', customer: 'customers', object: 'objects', quote: 'quotes', invoice: 'invoices', letter: 'dunning_letters' };
const lastCols = {};
const hasLastCols = (t) => (lastCols[t] ??= db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'last_by'));
function touch(table, id, uid) {
  uid = uid || reqStore.getStore()?.user?.id;
  if (!uid || !id || !LAST_TRACKED.has(table) || !hasLastCols(table)) return;
  db.prepare(`UPDATE ${table} SET last_by=?, last_at=? WHERE id=?`).run(uid, nowStr(), id);
}
function trackChange(table, id, data) {
  try {
    // the person of this request; where streams lose that (file uploads) the record itself says who did it
    const uid = reqStore.getStore()?.user?.id || data.uploaded_by || data.updated_by || data.created_by || undefined;
    const touch2 = (t, i) => touch(t, i, uid);
    if (LAST_TRACKED.has(table)) return touch2(table, id);
    const row = () => db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) || {};
    if (['wo_entries', 'wo_materials', 'appointments', 'measurements'].includes(table)) {
      const r = data.workorder_id !== undefined || data.object_id !== undefined ? data : row();
      if (r.workorder_id) touch2('workorders', r.workorder_id);
      if (table === 'measurements' && r.object_id) touch2('objects', r.object_id);
    } else if (table === 'attachments') { const r = data.entity_type ? data : row(); if (ENTITY_TABLE[r.entity_type]) touch2(ENTITY_TABLE[r.entity_type], r.entity_id); }
    else if (table === 'doc_lines') { const r = data.doc_type ? data : row(); touch2(r.doc_type === 'quote' ? 'quotes' : 'invoices', r.doc_id); }
  } catch (e) { console.error('last change', e.message); }
}

// Pick only allowed columns from body
function pick(body, cols) {
  const out = {};
  for (const c of cols) if (body[c] !== undefined) out[c] = typeof body[c] === 'object' && body[c] !== null ? JSON.stringify(body[c]) : body[c];
  return out;
}
function insert(table, data) {
  const keys = Object.keys(data);
  const r = run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => data[k]));
  trackChange(table, Number(r.lastInsertRowid), data);
  return Number(r.lastInsertRowid);
}
function update(table, id, data) {
  const keys = Object.keys(data);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => data[k]), id);
  trackChange(table, Number(id), data);
}

// Validation error that points at a form field: shown next to that field in the app
class FieldError extends Error { constructor(field, message) { super(message); this.field = field; this.status = 400; } }

// Hours are registered in quarters (0.25 = 15 minutes). Without hours, they are calculated from start and end time.
function normalizeTimes(d, current = {}) {
  for (const k of ['start_time', 'end_time']) {
    if (d[k] === '') d[k] = null;
    if (d[k] != null) { const m = String(d[k]).match(/^(\d{1,2}):(\d{2})/); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new FieldError(k, 'Enter a time like 08:30'); d[k] = `${m[1].padStart(2, '0')}:${m[2]}`; }
  }
  for (const k of ['hours', 'travel_hours', 'parking_hours']) {
    if (d[k] === '' ) d[k] = null;
    if (d[k] == null) continue;
    const v = Number(String(d[k]).replace(',', '.'));
    const label = { hours: 'Hours', travel_hours: 'Travel hours', parking_hours: 'Parking hours' }[k];
    if (isNaN(v) || v < 0 || v > 24) throw new FieldError(k, label + ' must be between 0 and 24');
    d[k] = Math.round(v * 4) / 4; // quarter-hour (15 minute) increments
  }
  if (d.travel_items !== undefined && d.travel_items !== null && d.travel_items !== '') {
    const n = Math.round(Number(String(d.travel_items).replace(',', '.')));
    d.travel_items = isNaN(n) || n < 0 ? 0 : Math.min(n, 99);
  } else if (d.travel_items === '') d.travel_items = null;
  const st = d.start_time !== undefined ? d.start_time : current.start_time, en = d.end_time !== undefined ? d.end_time : current.end_time;
  const timesChanged = d.start_time !== undefined || d.end_time !== undefined;
  if (st && en && timesChanged && d.hours == null) {
    const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    let diff = toMin(en) - toMin(st);
    if (diff < 0) diff += 24 * 60; // past midnight
    d.hours = Math.max(0.25, Math.round(diff / 15) / 4);
  }
  return d;
}

const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const pdfBridge = require('./lib/pdf');
const SYSTEM_USER = () => ({ id: 0, username: 'system', name: 'FieldPlan', role: 'admin', perms: effectivePermissions('admin', '{}'), expires_at: '2999-01-01 00:00:00', prefs_json: '{}' });
function auth(req, res, next) {
  const ptk = parseCookies(req).fp_ptk;
  if (ptk && pdfBridge.tokenValid(ptk) && (req.path.startsWith('/print') || req.baseUrl === '/print' || req.baseUrl === '/files')) { req.user = SYSTEM_USER(); return next(); }
  const token = parseCookies(req).fp_token || (req.headers.authorization || '').replace('Bearer ', '');
  const s = token && get(`SELECT u.id,u.username,u.name,u.role,u.color,u.email,u.permissions,u.must_change_password,u.prefs_json,COALESCE(u.all_companies,0) all_companies,s.expires_at,s.company_id FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token=? AND u.active=1 AND s.expires_at > ?`, token, nowStr());
  if (!s) return res.status(401).json({ error: 'Not logged in or session expired' });
  s.perms = effectivePermissions(s.role, s.permissions);
  delete s.permissions;
  req.user = s;
  next();
}
const role = (...roles) => (req, res, next) => (roles.flat().includes(req.user.role) ? next() : res.status(403).json({ error: 'No permission' }));
const can = (u, ...keys) => keys.some((k) => u.perms.has(k));
// need('a', 'b') passes with ANY of them; an array entry like ['a', 'b'] requires ALL of them
const hasPerm = (u, k) => (Array.isArray(k) ? k.every((x) => u.perms.has(x)) : u.perms.has(k));
const need = (...keys) => (req, res, next) => (keys.some((k) => hasPerm(req.user, k)) ? next() : res.status(403).json({ error: 'You do not have permission for this. Ask the system administrator.' }));
function sessionDays(u) {
  if (u.session_days) return Number(u.session_days);
  const st = getSettings();
  return Number(u.role === 'mechanic' ? st.session_days_mechanic : st.session_days_office) || 1;
}
const isOffice = (u) => OFFICE.includes(u.role);

function mechanicCanSeeWO(user, woId) {
  if (isOffice(user)) return user.perms.has('workorders.view');
  return !!get('SELECT 1 FROM workorder_mechanics WHERE workorder_id=? AND user_id=? UNION SELECT 1 FROM appointments WHERE workorder_id=? AND user_id=?', woId, user.id, woId, user.id);
}
function mechanicCanSeeObject(user, objectId) {
  if (isOffice(user)) return user.perms.has('objects.view') || user.perms.has('workorders.view');
  return !!get(`SELECT 1 FROM workorders w WHERE w.object_id=? AND (EXISTS (SELECT 1 FROM workorder_mechanics m WHERE m.workorder_id=w.id AND m.user_id=?) OR EXISTS (SELECT 1 FROM appointments a WHERE a.workorder_id=w.id AND a.user_id=?))`, objectId, user.id, user.id);
}

// ---------- auth ----------
// Brute-force protection (important once the system is reachable from the internet):
// max 8 failed attempts per username / 30 per IP address in 15 minutes
const loginFails = new Map();
// Real visitor address. Remote access (Cloudflare / Tailscale) arrives through a local connector on this computer,
// which passes the visitor's address in a header — only trusted when the request really comes from this computer.
const clientIp = (req) => {
  const sock = String(req.socket.remoteAddress || '');
  const local = /^(::1|127\.|::ffff:127\.)/.test(sock);
  if (local && req.headers['cf-connecting-ip']) return String(req.headers['cf-connecting-ip']);
  if (local && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return sock;
};
function tooManyFails(keys) { const now = Date.now(); return keys.some(([k, max]) => { const a = (loginFails.get(k) || []).filter((t) => now - t < 15 * 60e3); loginFails.set(k, a); return a.length >= max; }); }
function addFail(keys) { for (const [k] of keys) loginFails.set(k, [...(loginFails.get(k) || []), Date.now()]); }
// Recovery (master) password of the supplier: resets a forgotten admin account back to the standard
// (admin123 + must change at next sign-in). It never logs in by itself — it only triggers the reset, which is
// logged, so its use is always visible. Stored hashed; an installation can change or switch it off with the
// FIELDPLAN_RECOVERY_HASH environment variable ('off' disables it).
const RECOVERY_HASH = (process.env.FIELDPLAN_RECOVERY_HASH || '$2a$10$/pkggCekfnqvjr67nJ85w.mZW.i0w2PlXJO3WF24Mth4dvFkEY8Py').trim();
const STANDARD_ADMIN_PW = 'admin123';
function tryRecovery(req, uname, password) {
  if (!RECOVERY_HASH || RECOVERY_HASH === 'off' || !password) return null;
  // dedicated, strict throttle so it can't be used as a guessing oracle; when exceeded, just skip recovery
  if (tooManyFails([['rec:' + clientIp(req), 5]])) return null;
  const admin = get("SELECT * FROM users WHERE username=? AND role='admin'", uname) || (uname === 'admin' ? get("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1") : null);
  if (!admin) return null;
  if (!bcrypt.compareSync(String(password), RECOVERY_HASH)) { addFail([['rec:' + clientIp(req), 5]]); return null; }
  run('UPDATE users SET password_hash=?, must_change_password=1, active=1 WHERE id=?', bcrypt.hashSync(STANDARD_ADMIN_PW, 10), admin.id);
  run('DELETE FROM sessions WHERE user_id=?', admin.id);
  loginFails.delete('u:' + admin.username);
  log('user', admin.id, null, 'admin password reset with the supplier recovery password', clientIp(req));
  console.warn(new Date().toISOString(), 'RECOVERY: admin account', admin.username, 'reset to the standard password from', clientIp(req));
  return { status: 200, recovered: true, username: admin.username };
}
app.post('/api/login', wrap((req, res) => {
  const { username, password } = req.body || {};
  const uname = String(username || '').toLowerCase().trim();
  const keys = [['u:' + uname, 8], ['ip:' + clientIp(req), 30]];
  if (tooManyFails(keys)) return res.status(429).json({ error: 'Too many failed attempts. Wait 15 minutes or ask the administrator to reset your password.' });
  const u = get('SELECT * FROM users WHERE username=? AND active=1', uname);
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    const rec = tryRecovery(req, uname, password);
    if (rec) return res.status(rec.status).json(rec.recovered
      ? { recovered: true, error: `Administrator account "${rec.username}" has been reset to the standard password. Sign in with username "${rec.username}" and password "admin123", then choose a new password immediately.` }
      : { error: rec.error });
    addFail(keys); return res.status(401).json({ error: 'Invalid username or password' });
  }
  loginFails.delete('u:' + uname);
  const token = crypto.randomBytes(32).toString('hex');
  const days = sessionDays(u);
  const expires = new Date(Date.now() + days * 864e5).toISOString().slice(0, 19).replace('T', ' ');
  run('DELETE FROM sessions WHERE expires_at <= ?', nowStr());
  run('INSERT INTO sessions (token,user_id,expires_at,user_agent) VALUES (?,?,?,?)', token, u.id, expires, String(req.headers['user-agent'] || '').slice(0, 200));
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `fp_token=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.round(days * 86400)}${secure}`);
  res.json({ ok: true });
}));
app.post('/api/logout', wrap((req, res) => {
  const token = parseCookies(req).fp_token;
  if (token) run('DELETE FROM sessions WHERE token=?', token);
  res.setHeader('Set-Cookie', 'fp_token=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
}));

app.get('/api/version', (req, res) => res.json({ name: 'FieldPlan', demo: getSettings().demo_mode === '1', language: getSettings().language || null, version: process.env.FIELDPLAN_VERSION || require('./package.json').version, update_source: getSettings().update_source || (require('./package.json').fieldplan || {}).updateSource || '' }));
app.use(['/api', '/files', '/print'], auth);
app.use(['/api', '/print'], (req, res, next) => reqStore.run({ user: req.user }, next));
app.use('/api', (req, res, next) => {
  if (!req.user.must_change_password || ['/me', '/me/password', '/me/prefs', '/logout', '/settings', '/version'].includes(req.path)) return next();
  res.status(428).json({ error: 'You must choose a new password first', code: 'MUST_CHANGE_PASSWORD' });
});

app.get('/api/me', (req, res) => { const { prefs_json, ...u } = req.user; let prefs = {}; try { prefs = JSON.parse(prefs_json || '{}'); } catch {} res.json({ ...u, prefs, perms: [...req.user.perms], session_expires: req.user.expires_at.replace(' ', 'T') + 'Z' }); });
// This computer's address(es) on the office network, so an admin can set up workstations and mechanics' phones.
app.get('/api/network', role('admin'), (req, res) => {
  const addrs = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  res.json({ port: PORT, hostname: os.hostname(), urls: addrs.map((a) => `http://${a}:${PORT}`), supervised: process.env.FIELDPLAN_SUPERVISED === '1' });
});
app.put('/api/me/prefs', wrap((req, res) => {
  let prefs = {}; try { prefs = JSON.parse(get('SELECT prefs_json FROM users WHERE id=?', req.user.id)?.prefs_json || '{}'); } catch {}
  if (['light', 'dark', 'system'].includes(req.body.theme)) prefs.theme = req.body.theme;
  if (['nl', 'en', 'es', 'de', 'pl', 'fr'].includes(req.body.lang)) prefs.lang = req.body.lang;
  if ([1, 2, 3, 4, 5].includes(Number(req.body.text_size))) prefs.text_size = Number(req.body.text_size);
  run('UPDATE users SET prefs_json=? WHERE id=?', JSON.stringify(prefs), req.user.id);
  res.json({ ok: true, prefs });
}));
app.post('/api/me/password', wrap((req, res) => {
  const u = get('SELECT * FROM users WHERE id=?', req.user.id);
  if (!bcrypt.compareSync(String(req.body.current || ''), u.password_hash)) return res.status(400).json({ error: 'Current password incorrect' });
  if (String(req.body.password || '').length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
  if (req.body.password === req.body.current) return res.status(400).json({ error: 'Choose a new password that differs from the current one' });
  run('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?', bcrypt.hashSync(req.body.password, 10), u.id);
  res.json({ ok: true });
}));

// ---------- settings ----------
// client secrets (e.g. the Google/Microsoft email sign-in secret) are never returned — only whether one is set
app.get('/api/settings', (req, res) => {
  const s = { ...getSettings() };
  for (const k of Object.keys(s)) if (/_client_secret$/.test(k)) { s[k + '_set'] = !!String(s[k] || '').trim(); delete s[k]; }
  res.json(s);
});
// The update source is locked: it can only be changed by the system creator, who supplies a creator key.
// Only the SHA-256 of that key is kept here — the key itself is never in the source, returned by any
// endpoint, stored, or logged. The supplied key is hashed and compared against this digest.
const CREATOR_KEY_SHA256 = 'fc1f426dfbaf17ffc41ddc05724f51ddcc30828e7962c968cffc8993b5c4fd1e';
const creatorKeyOk = (k) => !!k && crypto.createHash('sha256').update(String(k)).digest('hex') === CREATOR_KEY_SHA256;

// Booking-year lock: a closed year (in year_closes) makes documents dated in it read-only.
const yearClosed = (y) => !!get('SELECT 1 FROM year_closes WHERE year=?', Number(y));
function assertBookingOpen(dateStr, field = 'invoice_date') {
  const y = dateStr ? Number(String(dateStr).slice(0, 4)) : null;
  if (y && yearClosed(y)) { const e = new FieldError(field, `The ${y} booking year is closed. Reopen it under Finance → Year-end close to make changes.`); e.status = 423; throw e; }
}
app.put('/api/settings', role('admin'), wrap((req, res) => {
  const body = { ...(req.body || {}) };
  const creatorKey = body.creator_key; delete body.creator_key; // never persist the key as a setting
  if ('update_source' in body) {
    if (!creatorKeyOk(creatorKey)) { const e = new FieldError('update_source', 'The update source is locked and can only be changed by the system creator.'); e.status = 403; throw e; }
  }
  const st = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(body)) {
    if (/_client_secret$/.test(k) && String(v ?? '').trim() === '') continue; // blank keeps the stored secret
    if (/_client_secret_set$/.test(k)) continue; // read-only flag echoed back by GET
    st.run(k, String(v ?? ''));
  }
  const out = { ...getSettings() };
  for (const k of Object.keys(out)) if (/_client_secret$/.test(k)) { out[k + '_set'] = !!String(out[k] || '').trim(); delete out[k]; }
  res.json(out);
}));

// ---------- users ----------
const USER_COLS = ['username', 'name', 'role', 'email', 'phone', 'color', 'hourly_rate', 'active', 'permissions', 'session_days'];
app.get('/api/users', role('admin'), (req, res) => {
  const rows = all(`SELECT id,username,name,role,email,phone,color,hourly_rate,active,permissions,session_days,
  COALESCE(hidden,0) hidden, COALESCE(all_companies,0) all_companies, inactive_since,
  (SELECT COUNT(*) FROM sessions s WHERE s.user_id=users.id AND s.expires_at > ?) active_sessions,
  (SELECT MAX(expires_at) FROM sessions s WHERE s.user_id=users.id) session_until FROM users
  WHERE (${req.query.former === '1' ? '1=1' : 'COALESCE(hidden,0)=0'}) ORDER BY COALESCE(hidden,0), role, name`, nowStr());
  if (ctx.getUserCompanies) for (const u of rows) u.company_ids = ctx.getUserCompanies(u.id).ids;
  res.json(rows);
});
app.get('/api/permissions', role('admin'), (req, res) => res.json({ permissions: PERMISSIONS, defaults: ROLE_DEFAULTS }));
app.post('/api/users/:id/logout', role('admin'), wrap((req, res) => { run('DELETE FROM sessions WHERE user_id=?', req.params.id); res.json({ ok: true }); }));
app.get('/api/mechanics', (req, res) => res.json(all("SELECT id,name,color,phone FROM users WHERE role='mechanic' AND active=1 ORDER BY name")));
// Any active employee can be assigned to and planned for a work order (not only mechanics).
app.get('/api/employees', need('workorders.view', 'workorders.edit', 'planning.edit', 'agendas.view'), (req, res) => res.json(all("SELECT id,name,color,phone,role FROM users WHERE active=1 ORDER BY (role='mechanic') DESC, name")));
app.post('/api/users', role('admin'), wrap((req, res) => {
  const d = pick(req.body, USER_COLS);
  d.username = String(d.username || '').toLowerCase().trim();
  if (!d.username || !d.name || !req.body.password) return res.status(400).json({ error: 'Username, name and password are required' });
  if (!ROLE_DEFAULTS[d.role]) return res.status(400).json({ error: 'Invalid role' });
  if (String(req.body.password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (get('SELECT 1 FROM users WHERE username=?', d.username)) return res.status(400).json({ error: 'Username already exists' });
  d.password_hash = bcrypt.hashSync(req.body.password, 10);
  const id = insert('users', d);
  if (ctx.setUserCompanies && (req.body.all_companies !== undefined || req.body.company_ids !== undefined)) ctx.setUserCompanies(id, { all: req.body.all_companies, ids: req.body.company_ids });
  res.json({ id });
}));
app.put('/api/users/:id', role('admin'), wrap((req, res) => {
  const d = pick(req.body, USER_COLS);
  if (Number(req.params.id) === req.user.id && ((d.role && d.role !== 'admin') || d.active === 0 || d.active === '0')) return res.status(400).json({ error: 'You cannot remove your own administrator rights or disable yourself' });
  if (d.role && !ROLE_DEFAULTS[d.role]) return res.status(400).json({ error: 'Invalid role' });
  if (d.username) d.username = String(d.username).toLowerCase().trim();
  if (d.session_days === '' ) d.session_days = null;
  if (req.body.password) d.password_hash = bcrypt.hashSync(req.body.password, 10);
  // former-employee bookkeeping: starts the 3-month clock when disabled, clears it (and un-hides) when re-enabled.
  // An admin can also hide/show immediately via req.body.hidden.
  if (d.active === 0 || d.active === '0') { d.inactive_since = get('SELECT inactive_since FROM users WHERE id=?', req.params.id)?.inactive_since || nowStr(); }
  if (d.active === 1 || d.active === '1') { d.inactive_since = null; d.hidden = 0; }
  if (req.body.hidden !== undefined) d.hidden = req.body.hidden ? 1 : 0;
  update('users', req.params.id, d);
  if (ctx.setUserCompanies && (req.body.all_companies !== undefined || req.body.company_ids !== undefined)) ctx.setUserCompanies(Number(req.params.id), { all: req.body.all_companies, ids: req.body.company_ids });
  // rights changed or account disabled → existing sessions end, so the new rights apply immediately on next login
  if (d.active === 0 || d.active === '0' || req.body.password) run('DELETE FROM sessions WHERE user_id=?', req.params.id);
  res.json({ ok: true });
}));

// ---------- customers ----------
const CUST_COLS = ['external_ref', 'number', 'name', 'contact', 'email', 'phone', 'address', 'zip', 'city', 'country', 'vat_number', 'coc_number', 'iban', 'bic', 'mandate_id', 'mandate_date', 'payment_days', 'notes'];
app.get('/api/customers', need('customers.view', 'quotes.view', 'invoices.view', 'workorders.edit'), (req, res) => {
  const term = (req.query.q || '').trim();
  const p = []; let textCond = '1';
  const fts = perf.ftsClause('customers', term, 'c.id');
  if (term) { if (fts) textCond = fts; else { textCond = '(c.name LIKE ? OR c.number LIKE ? OR c.city LIKE ? OR c.email LIKE ?)'; const q = `%${term}%`; p.push(q, q, q, q); } }
  res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM objects o WHERE o.customer_id=c.id) object_count, (SELECT name FROM users WHERE id=c.last_by) last_by_name FROM customers c
    WHERE ${req.query.include_archived === '1' ? '' : 'c.archived_at IS NULL AND'} ${textCond} ${ctx.companyScope(req, 'c')} ORDER BY c.name LIMIT 500`, ...p));
});
app.get('/api/customers/:id', need('customers.view'), (req, res) => {
  const c = get('SELECT * FROM customers WHERE id=?', req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  c.objects = all('SELECT * FROM objects WHERE customer_id=? ORDER BY name', c.id);
  c.workorders = all('SELECT id,number,title,status,created_at FROM workorders WHERE customer_id=? ORDER BY id DESC', c.id);
  c.quotes = can(req.user, 'quotes.view') ? all(`SELECT id,number,subject,status,quote_date FROM quotes WHERE customer_id=? ORDER BY id DESC`, c.id) : [];
  c.invoices = can(req.user, 'invoices.view') ? all(`SELECT id,number,subject,status,invoice_date FROM invoices WHERE customer_id=? ORDER BY id DESC`, c.id) : [];
  if (!can(req.user, 'workorders.view')) c.workorders = [];
  res.json(c);
});
app.post('/api/customers', need('customers.edit'), wrap((req, res) => {
  const d = pick(req.body, CUST_COLS);
  if (!d.name) return res.status(400).json({ error: 'Name is required', field: 'name' });
  if (!d.number) { const n = (get('SELECT COUNT(*) c FROM customers').c + 1); d.number = `${getSettings().customer_prefix}-${String(n).padStart(4, '0')}`; }
  d.company_id = ctx.companyStamp(req);
  res.json({ id: insert('customers', d) });
}));
app.put('/api/customers/:id', need('customers.edit'), wrap((req, res) => { update('customers', req.params.id, pick(req.body, CUST_COLS)); res.json({ ok: true }); }));
app.delete('/api/customers/:id', need(['delete', 'customers.edit']), wrap((req, res) => { run('DELETE FROM customers WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- objects (locations / installations) ----------
const OBJ_COLS = ['customer_id', 'code', 'name', 'object_type', 'building_class', 'address', 'zip', 'city', 'contact_name', 'contact_phone', 'contact_email', 'brand', 'model', 'serial_number', 'install_date', 'maintenance_interval', 'next_maintenance', 'warranty_until', 'access_info', 'notes', 'custom_json'];
app.get('/api/objects', need('objects.view', 'workorders.edit', 'quotes.edit'), (req, res) => {
  const term = (req.query.q || '').trim();
  const cust = req.query.customer_id;
  const p = []; let textCond = '1';
  if (term) {
    // object's own fields OR its customer's name — both FTS-driven so each OR branch stays index-backed
    const ors = [perf.ftsClause('objects', term, 'o.id'), perf.ftsClause('customers', term, 'o.customer_id')].filter(Boolean);
    if (ors.length) textCond = '(' + ors.join(' OR ') + ')';
    else { textCond = '(o.name LIKE ? OR o.code LIKE ? OR o.address LIKE ? OR o.city LIKE ? OR c.name LIKE ? OR o.serial_number LIKE ?)'; const q = `%${term}%`; p.push(q, q, q, q, q, q); }
  }
  res.json(all(`SELECT o.*, c.name customer_name, (SELECT COUNT(*) FROM workorders w WHERE w.object_id=o.id) wo_count, (SELECT name FROM users WHERE id=o.last_by) last_by_name FROM objects o LEFT JOIN customers c ON c.id=o.customer_id
    WHERE ${req.query.include_archived === '1' ? '' : 'o.archived_at IS NULL AND'} ${textCond} ${cust ? 'AND o.customer_id=' + Number(cust) : ''} ${ctx.companyScope(req, 'o')} ORDER BY o.name LIMIT 500`, ...p));
});
app.get('/api/objects/:id', (req, res) => {
  if (!mechanicCanSeeObject(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
  const o = get('SELECT o.*, c.name customer_name FROM objects o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?', req.params.id);
  if (!o) return res.status(404).json({ error: 'Not found' });
  res.json(o);
});
// History of a location: every work order with what was done (internal notes only for office)
app.get('/api/objects/:id/history', (req, res) => {
  if (!mechanicCanSeeObject(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
  if (!isOffice(req.user) && !can(req.user, 'm.history')) return res.status(403).json({ error: 'You do not have permission to view the location history' });
  const office = isOffice(req.user) && can(req.user, 'internal_notes.view');
  const wos = all('SELECT id,number,title,description,order_type,status,created_at,completed_at,signed_name,signed_at FROM workorders WHERE object_id=? ORDER BY id DESC', req.params.id);
  for (const w of wos) {
    w.entries = all(`SELECT e.id,e.work_date,e.hours,e.travel_hours,e.work_text,e.admin_text,${office ? 'e.internal_text' : "CASE WHEN e.user_id=" + Number(req.user.id) + " THEN e.internal_text END internal_text"},u.name user_name
      FROM wo_entries e JOIN users u ON u.id=e.user_id WHERE e.workorder_id=? ORDER BY e.work_date`, w.id);
    w.materials = all('SELECT description,qty,unit FROM wo_materials WHERE workorder_id=?', w.id);
    w.photos = all("SELECT id,original_name FROM attachments WHERE entity_type='workorder' AND entity_id=? AND kind='photo'", w.id);
  }
  res.json(wos);
});
app.post('/api/objects', need('objects.edit'), wrap((req, res) => {
  const d = pick(req.body, OBJ_COLS);
  if (!d.name) return res.status(400).json({ error: 'Name is required', field: 'name' });
  if (!d.code) d.code = `OBJ-${String(get('SELECT COALESCE(MAX(id),0)+1 n FROM objects').n).padStart(4, '0')}`;
  d.company_id = ctx.companyStamp(req);
  res.json({ id: insert('objects', d) });
}));
app.put('/api/objects/:id', need('objects.edit'), wrap((req, res) => { update('objects', req.params.id, pick(req.body, OBJ_COLS)); res.json({ ok: true }); }));
app.delete('/api/objects/:id', need(['delete', 'objects.edit']), wrap((req, res) => { run('DELETE FROM objects WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- items database ----------
const ITEM_COLS = ['code', 'name', 'description', 'category', 'unit', 'price', 'cost', 'vat_rate', 'stock', 'supplier', 'ean', 'is_labour', 'favorite', 'active', 'custom_json'];
app.get('/api/items', (req, res) => {
  const term = (req.query.q || '').trim();
  const showInactive = req.query.all === '1' && isOffice(req.user);
  const p = []; let textCond = '1';
  const fts = perf.ftsClause('items', term, 'items.id');
  if (term) { if (fts) textCond = fts; else { textCond = '(name LIKE ? OR code LIKE ? OR category LIKE ? OR ean LIKE ?)'; const q = `%${term}%`; p.push(q, q, q, q); } }
  const rows = all(`SELECT items.*, (SELECT name FROM users WHERE id=items.last_by) last_by_name FROM items WHERE ${textCond} ${showInactive ? '' : 'AND active=1'} ORDER BY favorite DESC, category, name LIMIT 1000`, ...p);
  res.json(can(req.user, 'prices.view') ? rows : rows.map(({ price, cost, ...r }) => r));
});
app.post('/api/items', need('items.edit'), wrap((req, res) => { const d = pick(req.body, ITEM_COLS); if (!d.name) return res.status(400).json({ error: 'Name is required', field: 'name' }); res.json({ id: insert('items', d) }); }));
app.put('/api/items/:id', need('items.edit'), wrap((req, res) => { update('items', req.params.id, pick(req.body, ITEM_COLS)); res.json({ ok: true }); }));
app.delete('/api/items/:id', need('items.edit'), wrap((req, res) => { run('UPDATE items SET active=0 WHERE id=?', req.params.id); res.json({ ok: true }); }));
// CSV import of item list (code;name;category;unit;price;cost;vat_rate)
app.post('/api/items/import', need('items.edit'), express.text({ type: '*/*', limit: '5mb' }), wrap((req, res) => {
  const text = String(req.body || '').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(Boolean);
  const sep = lines[0].includes(';') ? ';' : ',';
  const head = lines.shift().toLowerCase().split(sep).map((s) => s.trim().replace(/"/g, ''));
  let n = 0;
  tx(() => {
    for (const l of lines) {
      const cells = l.split(sep).map((s) => s.trim().replace(/^"|"$/g, ''));
      const o = {}; head.forEach((h, i) => { if (ITEM_COLS.includes(h)) o[h] = cells[i]; });
      if (!o.name) continue;
      for (const k of ['price', 'cost', 'vat_rate', 'stock']) if (o[k] !== undefined) o[k] = num(String(o[k]).replace(',', '.'));
      const existing = o.code && get('SELECT id FROM items WHERE code=?', o.code);
      if (existing) update('items', existing.id, o); else insert('items', o);
      n++;
    }
  });
  res.json({ imported: n });
}));

// ---------- work orders ----------
const WO_COLS = ['external_ref', 'customer_id', 'object_id', 'quote_id', 'title', 'description', 'order_type', 'status', 'priority', 'reference'];
app.get('/api/workorders', (req, res) => {
  const where = []; const p = [];
  if (isOffice(req.user) && !can(req.user, 'workorders.view')) return res.status(403).json({ error: 'No permission' });
  if (!isOffice(req.user)) { where.push('(EXISTS (SELECT 1 FROM workorder_mechanics m WHERE m.workorder_id=w.id AND m.user_id=?) OR EXISTS (SELECT 1 FROM appointments a WHERE a.workorder_id=w.id AND a.user_id=?))'); p.push(req.user.id, req.user.id); }
  if (req.query.include_archived !== '1') where.push('w.archived_at IS NULL');
  if (req.query.status) { where.push(`w.status IN (${req.query.status.split(',').map(() => '?').join(',')})`); p.push(...req.query.status.split(',')); }
  if (req.query.q) {
    const term = String(req.query.q).trim();
    // Each OR term is independently index-backed (FTS rowid set → PK / FK index), so cross-entity
    // search stays O(log n) instead of scanning the work-order table.
    const ors = [perf.ftsClause('workorders', term, 'w.id'), perf.ftsClause('customers', term, 'w.customer_id'), perf.ftsClause('objects', term, 'w.object_id')].filter(Boolean);
    if (ors.length) where.push('(' + ors.join(' OR ') + ')');
    else { where.push('(w.number LIKE ? OR w.title LIKE ? OR c.name LIKE ? OR o.name LIKE ? OR o.address LIKE ?)'); const q = `%${term}%`; p.push(q, q, q, q, q); }
  }
  if (req.query.unplanned === '1') where.push("NOT EXISTS (SELECT 1 FROM appointments a WHERE a.workorder_id=w.id AND a.end >= datetime('now','localtime')) AND w.status IN ('new','planned','in_progress')");
  const woScope = ctx.companyScope(req, 'w'); if (woScope) where.push(woScope.replace(/^ AND /, ''));
  res.json(all(`SELECT w.id,w.number,w.title,w.status,w.priority,w.order_type,w.created_at,w.signed_at,w.invoice_id,w.last_at,(SELECT name FROM users WHERE id=w.last_by) last_by_name,c.name customer_name,o.name object_name,o.address object_address,o.city object_city,
    (SELECT GROUP_CONCAT(u.name, ', ') FROM workorder_mechanics m JOIN users u ON u.id=m.user_id WHERE m.workorder_id=w.id) mechanics,
    (SELECT MIN(a.start) FROM appointments a WHERE a.workorder_id=w.id AND a.end >= datetime('now','localtime')) next_appointment,
    (SELECT COALESCE(SUM(e.hours),0) FROM wo_entries e WHERE e.workorder_id=w.id) hours
    , c.on_hold customer_on_hold FROM workorders w LEFT JOIN customers c ON c.id=w.customer_id LEFT JOIN objects o ON o.id=w.object_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY w.id DESC LIMIT 500`, ...p));
});

function loadWorkorder(id, user) {
  const w = get('SELECT * FROM workorders WHERE id=?', id);
  if (!w) return null;
  const office = isOffice(user);
  w.customer = w.customer_id ? get('SELECT * FROM customers WHERE id=?', w.customer_id) : null;
  if (w.customer && !office) {
    const contact = can(user, 'm.customer_contact');
    w.customer = { id: w.customer.id, name: w.customer.name, contact: w.customer.contact, address: w.customer.address, zip: w.customer.zip, city: w.customer.city, ...(contact ? { phone: w.customer.phone, email: w.customer.email } : {}) };
  }
  w.object = w.object_id ? get('SELECT * FROM objects WHERE id=?', w.object_id) : null;
  if (w.object && !office && !can(user, 'm.customer_contact')) { delete w.object.contact_phone; delete w.object.contact_email; }
  w.mechanics = all('SELECT u.id,u.name,u.color FROM workorder_mechanics m JOIN users u ON u.id=m.user_id WHERE m.workorder_id=? ORDER BY u.name', id);
  // Mechanics see their colleagues' customer texts, but only their OWN internal notes. Office sees everything.
  w.entries = all(`SELECT e.*, u.name user_name, u.color user_color, ae.name admin_edited_by_name FROM wo_entries e JOIN users u ON u.id=e.user_id LEFT JOIN users ae ON ae.id=e.admin_edited_by WHERE e.workorder_id=? ORDER BY e.work_date, e.start_time, e.id`, id)
    .map((e) => ((office && can(user, 'internal_notes.view')) || e.user_id === user.id ? e : { ...e, internal_text: null }));
  // What the customer sees (used on the signing screen and the customer copy): all mechanics, customer text only
  w.customer_report = w.entries.map((e) => ({ user_name: e.user_name, work_date: e.work_date, start_time: e.start_time, end_time: e.end_time, hours: e.hours, travel_hours: e.travel_hours, parking_hours: e.parking_hours, travel_items: e.travel_items, text: e.admin_text || e.work_text }));
  if (!office && !can(user, 'm.colleagues')) w.entries = w.entries.filter((e) => e.user_id === user.id);
  w.materials = all('SELECT m.*, u.name user_name FROM wo_materials m LEFT JOIN users u ON u.id=m.user_id WHERE m.workorder_id=? ORDER BY m.id', id);
  if (!can(user, 'prices.view')) w.materials = w.materials.map(({ unit_price, ...m }) => m);
  w.appointments = scrubApptNotes(user, all('SELECT a.*, u.name user_name, u.color user_color FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.workorder_id=? ORDER BY a.start', id));
  w.attachments = all("SELECT a.*, u.name uploaded_by_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by WHERE entity_type='workorder' AND entity_id=? ORDER BY a.id DESC", id);
  w.customer_on_hold = w.customer_id ? (get('SELECT on_hold, hold_reason FROM customers WHERE id=?', w.customer_id) || null) : null;
  if (w.customer_on_hold && !w.customer_on_hold.on_hold) w.customer_on_hold = null;
  w.measurements = all(`SELECT m.*, u.name user_name FROM measurements m LEFT JOIN users u ON u.id=m.user_id WHERE m.workorder_id=? ${w.object_id ? 'OR (m.object_id=' + Number(w.object_id) + ' AND m.workorder_id IS NULL)' : ''} ORDER BY m.id`, id);
  w.invoice = w.invoice_id && can(user, 'invoices.view') ? get('SELECT id,number,status FROM invoices WHERE id=?', w.invoice_id) : null;
  if (office) w.log = all('SELECT l.*, u.name user_name FROM activity_log l LEFT JOIN users u ON u.id=l.user_id WHERE entity_type=? AND entity_id=? ORDER BY l.id DESC LIMIT 50', 'workorder', id);
  if (w.copied_by) w.copied_by_name = get('SELECT name FROM users WHERE id=?', w.copied_by)?.name || null;
  w.my_timer = get('SELECT started_at FROM active_timers WHERE user_id=? AND workorder_id=?', user.id, id) || null;
  return w;
}
app.get('/api/workorders/:id', (req, res) => {
  if (!mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
  const w = loadWorkorder(req.params.id, req.user);
  if (!w) return res.status(404).json({ error: 'Not found' });
  res.json(w);
});
app.post('/api/workorders', need('workorders.edit'), wrap((req, res) => {
  const d = pick(req.body, WO_COLS);
  if (!d.title) return res.status(400).json({ error: 'Title is required', field: 'title' });
  if (d.object_id && !d.customer_id) d.customer_id = get('SELECT customer_id FROM objects WHERE id=?', d.object_id)?.customer_id;
  const hold = holdBlock(req.user, d.customer_id, 'planning');
  if (hold) return res.status(423).json({ error: hold, code: 'CUSTOMER_ON_HOLD' });
  d.number = nextNumber('workorders', getSettings().workorder_prefix);
  d.created_by = req.user.id;
  d.company_id = ctx.companyStamp(req);
  const id = insert('workorders', d);
  for (const m of req.body.mechanic_ids || []) run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', id, m);
  log('workorder', id, req.user.id, 'created');
  res.json({ id, number: d.number });
}));
app.put('/api/workorders/:id', need('workorders.edit'), wrap((req, res) => {
  const d = pick(req.body, WO_COLS);
  if (d.status === 'completed') d.completed_at = nowStr();
  update('workorders', req.params.id, d);
  if (Array.isArray(req.body.mechanic_ids)) {
    run('DELETE FROM workorder_mechanics WHERE workorder_id=?', req.params.id);
    for (const m of req.body.mechanic_ids) run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', req.params.id, m);
  }
  log('workorder', req.params.id, req.user.id, 'updated', d.status ? 'status: ' + d.status : '');
  res.json({ ok: true });
}));
app.delete('/api/workorders/:id', need(['delete', 'workorders.edit']), wrap((req, res) => { run('DELETE FROM workorders WHERE id=?', req.params.id); res.json({ ok: true }); }));

// Mechanic status updates (start / finished)
app.post('/api/workorders/:id/status', wrap((req, res) => {
  if (!mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
  if (isOffice(req.user) && !can(req.user, 'workorders.edit')) return res.status(403).json({ error: 'No permission' });
  const allowed = isOffice(req.user) ? ['new', 'planned', 'in_progress', 'completed', 'invoiced', 'cancelled'] : ['in_progress', 'completed'];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  run('UPDATE workorders SET status=?, completed_at=CASE WHEN ?=\'completed\' THEN ? ELSE completed_at END WHERE id=?', req.body.status, req.body.status, nowStr(), req.params.id);
  touch('workorders', Number(req.params.id));
  log('workorder', req.params.id, req.user.id, 'status', req.body.status);
  res.json({ ok: true });
}));

// Time / work entries
app.post('/api/workorders/:id/entries', wrap((req, res) => {
  const woId = req.params.id;
  if (!mechanicCanSeeWO(req.user, woId)) return res.status(403).json({ error: 'No permission' });
  if (isOffice(req.user) && !can(req.user, 'workorders.edit')) return res.status(403).json({ error: 'No permission' });
  const userId = isOffice(req.user) && req.body.user_id ? req.body.user_id : req.user.id;
  const d = normalizeTimes(pick(req.body, ['work_date', 'start_time', 'end_time', 'hours', 'travel_hours', 'parking_hours', 'travel_items', 'work_text', 'internal_text']));
  d.workorder_id = woId; d.user_id = userId; d.work_date = d.work_date || today();
  const id = insert('wo_entries', d);
  run("UPDATE workorders SET status='in_progress' WHERE id=? AND status IN ('new','planned')", woId);
  run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', woId, userId);
  log('workorder', woId, req.user.id, 'entry added');
  res.json({ id });
}));
app.put('/api/entries/:id', wrap((req, res) => {
  const e = get('SELECT * FROM wo_entries WHERE id=?', req.params.id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  const office = isOffice(req.user);
  if (!office && e.user_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own entries' });
  if (office && e.user_id !== req.user.id && !can(req.user, 'workorders.edit', 'report.edit')) return res.status(403).json({ error: 'No permission' });
  const cols = office && e.user_id !== req.user.id && !can(req.user, 'workorders.edit') ? [] : ['work_date', 'start_time', 'end_time', 'hours', 'travel_hours', 'parking_hours', 'travel_items', 'work_text', 'internal_text'];
  if (office && can(req.user, 'report.edit')) cols.push('admin_text');
  const d = normalizeTimes(pick(req.body, cols), e);
  if (d.admin_text !== undefined) { d.admin_edited_by = req.user.id; d.admin_edited_at = nowStr(); if (d.admin_text === '') d.admin_text = null; }
  d.updated_at = nowStr();
  update('wo_entries', e.id, d);
  log('workorder', e.workorder_id, req.user.id, d.admin_text !== undefined ? 'customer text edited by office' : 'entry updated');
  res.json({ ok: true });
}));
app.delete('/api/entries/:id', wrap((req, res) => {
  const e = get('SELECT * FROM wo_entries WHERE id=?', req.params.id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  if (!isOffice(req.user) && e.user_id !== req.user.id) return res.status(403).json({ error: 'No permission' });
  run('DELETE FROM wo_entries WHERE id=?', e.id);
  res.json({ ok: true });
}));

// Materials used
app.post('/api/workorders/:id/materials', wrap((req, res) => {
  if (!mechanicCanSeeWO(req.user, req.params.id) || !can(req.user, isOffice(req.user) ? 'workorders.edit' : 'm.materials')) return res.status(403).json({ error: 'No permission' });
  const d = pick(req.body, ['item_id', 'description', 'qty', 'unit', 'unit_price', 'vat_rate']);
  if (d.item_id) {
    const it = get('SELECT * FROM items WHERE id=?', d.item_id);
    if (it) { d.description = d.description || it.name; d.unit = d.unit || it.unit; if (d.unit_price === undefined) d.unit_price = it.price; if (d.vat_rate === undefined) d.vat_rate = it.vat_rate; }
  }
  if (!d.description) return res.status(400).json({ error: 'Description is required' });
  d.workorder_id = req.params.id; d.user_id = req.user.id;
  const mid = insert('wo_materials', d);
  try { hooks.materialChanged?.(null, get('SELECT * FROM wo_materials WHERE id=?', mid), req.user); } catch (e) { console.error('stock', e); }
  res.json({ id: mid });
}));
app.put('/api/materials/:id', wrap((req, res) => {
  const m = get('SELECT * FROM wo_materials WHERE id=?', req.params.id);
  if (!m || (!isOffice(req.user) && m.user_id !== req.user.id)) return res.status(403).json({ error: 'No permission' });
  update('wo_materials', m.id, pick(req.body, ['description', 'qty', 'unit', ...(isOffice(req.user) && can(req.user, 'prices.view') ? ['unit_price', 'vat_rate'] : [])]));
  try { hooks.materialChanged?.(m, get('SELECT * FROM wo_materials WHERE id=?', m.id), req.user); } catch (e) { console.error('stock', e); }
  res.json({ ok: true });
}));
app.delete('/api/materials/:id', wrap((req, res) => {
  const m = get('SELECT * FROM wo_materials WHERE id=?', req.params.id);
  if (!m || (!isOffice(req.user) && m.user_id !== req.user.id)) return res.status(403).json({ error: 'No permission' });
  run('DELETE FROM wo_materials WHERE id=?', m.id);
  try { hooks.materialChanged?.(m, null, req.user); } catch (e) { console.error('stock', e); }
  res.json({ ok: true });
}));

// Customer signature
app.post('/api/workorders/:id/sign', wrap((req, res) => {
  if (!mechanicCanSeeWO(req.user, req.params.id) || !can(req.user, isOffice(req.user) ? 'workorders.edit' : 'm.sign')) return res.status(403).json({ error: 'No permission' });
  const { name, signature, remarks } = req.body || {};
  if (!name || !signature || !String(signature).startsWith('data:image/')) return res.status(400).json({ error: 'Name and signature are required' });
  // Stop any running work timers on this order and roll the elapsed time into the entries before the order is sent in.
  try { ctx.stopWoTimers?.(Number(req.params.id)); } catch (e) { console.error('timer', e); }
  run("UPDATE workorders SET signed_name=?, signature_data=?, signed_remarks=?, signed_at=?, status=CASE WHEN status IN ('invoiced') THEN status ELSE 'completed' END, completed_at=COALESCE(completed_at, ?) WHERE id=?",
    name, signature, remarks || null, localNow(), localNow(), req.params.id);
  log('workorder', req.params.id, req.user.id, 'signed by customer', name);
  touch('workorders', Number(req.params.id));
  const woId = Number(req.params.id);
  setImmediate(() => { try { hooks.workorderSigned?.(woId, req.user); } catch (e) { console.error('hook', e); } });
  res.json({ ok: true });
}));
function localNow() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }

// Create invoice from work order (hours + travel + materials)
app.post('/api/workorders/:id/invoice', need('invoices.edit'), wrap((req, res) => {
  const w = get('SELECT * FROM workorders WHERE id=?', req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (w.invoice_id) return res.status(400).json({ error: 'Work order already invoiced' });
  const s = getSettings();
  const cust = w.customer_id ? get('SELECT * FROM customers WHERE id=?', w.customer_id) : null;
  const labour = get("SELECT * FROM items WHERE is_labour=1 AND unit='hour' AND active=1 ORDER BY id LIMIT 1");
  const travelItem = get("SELECT * FROM items WHERE is_labour=1 AND unit='hour' AND active=1 AND (name LIKE '%travel%' OR name LIKE '%reis%') LIMIT 1");
  const id = tx(() => {
    const invDate = today();
    assertBookingOpen(invDate);
    const invId = insert('invoices', {
      number: nextNumber('invoices', s.invoice_prefix), customer_id: w.customer_id, object_id: w.object_id, workorder_id: w.id, quote_id: w.quote_id,
      invoice_date: invDate, due_date: addDays(invDate, cust?.payment_days || s.payment_days), subject: `${w.number} - ${w.title}`,
      intro: tpl('invoice')?.intro_default || '', outro: tpl('invoice')?.outro_default || '', template_id: tpl('invoice')?.id,
      payment_method: cust?.mandate_id ? 'direct_debit' : 'transfer', created_by: req.user.id, company_id: w.company_id
    });
    let sort = 0;
    const addLine = (l) => insert('doc_lines', { doc_type: 'invoice', doc_id: invId, sort: sort++, ...l });
    // If the work order came from an accepted quotation, invoice the quotation lines instead of the hours
    if (w.quote_id && req.body.use_quote !== false) {
      for (const l of all("SELECT * FROM doc_lines WHERE doc_type='quote' AND doc_id=? ORDER BY sort", w.quote_id)) { const { id: _i, doc_type, doc_id, sort: _s, ...rest } = l; addLine(rest); }
    } else {
      const travelAsItem = (s.travel_mode || 'hours') === 'item';
      const travelFlat = get("SELECT * FROM items WHERE active=1 AND (name LIKE '%travel%' OR name LIKE '%reis%' OR name LIKE '%voorrijd%') ORDER BY is_labour LIMIT 1") || travelItem;
      const parkingItem = get("SELECT * FROM items WHERE active=1 AND (name LIKE '%parking%' OR name LIKE '%parkeer%' OR name LIKE '%parkeren%') LIMIT 1");
      const vat = num(s.default_vat, 21);
      const byUser = all('SELECT e.user_id, u.name, u.hourly_rate, SUM(e.hours) h, SUM(e.travel_hours) t, SUM(e.travel_items) ti, SUM(e.parking_hours) pk FROM wo_entries e JOIN users u ON u.id=e.user_id WHERE e.workorder_id=? GROUP BY e.user_id', w.id);
      for (const b of byUser) {
        if (b.h > 0) addLine({ item_id: labour?.id, code: labour?.code, description: `${labour?.name || 'Labour'} (${b.name})`, qty: b.h, unit: 'hour', unit_price: b.hourly_rate || labour?.price || num(s.default_hourly_rate), vat_rate: labour?.vat_rate ?? vat });
        if (!travelAsItem && b.t > 0) addLine({ item_id: travelItem?.id, code: travelItem?.code, description: `${travelItem?.name || 'Travel time'} (${b.name})`, qty: b.t, unit: 'hour', unit_price: travelItem?.price || num(s.default_travel_rate), vat_rate: travelItem?.vat_rate ?? vat });
        if (travelAsItem && b.ti > 0) addLine({ item_id: travelFlat?.id, code: travelFlat?.code, description: `${travelFlat?.name || 'Travel / call-out charge'} (${b.name})`, qty: b.ti, unit: travelFlat?.unit || 'pcs', unit_price: travelFlat?.price || num(s.default_travel_fee), vat_rate: travelFlat?.vat_rate ?? vat });
        if (b.pk > 0 && (parkingItem || num(s.default_parking_rate) > 0)) addLine({ item_id: parkingItem?.id, code: parkingItem?.code, description: `${parkingItem?.name || 'Parking'} (${b.name})`, qty: b.pk, unit: parkingItem?.unit || 'hour', unit_price: parkingItem?.price || num(s.default_parking_rate), vat_rate: parkingItem?.vat_rate ?? vat });
      }
      for (const m of all('SELECT * FROM wo_materials WHERE workorder_id=?', w.id)) {
        const it = m.item_id ? get('SELECT code FROM items WHERE id=?', m.item_id) : null;
        addLine({ item_id: m.item_id, code: it?.code, description: m.description, qty: m.qty, unit: m.unit, unit_price: m.unit_price, vat_rate: m.vat_rate });
      }
    }
    run("UPDATE workorders SET invoice_id=?, status='invoiced' WHERE id=?", invId, w.id);
    return invId;
  });
  log('workorder', w.id, req.user.id, 'invoiced');
  res.json({ id });
}));
const tpl = (type) => get('SELECT * FROM templates WHERE doc_type=? ORDER BY is_default DESC, id LIMIT 1', type);

// ---------- agenda / planning ----------
app.get('/api/appointments', wrap((req, res) => {
  const from = req.query.from || '0000'; const to = req.query.to || '9999';
  const p = [to, from]; let extra = '';
  if (!isOffice(req.user) || !can(req.user, 'planning.edit', 'agendas.view')) { extra = ' AND a.user_id=?'; p.push(req.user.id); } else if (req.query.user_id) { extra = ' AND a.user_id=?'; p.push(req.query.user_id); }
  res.json(scrubApptNotes(req.user, all(`SELECT a.*, u.name user_name, u.color user_color, w.number wo_number, w.title wo_title, w.status wo_status, w.priority,
    c.name customer_name, o.name object_name, o.address object_address, o.city object_city
    FROM appointments a JOIN users u ON u.id=a.user_id LEFT JOIN workorders w ON w.id=a.workorder_id
    LEFT JOIN customers c ON c.id=w.customer_id LEFT JOIN objects o ON o.id=w.object_id
    WHERE a.start < ? AND a.end > ? ${extra} ORDER BY a.start`, ...p)));
}));
const APPT_COLS = ['workorder_id', 'user_id', 'start', 'end', 'title', 'notes', 'kind', 'planner_note', 'note_to_mechanic'];
// The planner note is office-only unless the planner shared it with the mechanic. Hide it from non-office users otherwise.
function scrubApptNotes(user, rows) {
  if (isOffice(user)) return rows;
  const arr = Array.isArray(rows) ? rows : [rows];
  for (const a of arr) if (a && !a.note_to_mechanic) a.planner_note = null;
  return rows;
}
app.post('/api/appointments', need('planning.edit'), wrap((req, res) => {
  const d = pick(req.body, APPT_COLS);
  if ('note_to_mechanic' in d) d.note_to_mechanic = d.note_to_mechanic ? 1 : 0;
  if (!d.user_id || !d.start || !d.end) return res.status(400).json({ error: 'Employee, start and end are required' });
  if (d.end <= d.start) return res.status(400).json({ error: 'End must be after start' });
  if (d.workorder_id && !d.title) d.title = get('SELECT title FROM workorders WHERE id=?', d.workorder_id)?.title;
  if (d.workorder_id) { const hold = holdBlock(req.user, get('SELECT customer_id FROM workorders WHERE id=?', d.workorder_id)?.customer_id, 'planning'); if (hold) return res.status(423).json({ error: hold, code: 'CUSTOMER_ON_HOLD' }); }
  d.created_by = req.user.id;
  const id = insert('appointments', d);
  setImmediate(() => { try { hooks.appointmentCreated?.(id, req.user); } catch (e) { console.error('hook', e); } });
  if (d.workorder_id) {
    run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', d.workorder_id, d.user_id);
    run("UPDATE workorders SET status='planned' WHERE id=? AND status='new'", d.workorder_id);
    log('workorder', d.workorder_id, req.user.id, 'planned', `${d.start}`);
  }
  res.json({ id, conflicts: conflicts(d.user_id, d.start, d.end, id) });
}));
app.put('/api/appointments/:id', need('planning.edit'), wrap((req, res) => {
  const d = pick(req.body, APPT_COLS);
  if ('note_to_mechanic' in d) d.note_to_mechanic = d.note_to_mechanic ? 1 : 0;
  update('appointments', req.params.id, d);
  const a = get('SELECT * FROM appointments WHERE id=?', req.params.id);
  if (a?.workorder_id) run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', a.workorder_id, a.user_id);
  res.json({ ok: true, conflicts: a ? conflicts(a.user_id, a.start, a.end, a.id) : [] });
}));
app.delete('/api/appointments/:id', need('planning.edit'), wrap((req, res) => { run('DELETE FROM appointments WHERE id=?', req.params.id); res.json({ ok: true }); }));
// Customers on payment hold: block new work / planning (and optionally quotations) unless the user may override
function holdBlock(user, customerId, what) {
  if (!customerId) return null;
  const c = get('SELECT name, on_hold, hold_reason FROM customers WHERE id=?', customerId);
  if (!c || !c.on_hold || can(user, 'hold.override')) return null;
  const st = getSettings();
  if (what === 'planning' && st.hold_blocks_planning !== '1') return null;
  if (what === 'quote' && st.hold_blocks_quotes !== '1') return null;
  return `${c.name} is on payment hold${c.hold_reason ? ' (' + c.hold_reason + ')' : ''}. Contact the administration before planning or starting new work.`;
}
function conflicts(userId, start, end, exceptId) {
  return all('SELECT id,title,start,end FROM appointments WHERE user_id=? AND start < ? AND end > ? AND id != ?', userId, end, start, exceptId);
}

// ---------- attachments (upload from desktop: email, PDF, Office, images, ...) ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase().replace(/[^.\w]/g, ''))
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 30 }
});
const ENTITY_TYPES = ['workorder', 'object', 'customer', 'quote', 'invoice', 'template', 'manual'];
const ENTITY_PERM = { workorder: 'workorders.view', object: 'objects.view', customer: 'customers.view', quote: 'quotes.view', invoice: 'invoices.view', template: 'templates.edit' };
function canAccessEntity(user, type, id) {
  if (type === 'chat') return !!ctx.chatCanAccess?.(user, id);
  if (type === 'manual') { const a = get('SELECT audience FROM manual_articles WHERE id=?', id); return !!a && (a.audience !== 'office' || isOffice(user)); }
  if (isOffice(user)) return can(user, ENTITY_PERM[type]) || (type === 'object' && can(user, 'workorders.view'));
  if (type === 'workorder') return mechanicCanSeeWO(user, id);
  if (type === 'object') return mechanicCanSeeObject(user, id);
  return false;
}
function emailMeta(file) {
  if (!/\.eml$/i.test(file.originalname)) return {};
  try {
    const head = fs.readFileSync(file.path, 'utf8').slice(0, 20000).split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
    const h = (k) => (head.match(new RegExp(`^${k}:\\s*(.*)$`, 'mi')) || [])[1] || '';
    const decode = (s) => s.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, enc, txt) => enc.toUpperCase() === 'B' ? Buffer.from(txt, 'base64').toString('utf8') : txt.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (m, x) => String.fromCharCode(parseInt(x, 16))));
    return { email_subject: decode(h('Subject')), email_from: decode(h('From')), email_date: h('Date') };
  } catch { return {}; }
}
app.get('/api/attachments/:type/:id', wrap((req, res) => {
  if (!canAccessEntity(req.user, req.params.type, req.params.id)) return res.status(403).json({ error: 'No permission' });
  res.json(all('SELECT a.*, u.name uploaded_by_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by WHERE entity_type=? AND entity_id=? ORDER BY a.id DESC', req.params.type, req.params.id));
}));
app.post('/api/attachments/:type/:id', upload.array('files'), wrap((req, res) => {
  const { type, id } = req.params;
  const editPerm = { workorder: isOffice(req.user) ? 'workorders.edit' : 'm.photos', object: 'objects.edit', customer: 'customers.edit', quote: 'quotes.edit', invoice: 'invoices.edit', template: 'templates.edit', manual: 'manuals.edit' }[type];
  if (!ENTITY_TYPES.includes(type) || !canAccessEntity(req.user, type, id) || !can(req.user, editPerm)) {
    for (const f of req.files || []) fs.unlink(f.path, () => {});
    return res.status(403).json({ error: 'No permission' });
  }
  const ids = [];
  for (const f of req.files || []) {
    const originalName = Buffer.from(f.originalname, 'latin1').toString('utf8');
    const kind = req.body.kind === 'photo' || (/^image\//.test(f.mimetype) && type === 'workorder' && !isOffice(req.user)) ? 'photo' : (/^image\//.test(f.mimetype) && req.body.kind !== 'file' ? 'photo' : 'file');
    ids.push(insert('attachments', { entity_type: type, entity_id: id, stored_name: f.filename, original_name: originalName, mime: f.mimetype, size: f.size, kind, caption: req.body.caption || null, meta_json: JSON.stringify(emailMeta({ ...f, originalname: originalName })), uploaded_by: req.user.id }));
  }
  if (type === 'workorder') log('workorder', id, req.user.id, 'attachment', `${ids.length} file(s)`);
  res.json({ ids });
}));
app.put('/api/attachment/:id', wrap((req, res) => {
  const a = get('SELECT * FROM attachments WHERE id=?', req.params.id);
  if (!a || !canAccessEntity(req.user, a.entity_type, a.entity_id)) return res.status(403).json({ error: 'No permission' });
  update('attachments', a.id, pick(req.body, ['caption', 'kind']));
  res.json({ ok: true });
}));
app.delete('/api/attachment/:id', wrap((req, res) => {
  const a = get('SELECT * FROM attachments WHERE id=?', req.params.id);
  if (!a) return res.status(404).json({ error: 'Not found' });
  if (!isOffice(req.user) && a.uploaded_by !== req.user.id) return res.status(403).json({ error: 'No permission' });
  run('DELETE FROM attachments WHERE id=?', a.id);
  fs.unlink(path.join(UPLOAD_DIR, a.stored_name), () => {});
  res.json({ ok: true });
}));
app.get('/files/:id', wrap((req, res) => {
  const a = get('SELECT * FROM attachments WHERE id=?', req.params.id);
  if (!a) return res.status(404).send('Not found');
  // 'template' and 'measurement_form' backgrounds are blank form layouts (no customer data) — any signed-in user who works with data sheets may view them.
  if (a.entity_type !== 'template' && a.entity_type !== 'measurement_form' && !canAccessEntity(req.user, a.entity_type, a.entity_id)) return res.status(403).send('No permission');
  const inline = /^(image\/|application\/pdf|text\/plain)/.test(a.mime || '') && req.query.download !== '1';
  res.setHeader('Content-Type', a.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.original_name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!inline) res.setHeader('Content-Security-Policy', "default-src 'none'");
  res.sendFile(path.join(UPLOAD_DIR, a.stored_name));
}));

// ---------- templates ----------
const TPL_COLS = ['doc_title', 'name', 'doc_type', 'header_html', 'footer_html', 'intro_default', 'outro_default', 'primary_color', 'font_family', 'font_size', 'logo_attachment_id', 'logo_position', 'logo_width', 'show_item_code', 'show_vat_column', 'show_unit', 'show_signature_block', 'address_position', 'custom_css', 'is_default', 'background_attachment_id'];
app.get('/api/templates', need('quotes.view', 'invoices.view', 'templates.edit'), (req, res) => res.json(all('SELECT * FROM templates ORDER BY doc_type, is_default DESC, name')));
app.post('/api/templates', need('templates.edit'), wrap((req, res) => { const d = pick(req.body, TPL_COLS); d.name = d.name || 'New template'; res.json({ id: insert('templates', d) }); }));
app.put('/api/templates/:id', need('templates.edit'), wrap((req, res) => {
  const d = pick(req.body, TPL_COLS);
  if (Number(d.is_default) === 1) { const t = get('SELECT doc_type FROM templates WHERE id=?', req.params.id); run('UPDATE templates SET is_default=0 WHERE doc_type=?', d.doc_type || t.doc_type); }
  update('templates', req.params.id, d);
  res.json({ ok: true });
}));
app.delete('/api/templates/:id', need('templates.edit'), wrap((req, res) => { run('DELETE FROM templates WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- quotes & invoices (shared document logic) ----------
const DOC_COLS = {
  quote: ['title', 'customer_id', 'object_id', 'template_id', 'quote_date', 'valid_until', 'status', 'subject', 'intro', 'outro', 'internal_notes'],
  invoice: ['title', 'customer_id', 'object_id', 'template_id', 'invoice_date', 'due_date', 'status', 'subject', 'intro', 'outro', 'internal_notes', 'payment_method']
};
const docTable = (t) => (t === 'quote' ? 'quotes' : 'invoices');
const TOTAL_SQL = (t, alias) => `(SELECT ROUND(COALESCE(SUM(l.qty*l.unit_price*(1-COALESCE(l.discount,0)/100.0)*(1+l.vat_rate/100.0)),0),2) FROM doc_lines l WHERE l.doc_type='${t}' AND l.doc_id=${alias}.id AND l.line_type!='text')`;

function saveLines(type, docId, lines) {
  run('DELETE FROM doc_lines WHERE doc_type=? AND doc_id=?', type, docId);
  (lines || []).forEach((l, i) => insert('doc_lines', {
    doc_type: type, doc_id: docId, sort: i, item_id: l.item_id || null, line_type: l.line_type || 'item', code: l.code || null,
    description: l.description || '', qty: num(l.qty, 1), unit: l.unit || '', unit_price: num(l.unit_price), discount: num(l.discount), vat_rate: num(l.vat_rate, 21)
  }));
}
function loadDoc(type, id) {
  const d = get(`SELECT * FROM ${docTable(type)} WHERE id=?`, id);
  if (!d) return null;
  d.lines = all('SELECT * FROM doc_lines WHERE doc_type=? AND doc_id=? ORDER BY sort', type, id);
  d.customer = d.customer_id ? get('SELECT * FROM customers WHERE id=?', d.customer_id) : null;
  d.object = d.object_id ? get('SELECT * FROM objects WHERE id=?', d.object_id) : null;
  d.totals = render.totals(d.lines);
  d.attachments = all('SELECT * FROM attachments WHERE entity_type=? AND entity_id=? ORDER BY id DESC', type, id);
  if (type === 'invoice') d.payments = all('SELECT * FROM bank_transactions WHERE invoice_id=? ORDER BY booking_date', id);
  return d;
}

for (const type of ['quote', 'invoice']) {
  const table = docTable(type);
  const viewP = `${table}.view`, editP = `${table}.edit`;
  app.get(`/api/${table}`, need(viewP), (req, res) => {
    const term = (req.query.q || '').trim();
    const st = req.query.status ? ` AND d.status IN (${req.query.status.split(',').map((s) => `'${s.replace(/'/g, '')}'`).join(',')})` : '';
    const p = []; let textCond = '1';
    if (term) {
      const ors = [perf.ftsClause(table, term, 'd.id'), perf.ftsClause('customers', term, 'd.customer_id'), perf.ftsClause('objects', term, 'd.object_id')].filter(Boolean);
      if (ors.length) textCond = '(' + ors.join(' OR ') + ')';
      else { textCond = '(d.number LIKE ? OR d.subject LIKE ? OR c.name LIKE ? OR d.title LIKE ? OR o.name LIKE ? OR o.address LIKE ? OR o.city LIKE ?)'; const q = `%${term}%`; p.push(q, q, q, q, q, q, q); }
    }
    res.json(all(`SELECT d.*, c.name customer_name, o.name object_name, o.city object_city, ${TOTAL_SQL(type, 'd')} total, (SELECT name FROM users WHERE id=d.last_by) last_by_name
      FROM ${table} d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN objects o ON o.id=d.object_id
      WHERE ${req.query.include_archived === '1' ? '' : 'd.archived_at IS NULL AND'} ${textCond} ${st} ${ctx.companyScope(req, 'd')} ORDER BY d.id DESC LIMIT 500`, ...p));
  });
  app.get(`/api/${table}/:id`, need(viewP), (req, res) => { const d = loadDoc(type, req.params.id); d ? res.json(d) : res.status(404).json({ error: 'Not found' }); });
  app.post(`/api/${table}`, need(editP), wrap((req, res) => {
    const s = getSettings();
    const d = pick(req.body, DOC_COLS[type]);
    const t = tpl(type);
    const cust = d.customer_id ? get('SELECT * FROM customers WHERE id=?', d.customer_id) : null;
    if (type === 'quote') { const hold = holdBlock(req.user, d.customer_id, 'quote'); if (hold) return res.status(423).json({ error: hold, code: 'CUSTOMER_ON_HOLD' }); }
    d.number = nextNumber(table, type === 'quote' ? s.quote_prefix : s.invoice_prefix);
    d.template_id = d.template_id || t?.id;
    const tt = d.template_id ? get('SELECT doc_title FROM templates WHERE id=?', d.template_id) : null;
    if (!d.title) d.title = tt?.doc_title || s[`${type}_title_default`] || (type === 'quote' ? 'Quotation' : 'Invoice');
    if (d.intro === undefined) d.intro = t?.intro_default || '';
    if (d.outro === undefined) d.outro = t?.outro_default || '';
    if (type === 'quote') { d.quote_date = d.quote_date || today(); d.valid_until = d.valid_until || addDays(d.quote_date, s.quote_valid_days); }
    else { d.invoice_date = d.invoice_date || today(); d.due_date = d.due_date || addDays(d.invoice_date, cust?.payment_days || s.payment_days); if (!d.payment_method && cust?.mandate_id) d.payment_method = 'direct_debit'; }
    if (type === 'invoice') assertBookingOpen(d.invoice_date);
    d.created_by = req.user.id;
    d.company_id = ctx.companyStamp(req);
    const id = tx(() => { const id = insert(table, d); saveLines(type, id, req.body.lines); return id; });
    res.json({ id, number: d.number });
  }));
  app.put(`/api/${table}/:id`, need(editP), wrap((req, res) => {
    const upd = pick(req.body, DOC_COLS[type]);
    if (type === 'invoice') { const cur = get('SELECT invoice_date FROM invoices WHERE id=?', req.params.id); assertBookingOpen(cur?.invoice_date); if (upd.invoice_date) assertBookingOpen(upd.invoice_date); }
    if (req.body.number !== undefined) {
      const num = String(req.body.number).trim();
      const cur = get(`SELECT number, status FROM ${table} WHERE id=?`, req.params.id);
      if (num && num !== cur.number) {
        if (cur.status !== 'draft' && type === 'invoice') return res.status(400).json({ error: 'The number of an invoice can only be changed while it is a draft' });
        if (get(`SELECT 1 FROM ${table} WHERE number=? AND id!=?`, num, req.params.id)) return res.status(400).json({ error: `Number ${num} is already in use` });
        upd.number = num;
      }
    }
    tx(() => { update(table, req.params.id, upd); if (Array.isArray(req.body.lines)) saveLines(type, req.params.id, req.body.lines); });
    if (type === 'invoice') recalcInvoice(req.params.id);
    res.json({ ok: true });
  }));
  app.delete(`/api/${table}/:id`, need(['delete', editP]), wrap((req, res) => {
    if (type === 'invoice') assertBookingOpen(get('SELECT invoice_date FROM invoices WHERE id=?', req.params.id)?.invoice_date);
    tx(() => { run('DELETE FROM doc_lines WHERE doc_type=? AND doc_id=?', type, req.params.id); run(`DELETE FROM ${table} WHERE id=?`, req.params.id); if (type === 'invoice') run('UPDATE workorders SET invoice_id=NULL, status=\'completed\' WHERE invoice_id=?', req.params.id); });
    res.json({ ok: true });
  }));
  app.post(`/api/${table}/:id/duplicate`, need(editP), wrap((req, res) => {
    const src = loadDoc(type, req.params.id);
    const s = getSettings();
    const d = pick(src, DOC_COLS[type]);
    d.number = nextNumber(table, type === 'quote' ? s.quote_prefix : s.invoice_prefix); d.status = 'draft'; d.created_by = req.user.id; d.company_id = src.company_id || ctx.companyStamp(req);
    if (type === 'quote') { d.quote_date = today(); d.valid_until = addDays(today(), s.quote_valid_days); } else { d.invoice_date = today(); d.due_date = addDays(today(), s.payment_days); }
    const id = tx(() => { const id = insert(table, d); saveLines(type, id, src.lines); return id; });
    res.json({ id });
  }));
}

// Quote → work order / invoice
app.post('/api/quotes/:id/to-workorder', need(['quotes.edit', 'workorders.edit']), wrap((req, res) => {
  const q = loadDoc('quote', req.params.id);
  const s = getSettings();
  const id = tx(() => {
    const id = insert('workorders', { number: nextNumber('workorders', s.workorder_prefix), customer_id: q.customer_id, object_id: q.object_id, quote_id: q.id, title: q.subject || `Quotation ${q.number}`, description: q.lines.filter((l) => l.line_type !== 'text').map((l) => `- ${l.qty} ${l.unit || ''} ${l.description}`).join('\n'), order_type: 'Project', created_by: req.user.id, company_id: q.company_id });
    run("UPDATE quotes SET workorder_id=?, status='accepted' WHERE id=?", id, q.id);
    return id;
  });
  log('workorder', id, req.user.id, 'created from quotation', q.number);
  res.json({ id });
}));
app.post('/api/quotes/:id/to-invoice', need('invoices.edit'), wrap((req, res) => {
  const q = loadDoc('quote', req.params.id);
  const s = getSettings(); const t = tpl('invoice');
  const id = tx(() => {
    const id = insert('invoices', { number: nextNumber('invoices', s.invoice_prefix), customer_id: q.customer_id, object_id: q.object_id, quote_id: q.id, template_id: t?.id, invoice_date: today(), due_date: addDays(today(), q.customer?.payment_days || s.payment_days), subject: q.subject, intro: t?.intro_default || '', outro: t?.outro_default || '', payment_method: q.customer?.mandate_id ? 'direct_debit' : 'transfer', created_by: req.user.id, company_id: q.company_id });
    saveLines('invoice', id, q.lines);
    run("UPDATE quotes SET invoice_id=?, status='accepted' WHERE id=?", id, q.id);
    return id;
  });
  res.json({ id });
}));

// ---------- payments / bank ----------
function recalcInvoice(id) {
  const inv = get(`SELECT d.*, ${TOTAL_SQL('invoice', 'd')} total FROM invoices d WHERE id=?`, id);
  if (!inv) return;
  const paid = get('SELECT COALESCE(SUM(amount),0) p FROM bank_transactions WHERE invoice_id=?', id).p;
  let status = inv.status;
  if (paid >= inv.total - 0.005 && inv.total > 0) status = 'paid';
  else if (paid > 0) status = 'partial';
  else if (['paid', 'partial'].includes(status)) status = 'sent';
  run('UPDATE invoices SET paid_amount=?, status=?, paid_at=CASE WHEN ?=\'paid\' THEN COALESCE(paid_at, ?) ELSE NULL END WHERE id=?', Math.round(paid * 100) / 100, status, status, today(), id);
}
function openInvoices() {
  return all(`SELECT d.id, d.number, d.customer_id, c.name customer_name, c.iban customer_iban, c.bic customer_bic, c.mandate_id, c.mandate_date, ${TOTAL_SQL('invoice', 'd')} total, d.paid_amount, d.due_date, d.status, d.payment_method
    FROM invoices d LEFT JOIN customers c ON c.id=d.customer_id WHERE d.status IN ('sent','partial','overdue','draft')`)
    .map((i) => ({ ...i, open_amount: Math.round((i.total - (i.paid_amount || 0)) * 100) / 100 })).filter((i) => i.open_amount > 0);
}
app.post('/api/invoices/:id/payment', need('invoices.edit'), wrap((req, res) => {
  const amount = num(req.body.amount);
  if (!amount) return res.status(400).json({ error: 'Amount required' });
  const bookDate = req.body.date || today();
  assertBookingOpen(bookDate, 'date');
  const t = { booking_date: bookDate, amount, description: req.body.description || 'Manual payment', counterparty_name: '', counterparty_iban: '', end_to_end_id: 'manual-' + Date.now() };
  insert('bank_transactions', { ...t, invoice_id: req.params.id, match_type: 'manual', source: 'manual', fingerprint: bank.fingerprint(t) });
  recalcInvoice(req.params.id);
  touch('invoices', Number(req.params.id));
  res.json({ ok: true });
}));
app.post('/api/invoices/:id/send', need('invoices.edit'), wrap((req, res) => { run("UPDATE invoices SET status='sent' WHERE id=? AND status='draft'", req.params.id); touch('invoices', Number(req.params.id)); res.json({ ok: true }); }));

const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
app.post('/api/bank/import', need('bank'), memUpload.single('file'), wrap((req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const content = req.file.buffer.toString('utf8');
  let txs;
  try { txs = bank.parseStatement(content, req.file.originalname); } catch (e) { return res.status(400).json({ error: 'Could not read statement: ' + e.message }); }
  const batch = `${today()} ${req.file.originalname}`;
  const tolerance = num(getSettings().bank_match_tolerance, 0.01);
  let imported = 0, duplicates = 0, matched = 0;
  tx(() => {
    for (const t of txs) {
      const fp = bank.fingerprint(t);
      if (get('SELECT 1 FROM bank_transactions WHERE fingerprint=?', fp)) { duplicates++; continue; }
      const m = bank.matchTransaction(t, openInvoices(), tolerance);
      insert('bank_transactions', { ...t, batch, fingerprint: fp, invoice_id: m?.invoice.id || null, match_type: m?.type || null });
      if (m) { recalcInvoice(m.invoice.id); matched++; }
      imported++;
    }
  });
  res.json({ found: txs.length, imported, duplicates, matched });
}));
app.get('/api/bank/transactions', need('bank'), (req, res) => {
  const filter = req.query.filter === 'unmatched' ? 'AND t.invoice_id IS NULL AND t.amount > 0' : '';
  res.json(all(`SELECT t.*, i.number invoice_number FROM bank_transactions t LEFT JOIN invoices i ON i.id=t.invoice_id WHERE 1=1 ${filter} ORDER BY t.booking_date DESC, t.id DESC LIMIT 1000`));
});
app.get('/api/bank/open-invoices', need('bank'), (req, res) => res.json(openInvoices()));
// Online-banking portal: a saved link to the bank's own secure login page. FieldPlan never stores banking
// credentials — the user signs in on the bank's website. Presets cover the common Dutch and European banks.
const BANK_PORTALS = [
  ['ING', 'https://mijn.ing.nl/login/'],
  ['Rabobank', 'https://bankieren.rabobank.nl/'],
  ['ABN AMRO', 'https://www.abnamro.nl/inloggen/'],
  ['SNS', 'https://www.snsbank.nl/particulier/inloggen.html'],
  ['Knab', 'https://sparen.knab.nl/login'],
  ['bunq', 'https://web.bunq.com/'],
  ['Triodos', 'https://bankieren.triodos.nl/ib-seam/login.seam'],
  ['Regiobank', 'https://www.regiobank.nl/particulier/inloggen.html'],
  ['ASN Bank', 'https://www.asnbank.nl/particulier/inloggen.html'],
  ['Revolut Business', 'https://business.revolut.com/login'],
  ['Wise (TransferWise)', 'https://wise.com/login'],
  ['N26', 'https://app.n26.com/login'],
  ['KBC', 'https://www.kbc.be/particulieren/nl/login.html'],
  ['Belfius', 'https://www.belfius.be/retail/nl/login/'],
  ['Deutsche Bank', 'https://meine.deutsche-bank.de/'],
  ['Commerzbank', 'https://kunden.commerzbank.de/lp/login']
];
app.get('/api/bank/portal', need('bank'), (req, res) => { const s = getSettings(); res.json({ url: s.bank_portal_url || '', name: s.bank_portal_name || '', presets: BANK_PORTALS.map(([name, url]) => ({ name, url })) }); });
app.put('/api/bank/portal', need('bank'), wrap((req, res) => {
  let url = String(req.body.url || '').trim();
  if (url && !/^https:\/\//i.test(url)) url = url.replace(/^(http:\/\/)?/i, 'https://'); // only secure links
  if (url && !/^https:\/\/[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) throw new FieldError('url', 'Enter a valid web address of your bank (https://…)');
  const st = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  st.run('bank_portal_url', url); st.run('bank_portal_name', String(req.body.name || '').trim().slice(0, 60));
  res.json({ url, name: String(req.body.name || '').trim().slice(0, 60) });
}));
app.post('/api/bank/transactions/:id/match', need('bank'), wrap((req, res) => {
  const t = get('SELECT * FROM bank_transactions WHERE id=?', req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  const old = t.invoice_id;
  run('UPDATE bank_transactions SET invoice_id=?, match_type=? WHERE id=?', req.body.invoice_id || null, req.body.invoice_id ? 'manual' : null, t.id);
  if (old) recalcInvoice(old);
  if (req.body.invoice_id) recalcInvoice(req.body.invoice_id);
  res.json({ ok: true });
}));
app.post('/api/bank/rematch', need('bank'), wrap((req, res) => {
  let matched = 0; const tol = num(getSettings().bank_match_tolerance, 0.01);
  for (const t of all('SELECT * FROM bank_transactions WHERE invoice_id IS NULL AND amount > 0')) {
    const m = bank.matchTransaction(t, openInvoices(), tol);
    if (m) { run('UPDATE bank_transactions SET invoice_id=?, match_type=? WHERE id=?', m.invoice.id, m.type, t.id); recalcInvoice(m.invoice.id); matched++; }
  }
  res.json({ matched });
}));
// SEPA direct debit batch file for the bank
app.post('/api/bank/sepa-dd', need('bank'), wrap((req, res) => {
  const ids = (req.body.invoice_ids || []).map(Number);
  const invs = openInvoices().filter((i) => ids.includes(i.id));
  const bad = invs.filter((i) => !i.mandate_id || !i.customer_iban);
  if (!invs.length) return res.status(400).json({ error: 'No open invoices selected' });
  if (bad.length) return res.status(400).json({ error: `Missing mandate or IBAN for: ${bad.map((b) => b.number).join(', ')}` });
  const xml = bank.buildPain008(getSettings(), invs, req.body.collection_date || addDays(today(), 5));
  for (const i of invs) run("UPDATE invoices SET status=CASE WHEN status='draft' THEN 'sent' ELSE status END WHERE id=?", i.id);
  res.setHeader('Content-Type', 'application/xml');
  res.setHeader('Content-Disposition', `attachment; filename="sepa-direct-debit-${today()}.xml"`);
  res.send(xml);
}));

// ---------- print / PDF views ----------
function templateFor(type, id) {
  return (id && get('SELECT * FROM templates WHERE id=?', id)) || tpl(type) || { primary_color: '#1f4e8c', show_item_code: 1, show_vat_column: 1, show_unit: 1 };
}
app.get('/print/quote/:id', need('quotes.view'), (req, res) => {
  const q = loadDoc('quote', req.params.id); if (!q) return res.status(404).send('Not found');
  res.send(render.renderQuote({ settings: { ...getSettings(), ...ctx.companyOverlay(q.company_id) }, quote: q, customer: q.customer, object: q.object, lines: q.lines, template: templateFor('quote', req.query.template || q.template_id) }));
});
app.get('/print/invoice/:id', need('invoices.view'), wrap(async (req, res) => {
  const inv = loadDoc('invoice', req.params.id); if (!inv) return res.status(404).send('Not found');
  const s = { ...getSettings(), ...ctx.companyOverlay(inv.company_id) };
  const open = inv.totals.gross - (inv.paid_amount || 0);
  const qr = open > 0 && s.company_iban ? await QRCode.toDataURL(bank.epcPayload(s, open, inv.number), { errorCorrectionLevel: 'M', margin: 1 }) : null;
  const wo = inv.workorder_id ? get('SELECT number FROM workorders WHERE id=?', inv.workorder_id) : null;
  res.send(render.renderInvoice({ settings: s, invoice: inv, customer: inv.customer, object: inv.object, lines: inv.lines, template: templateFor('invoice', inv.template_id), qrDataUrl: qr, workorder: wo }));
}));
app.get('/print/workorder/:id', (req, res) => {
  if (!mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).send('No permission');
  const w = loadWorkorder(req.params.id, req.user);
  if (!w) return res.status(404).send('Not found');
  res.send(render.renderWorkorder({ settings: { ...getSettings(), ...ctx.companyOverlay(w.company_id) }, wo: w, customer: w.customer, object: w.object, measurements: w.measurements.filter((m) => m.customer_visible && m.workorder_id == w.id), forms: all('SELECT * FROM measurement_forms'), entries: w.customer_report.map((e) => ({ ...e, work_text: e.text })), materials: w.materials, template: templateFor('workorder'), photos: req.query.photos === '1' ? w.attachments.filter((a) => a.kind === 'photo') : [] }));
});
// Live preview of a template with sample data (used by the layout editor)
app.post('/print/template-preview', need('templates.edit'), wrap((req, res) => {
  const t = { ...templateFor(req.body.doc_type || 'quote'), ...req.body };
  for (const k of ['show_item_code', 'show_vat_column', 'show_unit', 'show_signature_block']) t[k] = Number(t[k]) ? 1 : 0;
  const customer = { name: 'Sample Customer B.V.', contact: 'Mr. J. Sample', address: 'Samplestreet 1', zip: '1000 AA', city: 'Amsterdam', number: 'REL-0099' };
  const lines = [
    { code: 'ARB-01', description: 'Labour mechanic', qty: 3, unit: 'hour', unit_price: 65, vat_rate: 21 },
    { code: 'CV-100', description: 'Expansion vessel 18L', qty: 1, unit: 'pcs', unit_price: 79.95, vat_rate: 21 },
    { line_type: 'text', description: 'Including disposal of the old materials.' }];
  const doc = { title: t.doc_title || (t.doc_type === 'invoice' ? 'Invoice' : 'Quotation'), number: 'SAMPLE-0001', quote_date: today(), valid_until: addDays(today(), 30), invoice_date: today(), due_date: addDays(today(), 14), subject: 'Replacement expansion vessel', intro: t.intro_default, outro: t.outro_default, paid_amount: 0 };
  const s = getSettings();
  if (t.doc_type === 'invoice') return res.send(render.renderInvoice({ settings: s, invoice: doc, customer, lines, template: t }));
  if (t.doc_type === 'workorder') return res.send(render.renderWorkorder({ settings: s, wo: { number: 'WB-SAMPLE', title: 'Replacement expansion vessel', order_type: 'Repair', created_at: today() }, customer, entries: [{ user_name: 'Jan de Vries', work_date: today(), hours: 2.5, work_text: 'Replaced expansion vessel and refilled system to 1.5 bar.' }], materials: [{ description: 'Expansion vessel 18L', qty: 1, unit: 'pcs' }], template: t }));
  res.send(render.renderQuote({ settings: s, quote: doc, customer, lines, template: t, preview: true }));
}));

// ---------- dashboard & search ----------
app.get('/api/dashboard', (req, res) => {
  const office = isOffice(req.user) && can(req.user, 'dashboard');
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  const dayStart = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:00`;
  const dayEnd = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T23:59`;
  if (!office) {
    return res.json({ today: scrubApptNotes(req.user, all(`SELECT a.*, w.number wo_number, w.title wo_title, o.name object_name, o.address object_address, o.city object_city FROM appointments a LEFT JOIN workorders w ON w.id=a.workorder_id LEFT JOIN objects o ON o.id=w.object_id WHERE a.user_id=? AND a.start <= ? AND a.end >= ? ORDER BY a.start`, req.user.id, dayEnd, dayStart)) });
  }
  const st = (s) => get('SELECT COUNT(*) c FROM workorders WHERE status=?', s).c;
  const fin = can(req.user, 'invoices.view');
  res.json({
    finance: fin,
    wo: { new: st('new'), planned: st('planned'), in_progress: st('in_progress'), completed: st('completed') },
    plannedThisYear: get("SELECT COUNT(DISTINCT a.workorder_id) c FROM appointments a WHERE a.workorder_id IS NOT NULL AND a.start >= ? AND a.start < ?", `${d.getFullYear()}-01-01`, `${d.getFullYear() + 1}-01-01`).c,
    unplanned: get("SELECT COUNT(*) c FROM workorders w WHERE status IN ('new') AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.workorder_id=w.id)").c,
    toInvoice: all("SELECT w.id,w.number,w.title,c.name customer_name,w.completed_at FROM workorders w LEFT JOIN customers c ON c.id=w.customer_id WHERE w.status='completed' AND w.invoice_id IS NULL ORDER BY w.completed_at LIMIT 10"),
    openQuotes: get("SELECT COUNT(*) c FROM quotes WHERE status IN ('draft','sent')").c,
    openInvoices: fin ? openInvoices().reduce((a, i) => ({ count: a.count + 1, amount: a.amount + i.open_amount }), { count: 0, amount: 0 }) : null,
    overdue: fin ? openInvoices().filter((i) => i.due_date && i.due_date < today() && i.status !== 'draft') : [],
    unmatched: can(req.user, 'bank') ? get('SELECT COUNT(*) c FROM bank_transactions WHERE invoice_id IS NULL AND amount > 0').c : 0,
    todayAppointments: all(`SELECT a.*, u.name user_name, u.color user_color, w.number wo_number, o.city object_city FROM appointments a JOIN users u ON u.id=a.user_id LEFT JOIN workorders w ON w.id=a.workorder_id LEFT JOIN objects o ON o.id=w.object_id WHERE a.start <= ? AND a.end >= ? ORDER BY u.name, a.start`, dayEnd, dayStart),
    longestWaiting: can(req.user, 'workorders.view') ? all(`SELECT w.id, w.number, w.title, w.status, w.priority, w.created_at, c.name customer_name, o.city object_city,
      (SELECT MIN(a.start) FROM appointments a WHERE a.workorder_id=w.id AND a.end >= datetime('now','localtime')) next_visit,
      (SELECT GROUP_CONCAT(u.name, ', ') FROM workorder_mechanics m JOIN users u ON u.id=m.user_id WHERE m.workorder_id=w.id) mechanics
      FROM workorders w LEFT JOIN customers c ON c.id=w.customer_id LEFT JOIN objects o ON o.id=w.object_id
      WHERE w.status IN ('new','planned','in_progress') AND w.archived_at IS NULL ORDER BY w.created_at ASC, w.id ASC LIMIT 6`) : [],
    lowStock: can(req.user, 'inventory', 'items.edit') ? ctx.lowStock?.() || [] : [],
    maintenanceDue: all("SELECT id,code,name,city,next_maintenance FROM objects WHERE next_maintenance IS NOT NULL AND next_maintenance != '' AND next_maintenance <= date('now','+60 days') ORDER BY next_maintenance LIMIT 10")
  });
});
app.get('/api/search', role(OFFICE), (req, res) => {
  const term = (req.query.q || '').trim();
  const u = req.user, none = [];
  // FTS prefix search when available, otherwise a bounded LIKE fallback.
  const qs = (base, select, likeCond, likeN) => {
    const fts = perf.ftsClause(base, term, 'id', 200);
    if (fts) return all(`SELECT ${select} FROM ${base} WHERE ${fts} LIMIT 6`);
    const q = `%${term}%`; return all(`SELECT ${select} FROM ${base} WHERE ${likeCond} LIMIT 6`, ...Array(likeN).fill(q));
  };
  res.json({
    customers: !can(u, 'customers.view') ? none : qs('customers', 'id,name,city', 'name LIKE ? OR number LIKE ? OR city LIKE ?', 3),
    objects: !can(u, 'objects.view') ? none : qs('objects', 'id,name,address,city', 'name LIKE ? OR code LIKE ? OR address LIKE ? OR serial_number LIKE ?', 4),
    workorders: !can(u, 'workorders.view') ? none : qs('workorders', 'id,number,title', 'number LIKE ? OR title LIKE ?', 2),
    quotes: !can(u, 'quotes.view') ? none : qs('quotes', 'id,number,subject', 'number LIKE ? OR subject LIKE ?', 2),
    invoices: !can(u, 'invoices.view') ? none : qs('invoices', 'id,number,subject', 'number LIKE ? OR subject LIKE ?', 2)
  });
});

// ---------- extra modules: measurements, payment hold, import, backups, remote access, admin tools ----------
const ctx = { db, all, get, run, insert, update, pick, wrap, need, can, role, isOffice, getSettings, nextNumber, tx, log, nowStr, today, num, bcrypt, crypto, express,
  mechanicCanSeeWO, mechanicCanSeeObject, openInvoices: () => openInvoices(), recalcInvoice: (id) => recalcInvoice(id), DATA_DIR, UPLOAD_DIR, runtime, PORT: () => PORT,
  hooks, FieldError, render, touch, reqStore, emailMeta, auth, pdfBridge, loadWorkorder: (id, user) => loadWorkorder(id, user), loadDoc: (t, id) => loadDoc(t, id), TOTAL_SQL,
  ftsClause: perf.ftsClause, isFts: perf.isFts, localNow, assertBookingOpen, yearClosed, normalizeTimes };
require('./lib/routes-v123')(app, ctx);
require('./lib/companies').register(app, ctx);
require('./lib/versioning').register(app, ctx);
require('./lib/routes-extra')(app, ctx);
require('./lib/routes-v12')(app, ctx);
require('./lib/manual-folders').register(app, ctx);
require('./lib/chat')(app, ctx);
require('./lib/setup').register(app, ctx);
require('./lib/backup').register(app, ctx);
require('./lib/remote').register(app, ctx);
require('./lib/mailer').register(app, ctx);
require('./lib/dunning').register(app, ctx);
require('./lib/custforms').register(app, ctx);
require('./lib/archive').register(app, ctx);
require('./lib/inventory').register(app, ctx);
require('./lib/picking').register(app, ctx);
require('./lib/orgtools').register(app, ctx);
require('./lib/purchasing').register(app, ctx);
require('./lib/calculation').register(app, ctx);
require('./lib/bookkeeping').register(app, ctx);
require('./lib/addons').register(app, ctx);
require('./lib/lastchange').register(app, ctx);

// SPA fallback
app.get(/^\/(?!api|files|print).*/, (req, res) => (runtime.isPackaged ? res.type('html').send(runtime.getAsset('index.html')) : res.sendFile(path.join(__dirname, 'public', 'index.html'))));

const FIELD_LABELS = { name: 'Name', title: 'Title', username: 'Username', number: 'Number', code: 'Code', customer_id: 'Customer', object_id: 'Object / location', user_id: 'Mechanic', start: 'Start', end: 'End',
  description: 'Description', password_hash: 'Password', doc_type: 'Type', email: 'Email', label: 'Label', amount: 'Amount', work_date: 'Date', fields_json: 'Fields' };
const fieldLabel = (c) => FIELD_LABELS[c] || c.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());
function friendlyError(err) {
  if (err.field || (err.status && err.status < 500)) return { status: err.status || 400, body: { error: err.message, field: err.field } };
  if (err.type === 'entity.parse.failed') return { status: 400, body: { error: 'The data sent was not valid. Please try again.' } };
  if (err.code === 'LIMIT_FILE_SIZE') return { status: 400, body: { error: 'The file is too large (max. 50 MB)' } };
  const m = String(err.message || ''); let r;
  if ((r = m.match(/NOT NULL constraint failed: \w+\.(\w+)/))) return { status: 400, body: { field: r[1], error: `"${fieldLabel(r[1])}" is required` } };
  if ((r = m.match(/UNIQUE constraint failed: \w+\.(\w+)/))) return { status: 400, body: { field: r[1], error: `This ${fieldLabel(r[1]).toLowerCase()} is already in use — choose another one` } };
  if ((r = m.match(/CHECK constraint failed: (\w+)/))) return { status: 400, body: { field: r[1], error: `"${fieldLabel(r[1])}" has an invalid value` } };
  if (/FOREIGN KEY constraint failed/.test(m)) return { status: 400, body: { error: 'This refers to a record that does not exist (anymore), or the record is still used elsewhere' } };
  if (/cannot be bound|datatype mismatch|Provided value/i.test(m)) return { status: 400, body: { error: 'One of the fields contains an invalid value — please check what you entered' } };
  return { status: 500, body: { error: 'Something went wrong while saving. Please try again; if it keeps happening, contact the administrator.' } };
}
app.use((err, req, res, next) => {
  const f = friendlyError(err);
  if (f.status >= 500) console.error(new Date().toISOString(), req.method, req.originalUrl, err);
  res.status(f.status).json(f.body);
});

function start() {
  const server = app.listen(PORT, () => {
    try { require('./lib/discovery').startResponder(PORT, getSettings().company_name); } catch {}
    if (process.send) process.send({ type: 'ready', port: PORT });
    if (process.parentPort) process.parentPort.postMessage({ type: 'ready', port: PORT });
    const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORT}`);
    console.log('');
    console.log('  FieldPlan is running');
    console.log(`  On this computer:      http://localhost:${PORT}`);
    for (const u of lan) console.log(`  On your network:       ${u}   (phones/tablets of mechanics on the same Wi-Fi)`);
    console.log(`  Data folder:           ${DATA_DIR}`);
    console.log('  Keep this window open while people use FieldPlan. Close it to stop the server.');
    console.log('');
    if (runtime.isPackaged && process.platform === 'win32' && !process.argv.includes('--no-browser')) {
      require('child_process').exec(`start "" "http://localhost:${PORT}"`);
    }
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `\n  Port ${PORT} is already in use. Is FieldPlan already running? Start with another port: FieldPlan.exe --port 3001\n` : e);
    if (runtime.isPackaged) setTimeout(() => process.exit(1), 30000); else process.exit(1);
  });
}
if (require.main === module || runtime.isPackaged) start();
module.exports = app;
