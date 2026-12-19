// Email: one linked mail account per user (plus a company account as fallback), sending invoices, quotations,
// payment reminders, appointment confirmations, completed work orders and letters, and recognising replies.
// Every outgoing mail carries a key (X-FieldPlan-Key header + in the Message-ID); replies are matched on that key.
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { secretBox } = require('./secret');
const tpl = require('./mail-templates');

// Build a "compose a new message" deep link for the known web-mail providers, pre-filled with the
// recipient, subject and body, so an email FieldPlan composed can be finished and sent from the
// user's own web mailbox (same signed-in browser session). Attachments cannot be pre-filled through
// a URL by any provider, so they are downloaded separately and attached by hand.
function webmailComposeUrl(base, { to, cc, subject, body } = {}) {
  const e = encodeURIComponent;
  const toStr = Array.isArray(to) ? to.join(',') : String(to || '');
  const ccStr = Array.isArray(cc) ? cc.join(',') : String(cc || '');
  const su = String(subject || ''), bd = String(body || '');
  let host = '';
  try { host = new URL(/^https?:\/\//i.test(base) ? base : 'https://' + base).host.toLowerCase(); } catch (e2) { host = String(base || '').toLowerCase(); }
  if (/outlook\.live\.com/.test(host)) return `https://outlook.live.com/mail/0/deeplink/compose?to=${e(toStr)}&cc=${e(ccStr)}&subject=${e(su)}&body=${e(bd)}`;
  if (/outlook\.office(365)?\.com/.test(host)) return `https://outlook.office.com/mail/deeplink/compose?to=${e(toStr)}&cc=${e(ccStr)}&subject=${e(su)}&body=${e(bd)}`;
  if (/mail\.google\.com/.test(host)) return `https://mail.google.com/mail/?view=cm&fs=1&to=${e(toStr)}&cc=${e(ccStr)}&su=${e(su)}&body=${e(bd)}`;
  if (/yahoo\./.test(host)) return `https://compose.mail.yahoo.com/?to=${e(toStr)}&cc=${e(ccStr)}&subject=${e(su)}&body=${e(bd)}`;
  if (/icloud\.com/.test(host)) return 'https://www.icloud.com/mail'; // iCloud has no compose deep link
  if (/^https?:\/\//i.test(base)) return base; // some other webmail: just open it
  return `mailto:${e(toStr)}?cc=${e(ccStr)}&subject=${e(su)}&body=${e(bd)}`;
}

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, role, isOffice, getSettings, log, nowStr, FieldError } = c;
  const { enc, dec } = secretBox(c.DATA_DIR);
  const setSetting = (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v == null ? '' : v));
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  db.exec(`
  CREATE TABLE IF NOT EXISTS mail_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    is_company INTEGER DEFAULT 0,
    from_name TEXT, email TEXT NOT NULL,
    smtp_host TEXT, smtp_port INTEGER DEFAULT 587, smtp_security TEXT DEFAULT 'starttls',
    username TEXT, password_enc TEXT,
    imap_enabled INTEGER DEFAULT 0, imap_host TEXT, imap_port INTEGER DEFAULT 993,
    signature TEXT, bcc_self INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
    last_check TEXT, last_error TEXT, updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS mail_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT, account_id INTEGER, user_id INTEGER, from_addr TEXT, to_addr TEXT, cc TEXT, subject TEXT, body TEXT,
    kind TEXT, entity_type TEXT, entity_id INTEGER, customer_id INTEGER, ref TEXT, attachments TEXT,
    status TEXT, error TEXT, message_id TEXT, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_mail_log_key ON mail_log(key);
  CREATE INDEX IF NOT EXISTS idx_mail_log_entity ON mail_log(entity_type, entity_id);
  CREATE TABLE IF NOT EXISTS mail_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER, message_id TEXT UNIQUE, key TEXT, from_addr TEXT, subject TEXT, received_at TEXT,
    entity_type TEXT, entity_id INTEGER, handled_as TEXT, attachment_id INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );`);
  if (!db.prepare('PRAGMA table_info(mail_accounts)').all().some((x) => x.name === 'imap_security')) db.exec("ALTER TABLE mail_accounts ADD COLUMN imap_security TEXT DEFAULT 'ssl'");
  if (!db.prepare('PRAGMA table_info(mail_accounts)').all().some((x) => x.name === 'webmail_url')) db.exec('ALTER TABLE mail_accounts ADD COLUMN webmail_url TEXT');
  // v1.27.3: an email can be handed off to the user's web mailbox to send → mark how it went out
  if (!db.prepare('PRAGMA table_info(mail_log)').all().some((x) => x.name === 'via')) db.exec("ALTER TABLE mail_log ADD COLUMN via TEXT DEFAULT 'smtp'");
  // OAuth sign-in (Google / Microsoft): link a mailbox by signing in on the provider's own web page, no app password.
  for (const [col, def] of [['auth_type', "TEXT DEFAULT 'password'"], ['oauth_provider', 'TEXT'], ['oauth_refresh_enc', 'TEXT'], ['oauth_access_enc', 'TEXT'], ['oauth_expiry', 'INTEGER']])
    if (!db.prepare('PRAGMA table_info(mail_accounts)').all().some((x) => x.name === col)) db.exec(`ALTER TABLE mail_accounts ADD COLUMN ${col} ${def}`);
  // v1.7: several mailboxes per user → the old "one per user" rule is removed (table rebuilt once), one is the default
  if (/user_id INTEGER UNIQUE/i.test(get("SELECT sql FROM sqlite_master WHERE type='table' AND name='mail_accounts'")?.sql || '')) {
    const colsNow = db.prepare('PRAGMA table_info(mail_accounts)').all().map((x) => x.name);
    db.exec('BEGIN');
    try {
      db.exec('ALTER TABLE mail_accounts RENAME TO mail_accounts_old');
      db.exec(`CREATE TABLE mail_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, is_company INTEGER DEFAULT 0,
        from_name TEXT, email TEXT NOT NULL, smtp_host TEXT, smtp_port INTEGER DEFAULT 587, smtp_security TEXT DEFAULT 'starttls', username TEXT, password_enc TEXT,
        imap_enabled INTEGER DEFAULT 0, imap_host TEXT, imap_port INTEGER DEFAULT 993, signature TEXT, bcc_self INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
        last_check TEXT, last_error TEXT, updated_at TEXT DEFAULT (datetime('now')), imap_security TEXT DEFAULT 'ssl', webmail_url TEXT)`);
      const keep = colsNow.filter((x) => ['id', 'user_id', 'is_company', 'from_name', 'email', 'smtp_host', 'smtp_port', 'smtp_security', 'username', 'password_enc', 'imap_enabled', 'imap_host', 'imap_port', 'signature', 'bcc_self', 'active', 'last_check', 'last_error', 'updated_at', 'imap_security', 'webmail_url'].includes(x));
      db.exec(`INSERT INTO mail_accounts (${keep.join(',')}) SELECT ${keep.join(',')} FROM mail_accounts_old`);
      db.exec('DROP TABLE mail_accounts_old');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); console.error('mail_accounts migration', e); }
  }
  if (!db.prepare('PRAGMA table_info(mail_accounts)').all().some((x) => x.name === 'is_default')) {
    db.exec('ALTER TABLE mail_accounts ADD COLUMN is_default INTEGER DEFAULT 0');
    db.exec('UPDATE mail_accounts SET is_default=1 WHERE user_id IS NOT NULL AND id IN (SELECT MIN(id) FROM mail_accounts WHERE user_id IS NOT NULL GROUP BY user_id)');
  }
  const defaults = { mail_auto_appointment: '0', mail_auto_workorder: '0', mail_check_minutes: '5' };
  for (const [k, v] of Object.entries(defaults)) run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', k, v);

  // ---------------- accounts ----------------
  const ACC_COLS = ['from_name', 'email', 'smtp_host', 'smtp_port', 'smtp_security', 'username', 'imap_enabled', 'imap_host', 'imap_port', 'imap_security', 'signature', 'bcc_self', 'active', 'webmail_url'];
  const pub = (a) => { if (!a) return null; const { password_enc, oauth_refresh_enc, oauth_access_enc, ...x } = a; return { ...x, has_password: !!password_enc, oauth: a.auth_type === 'oauth' }; };
  const companyAccount = () => get('SELECT * FROM mail_accounts WHERE is_company=1 AND active=1 ORDER BY id LIMIT 1');
  // the user's default mailbox, or a chosen one of theirs
  const userAccount = (uid, id) => (id ? get('SELECT * FROM mail_accounts WHERE id=? AND user_id=? AND active=1', id, uid) : get('SELECT * FROM mail_accounts WHERE user_id=? AND active=1 ORDER BY is_default DESC, id LIMIT 1', uid));
  const userAccounts = (uid) => all('SELECT * FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, email', uid);
  const accountFor = (uid, id) => {
    if (id) { const co = companyAccount(); if (co && co.id === Number(id)) return co; const own = uid && userAccount(uid, Number(id)); if (own) return own; }
    return (uid && userAccount(uid)) || companyAccount();
  };
  const accLabel = (a) => (a.from_name ? `${a.from_name} <${a.email}>` : a.email) + (a.is_company ? ' (company account)' : '');

  function cleanAccount(body) {
    const d = {};
    for (const k of ACC_COLS) if (body[k] !== undefined) d[k] = body[k];
    d.email = String(d.email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) throw new FieldError('email', 'Enter a valid email address');
    if (!String(d.smtp_host || '').trim()) throw new FieldError('smtp_host', 'Enter the outgoing mail server (SMTP)');
    if (!['ssl', 'starttls', 'none'].includes(d.smtp_security)) d.smtp_security = Number(d.smtp_port) === 465 ? 'ssl' : 'starttls';
    d.smtp_port = Number(d.smtp_port) || (d.smtp_security === 'ssl' ? 465 : 587);
    if (!['ssl', 'starttls', 'none'].includes(d.imap_security)) d.imap_security = Number(d.imap_port) === 143 ? 'starttls' : 'ssl';
    d.imap_port = Number(d.imap_port) || (d.imap_security === 'ssl' ? 993 : 143);
    d.imap_enabled = Number(d.imap_enabled) ? 1 : 0; d.bcc_self = Number(d.bcc_self) ? 1 : 0; d.active = d.active === undefined ? 1 : (Number(d.active) ? 1 : 0);
    if (d.imap_enabled && !String(d.imap_host || '').trim()) throw new FieldError('imap_host', 'Enter the incoming mail server (IMAP) or switch reading replies off');
    if (!d.username) d.username = d.email;
    if (d.webmail_url !== undefined) { d.webmail_url = String(d.webmail_url || '').trim(); if (d.webmail_url && !/^https?:\/\//i.test(d.webmail_url)) d.webmail_url = 'https://' + d.webmail_url; if (d.webmail_url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(d.webmail_url)) throw new FieldError('webmail_url', 'Enter the web address of your webmail, e.g. https://outlook.office.com'); d.webmail_url = d.webmail_url || null; }
    if (body.password !== undefined && body.password !== '') d.password_enc = enc(body.password);
    d.updated_at = nowStr();
    return d;
  }
  // where: { company } | { user_id } (= the default mailbox) | { user_id, id } (that mailbox) | { user_id, add } (new, or the same address again)
  function saveAccount(where, body, extra) {
    const d = { ...cleanAccount(body), ...extra };
    let ex;
    if (where.company) ex = get('SELECT id FROM mail_accounts WHERE is_company=1 ORDER BY id LIMIT 1');
    else if (where.id) { ex = get('SELECT id FROM mail_accounts WHERE id=? AND user_id=?', where.id, where.user_id); if (!ex) throw new FieldError(null, 'Email address not found'); }
    else if (where.add) ex = get('SELECT id FROM mail_accounts WHERE user_id=? AND lower(email)=lower(?)', where.user_id, d.email);
    else ex = get('SELECT id FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1', where.user_id);
    if (!ex && !where.company) d.is_default = get('SELECT 1 FROM mail_accounts WHERE user_id=? AND is_default=1', where.user_id) ? 0 : 1;
    if (ex) { const keys = Object.keys(d); run(`UPDATE mail_accounts SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), ex.id); return ex.id; }
    return insert('mail_accounts', d);
  }
  const officeOnly = (req, res, next) => (isOffice(req.user) ? next() : res.status(403).json({ error: 'Only office users can link an email account' }));
  app.get('/api/mail/account', officeOnly, (req, res) => res.json({ account: pub(userAccount(req.user.id) || get('SELECT * FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1', req.user.id)), accounts: userAccounts(req.user.id).map(pub), company: !!companyAccount(), company_email: companyAccount()?.email || null }));
  // several mailboxes per user
  const withWebmail = (a) => ({ ...pub(a), webmail: webmailFor(a) });
  app.get('/api/mail/accounts', officeOnly, (req, res) => { const co = companyAccount(); res.json({ accounts: userAccounts(req.user.id).map(withWebmail), company: co ? { id: co.id, email: co.email, from_name: co.from_name, webmail: webmailFor(co) } : null }); });
  app.post('/api/mail/accounts', officeOnly, wrap((req, res) => { const id = saveAccount({ user_id: req.user.id, add: true }, req.body, { user_id: req.user.id, is_company: 0 }); log('user', req.user.id, req.user.id, 'email address linked', req.body.email); res.json({ ok: true, id }); }));
  app.put('/api/mail/accounts/:id', officeOnly, wrap((req, res) => res.json({ ok: true, id: saveAccount({ user_id: req.user.id, id: Number(req.params.id) }, req.body, {}) })));
  app.post('/api/mail/accounts/:id/default', officeOnly, wrap((req, res) => {
    if (!get('SELECT 1 FROM mail_accounts WHERE id=? AND user_id=?', req.params.id, req.user.id)) return res.status(404).json({ error: 'Email address not found' });
    run('UPDATE mail_accounts SET is_default=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user_id=?', req.params.id, req.user.id); res.json({ ok: true });
  }));
  app.delete('/api/mail/accounts/:id', officeOnly, wrap((req, res) => {
    const a = get('SELECT * FROM mail_accounts WHERE id=? AND user_id=?', req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Email address not found' });
    run('DELETE FROM mail_accounts WHERE id=?', a.id);
    if (a.is_default) run('UPDATE mail_accounts SET is_default=1 WHERE id=(SELECT id FROM mail_accounts WHERE user_id=? ORDER BY id LIMIT 1)', req.user.id);
    log('user', req.user.id, req.user.id, 'email address unlinked', a.email); res.json({ ok: true });
  }));
  app.put('/api/mail/account', officeOnly, wrap((req, res) => { const id = saveAccount({ user_id: req.user.id }, req.body, { user_id: req.user.id, is_company: 0 }); log('user', req.user.id, req.user.id, 'email account linked', req.body.email); res.json({ ok: true, id }); }));
  app.delete('/api/mail/account', officeOnly, wrap((req, res) => { const a = userAccount(req.user.id); if (a) run('DELETE FROM mail_accounts WHERE id=?', a.id); run('UPDATE mail_accounts SET is_default=1 WHERE id=(SELECT id FROM mail_accounts WHERE user_id=? ORDER BY id LIMIT 1) AND NOT EXISTS (SELECT 1 FROM mail_accounts WHERE user_id=? AND is_default=1)', req.user.id, req.user.id); res.json({ ok: true }); }));
  app.get('/api/mail/company-account', role('admin'), (req, res) => res.json(pub(get('SELECT * FROM mail_accounts WHERE is_company=1 ORDER BY id LIMIT 1'))));
  app.put('/api/mail/company-account', role('admin'), wrap((req, res) => res.json({ ok: true, id: saveAccount({ company: true }, req.body, { is_company: 1, user_id: null }) })));
  app.delete('/api/mail/company-account', role('admin'), wrap((req, res) => { run('DELETE FROM mail_accounts WHERE is_company=1'); res.json({ ok: true }); }));
  // the administrator can link an account for another user
  app.get('/api/users/:id/mail-account', role('admin'), (req, res) => res.json(pub(get('SELECT * FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1', req.params.id))));
  app.put('/api/users/:id/mail-account', role('admin'), wrap((req, res) => res.json({ ok: true, id: saveAccount({ user_id: Number(req.params.id) }, req.body, { user_id: Number(req.params.id), is_company: 0 }) })));
  app.delete('/api/users/:id/mail-account', role('admin'), wrap((req, res) => { run('DELETE FROM mail_accounts WHERE id=(SELECT id FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1)', req.params.id); res.json({ ok: true }); }));

  // ---------------- OAuth sign-in (Google / Microsoft): sign in on the provider's web page, no app password ----------------
  const OAUTH = {
    google: { label: 'Google / Gmail', authz: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
      scope: 'openid email https://mail.google.com/', params: { access_type: 'offline', prompt: 'consent' },
      smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.gmail.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://mail.google.com/' },
    microsoft: { label: 'Microsoft 365 / Outlook / Hotmail', authz: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      scope: 'openid email offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send', params: { prompt: 'select_account' },
      smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://outlook.office.com/mail/' }
  };
  const oauthCfg = (prov) => { const s = getSettings(); return { id: String(s[prov + '_oauth_client_id'] || process.env['FIELDPLAN_' + prov.toUpperCase() + '_CLIENT_ID'] || '').trim(), secret: String(s[prov + '_oauth_client_secret'] || process.env['FIELDPLAN_' + prov.toUpperCase() + '_CLIENT_SECRET'] || '').trim() }; };
  const oauthConfigured = (prov) => !!(OAUTH[prov] && oauthCfg(prov).id);
  const signState = (obj) => encodeURIComponent(enc(JSON.stringify({ ...obj, t: Date.now() })));
  const unsignState = (s) => { try { const o = JSON.parse(dec(decodeURIComponent(String(s)))); return Date.now() - o.t > 15 * 60000 ? null : o; } catch { return null; } };
  const redirectUri = (req) => { const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0]; return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}/api/mail/oauth/callback`; };
  const jwtEmail = (idToken) => { try { const p = JSON.parse(Buffer.from(String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); return p.email || p.preferred_username || p.upn || null; } catch { return null; } };
  async function oauthAccessToken(acc) {
    if (acc.oauth_access_enc && Number(acc.oauth_expiry) > Date.now() + 60000) { try { return dec(acc.oauth_access_enc); } catch {} }
    const o = OAUTH[acc.oauth_provider]; const cfg = oauthCfg(acc.oauth_provider);
    if (!o || !cfg.id) throw new Error('Google/Microsoft sign-in is not set up. Ask your administrator.');
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: dec(acc.oauth_refresh_enc), client_id: cfg.id, scope: o.scope });
    if (cfg.secret) body.set('client_secret', cfg.secret);
    const r = await fetch(o.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    const tok = await r.json().catch(() => ({}));
    if (!r.ok || !tok.access_token) throw new Error('The mailbox sign-in expired. Sign in to the mailbox again.');
    const expiry = Date.now() + (Number(tok.expires_in) || 3600) * 1000;
    if (tok.refresh_token) run('UPDATE mail_accounts SET oauth_access_enc=?, oauth_expiry=?, oauth_refresh_enc=? WHERE id=?', enc(tok.access_token), expiry, enc(tok.refresh_token), acc.id);
    else run('UPDATE mail_accounts SET oauth_access_enc=?, oauth_expiry=? WHERE id=?', enc(tok.access_token), expiry, acc.id);
    acc.oauth_access_enc = enc(tok.access_token); acc.oauth_expiry = expiry;
    return tok.access_token;
  }

  async function transportFor(acc) {
    const sec = acc.smtp_security || 'starttls';
    const base = { host: acc.smtp_host, port: Number(acc.smtp_port) || 587, secure: sec === 'ssl', requireTLS: sec === 'starttls', ignoreTLS: sec === 'none', connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 45000 };
    if (acc.auth_type === 'oauth' && acc.oauth_refresh_enc) return nodemailer.createTransport({ ...base, auth: { type: 'OAuth2', user: acc.email, accessToken: await oauthAccessToken(acc) } });
    return nodemailer.createTransport({ ...base, auth: acc.username && acc.password_enc ? { user: acc.username, pass: dec(acc.password_enc) } : undefined });
  }
  const friendlyMailError = (e) => {
    const m = String(e && (e.response || e.message) || e);
    if (/EAUTH|535|Invalid login|authentication|Username and Password not accepted/i.test(m)) return 'The mail server did not accept the username or password. Check them; for Gmail/Outlook you often need an app password.';
    if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return 'The mail server address could not be found. Check the server name.';
    if (/ECONNREFUSED|ETIMEDOUT|ECONNECTION|timeout/i.test(m)) return 'No connection to the mail server. Check server name, port and security (SSL / STARTTLS).';
    if (/certificate|self.signed|SSL|TLS|wrong version/i.test(m)) return 'Secure connection failed. Try the other security option (SSL on port 465 or STARTTLS on port 587).';
    if (/SmtpClientAuthentication is disabled|5\.7\.139|5\.7\.57/i.test(m)) return 'Sending via SMTP is switched off for this Microsoft 365 mailbox. Ask your IT administrator to enable "Authenticated SMTP" for it.';
    return m.slice(0, 300);
  };
  // test: verify SMTP (and IMAP when switched on), optionally send a test mail to yourself
  app.post('/api/mail/account/test', officeOnly, wrap(async (req, res) => {
    const stored = req.body.which === 'company' && req.user.role === 'admin' ? get('SELECT * FROM mail_accounts WHERE is_company=1 LIMIT 1')
      : req.body.account_id ? get('SELECT * FROM mail_accounts WHERE id=? AND user_id=?', req.body.account_id, req.user.id)
      : (req.body.which === 'user' && req.user.role === 'admin' && req.body.user_id ? get('SELECT * FROM mail_accounts WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1', req.body.user_id) : (req.body.which === 'new' ? null : userAccount(req.user.id)));
    const acc = { ...(stored || {}), ...cleanAccount({ ...req.body }) };
    if (!acc.password_enc && stored?.password_enc) acc.password_enc = stored.password_enc;
    const out = { smtp: null, imap: null };
    try { await (await transportFor(acc)).verify(); out.smtp = { ok: true }; } catch (e) { out.smtp = { ok: false, error: friendlyMailError(e) }; }
    if (out.smtp.ok && req.body.send_test) {
      try { await (await transportFor(acc)).sendMail({ from: fromHeader(acc), to: acc.email, subject: 'FieldPlan test', text: 'This is a test message from FieldPlan. Your email account works.' }); out.smtp.sent = true; } catch (e) { out.smtp = { ok: false, error: friendlyMailError(e) }; }
    }
    if (acc.imap_enabled) { try { await imapTest(acc); out.imap = { ok: true }; } catch (e) { out.imap = { ok: false, error: friendlyMailError(e) }; } }
    res.json(out);
  }));
  const fromHeader = (acc) => (acc.from_name ? { name: acc.from_name, address: acc.email } : acc.email);

  // ---------------- sign in with only address + password: find the servers automatically ----------------
  const PRESET = {
    gmail: { label: 'Gmail / Google Workspace', smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.gmail.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://mail.google.com/', hint: 'Google needs an app password (Google account → Security → App passwords).', app_url: 'https://myaccount.google.com/apppasswords' },
    m365: { label: 'Microsoft 365', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://outlook.office.com/mail/', hint: 'Microsoft 365 may need an app password, and "Authenticated SMTP" switched on by your IT administrator.', app_url: 'https://account.microsoft.com/security' },
    outlook: { label: 'Outlook.com / Hotmail', smtp_host: 'smtp-mail.outlook.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://outlook.live.com/mail/', hint: 'Outlook.com usually needs an app password (Microsoft account → Security).', app_url: 'https://account.live.com/proofs/AppPassword' },
    icloud: { label: 'iCloud Mail', smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.mail.me.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://www.icloud.com/mail', hint: 'iCloud needs an app-specific password (appleid.apple.com).', app_url: 'https://account.apple.com/account/manage' },
    yahoo: { label: 'Yahoo Mail', smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.mail.yahoo.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://mail.yahoo.com/', hint: 'Yahoo needs an app password.', app_url: 'https://login.yahoo.com/account/security/app-passwords' },
    gmx: { label: 'GMX', smtp_host: 'mail.gmx.net', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.gmx.net', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://www.gmx.net/' },
    kpn: { label: 'KPN Mail', smtp_host: 'smtp.kpnmail.nl', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.kpnmail.nl', imap_port: 993, imap_security: 'ssl' },
    ziggo: { label: 'Ziggo', smtp_host: 'smtp.ziggo.nl', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.ziggo.nl', imap_port: 993, imap_security: 'ssl' },
    transip: { label: 'TransIP', smtp_host: 'smtp.transip.email', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.transip.email', imap_port: 993, imap_security: 'ssl' },
    strato: { label: 'Strato', smtp_host: 'smtp.strato.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.strato.com', imap_port: 993, imap_security: 'ssl' }
  };
  const DOMAIN = { 'gmail.com': 'gmail', 'googlemail.com': 'gmail', 'outlook.com': 'outlook', 'outlook.nl': 'outlook', 'hotmail.com': 'outlook', 'hotmail.nl': 'outlook', 'live.com': 'outlook', 'live.nl': 'outlook', 'msn.com': 'outlook',
    'icloud.com': 'icloud', 'me.com': 'icloud', 'mac.com': 'icloud', 'yahoo.com': 'yahoo', 'yahoo.nl': 'yahoo', 'gmx.net': 'gmx', 'gmx.de': 'gmx', 'gmx.com': 'gmx', 'kpnmail.nl': 'kpn', 'planet.nl': 'kpn', 'hetnet.nl': 'kpn', 'ziggo.nl': 'ziggo', 'home.nl': 'ziggo', 'zeelandnet.nl': 'ziggo' };
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  async function detectServers(email) {
    const domain = String(email || '').split('@')[1]?.toLowerCase().trim();
    if (!domain) throw new FieldError('email', 'Enter a valid email address');
    if (DOMAIN[domain]) return { provider: DOMAIN[domain], ...PRESET[DOMAIN[domain]], source: 'known provider' };
    // the domain's mail servers tell who hosts the mailbox (e.g. a company address at Google or Microsoft)
    try {
      const mx = (await withTimeout(require('dns').promises.resolveMx(domain), 5000)).map((m) => m.exchange.toLowerCase()).join(' ');
      if (/google\.com|googlemail\.com/.test(mx)) return { provider: 'gmail', ...PRESET.gmail, source: 'mail servers of ' + domain };
      if (/outlook\.com|office365|microsoft/.test(mx)) return { provider: 'm365', ...PRESET.m365, source: 'mail servers of ' + domain };
      if (/transip/.test(mx)) return { provider: 'transip', ...PRESET.transip, source: 'mail servers of ' + domain };
      if (/strato/.test(mx)) return { provider: 'strato', ...PRESET.strato, source: 'mail servers of ' + domain };
    } catch {}
    // the public provider database of Thunderbird (also used by many mail apps)
    try {
      const xml = await withTimeout(fetch(`https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`).then((r) => (r.ok ? r.text() : '')), 6000);
      const block = (type) => (xml.match(new RegExp(`<(?:incoming|outgoing)Server type="${type}">([\\s\\S]*?)</(?:incoming|outgoing)Server>`)) || [])[1] || '';
      const val = (b, t) => (b.match(new RegExp(`<${t}>([^<]+)</${t}>`)) || [])[1];
      const im = block('imap'), sm = block('smtp');
      if (val(sm, 'hostname')) {
        const sec = (x) => (/SSL/i.test(x || '') ? 'ssl' : /STARTTLS/i.test(x || '') ? 'starttls' : 'none');
        return { provider: 'autoconfig', label: (xml.match(/<displayName>([^<]+)<\/displayName>/) || [])[1] || domain, smtp_host: val(sm, 'hostname').replace('%EMAILDOMAIN%', domain), smtp_port: Number(val(sm, 'port')) || 587, smtp_security: sec(val(sm, 'socketType')),
          imap_host: val(im, 'hostname')?.replace('%EMAILDOMAIN%', domain) || null, imap_port: Number(val(im, 'port')) || 993, imap_security: sec(val(im, 'socketType')) === 'none' ? 'starttls' : sec(val(im, 'socketType')), source: 'provider database' };
      }
    } catch {}
    return { provider: 'guess', label: domain, smtp_host: 'smtp.' + domain, smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.' + domain, imap_port: 993, imap_security: 'ssl', source: 'guess', guess: true };
  }
  app.post('/api/mail/detect', officeOnly, wrap(async (req, res) => { const d = await detectServers(req.body.email); res.json(d); }));
  // the well-known providers a user can sign in to with their own email login (+ where to make an app password)
  // oauth: which providers can be signed in on their web page (no app password); maps each preset to its OAuth provider
  const PRESET_OAUTH = { gmail: 'google', m365: 'microsoft', outlook: 'microsoft' };
  app.get('/api/mail/providers', officeOnly, (req, res) => res.json({
    providers: ['gmail', 'm365', 'outlook', 'icloud', 'yahoo'].map((k) => ({ key: k, label: PRESET[k].label, hint: PRESET[k].hint, app_url: PRESET[k].app_url || null, oauth: PRESET_OAUTH[k] && oauthConfigured(PRESET_OAUTH[k]) ? PRESET_OAUTH[k] : null })),
    oauth: { google: oauthConfigured('google'), microsoft: oauthConfigured('microsoft') },
    redirect_uri: redirectUri(req)
  }));
  // one step: address + password → servers found, connection tested, mailbox linked (to yourself, or as company account by the administrator)
  app.post('/api/mail/signin', officeOnly, wrap(async (req, res) => {
    const b = req.body || {};
    const email = String(b.email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new FieldError('email', 'Enter a valid email address');
    if (!b.password) throw new FieldError('password', 'Enter the password of this mailbox');
    const company = b.company && req.user.role === 'admin';
    const manual = String(b.smtp_host || '').trim();
    // an explicitly chosen provider (Gmail, Microsoft 365, Outlook/Hotmail, iCloud, Yahoo, …) wins over guessing by domain
    const forced = !manual && b.provider && PRESET[b.provider] ? { provider: b.provider, ...PRESET[b.provider], source: 'chosen provider' } : null;
    const found = manual ? { provider: 'manual', label: manual, source: 'your settings' } : (forced || await detectServers(email));
    let candidates = manual ? [{}] : [{}];
    if (found.guess) candidates = [{}, { smtp_host: 'mail.' + email.split('@')[1] }, { smtp_port: 465, smtp_security: 'ssl' }];
    const base = { email, username: b.username || email, from_name: b.from_name || req.user.name, password: b.password,
      smtp_host: manual || found.smtp_host, smtp_port: b.smtp_port || found.smtp_port, smtp_security: b.smtp_security || found.smtp_security,
      imap_host: b.imap_host || found.imap_host, imap_port: b.imap_port || found.imap_port, imap_security: b.imap_security || found.imap_security, webmail_url: b.webmail_url || found.webmail_url || undefined };
    let ok = null, lastErr = null;
    for (const cand of candidates) {
      const tryAcc = cleanAccount({ ...base, ...cand, imap_enabled: 0 });
      try { await (await transportFor(tryAcc)).verify(); ok = { ...base, ...cand }; break; } catch (e) { lastErr = friendlyMailError(e); if (/username or password/.test(lastErr)) break; }
    }
    const detected = { ...found, smtp_host: base.smtp_host, smtp_port: base.smtp_port, smtp_security: base.smtp_security, imap_host: base.imap_host, imap_port: base.imap_port, imap_security: base.imap_security };
    if (!ok) return res.status(400).json({ error: lastErr + (found.hint ? ' ' + found.hint : ''), field: /username or password/.test(lastErr) ? 'password' : 'smtp_host', detected });
    // reading replies: switched on when the incoming server answers too
    const warnings = [];
    let imap = 0;
    if (b.read_replies !== false && b.read_replies !== 0 && ok.imap_host) {
      try { await withTimeout(imapTest(cleanAccount({ ...ok, imap_enabled: 1 })), 25000); imap = 1; } catch (e) { warnings.push('Sending works, but replies cannot be read automatically: ' + friendlyMailError(e)); }
    }
    const data = { ...ok, imap_enabled: imap };
    const id = company ? saveAccount({ company: true }, data, { is_company: 1, user_id: null }) : saveAccount({ user_id: req.user.id, add: true }, data, { user_id: req.user.id, is_company: 0 });
    if (b.make_default && !company) run('UPDATE mail_accounts SET is_default=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user_id=?', id, req.user.id);
    log('user', req.user.id, req.user.id, company ? 'company email account signed in' : 'email address signed in', email);
    res.json({ ok: true, id, provider: found.label, source: found.source, reading_replies: !!imap, warnings, account: withWebmail(get('SELECT * FROM mail_accounts WHERE id=?', id)) });
  }));

  // admin: register the Google / Microsoft app so staff can sign in on the provider's web page (no app password)
  app.get('/api/mail/oauth/config', role('admin'), (req, res) => {
    const s = getSettings();
    const info = (prov) => ({ client_id: String(s[prov + '_oauth_client_id'] || '').trim(), has_secret: !!String(s[prov + '_oauth_client_secret'] || '').trim(), env: !!(process.env['FIELDPLAN_' + prov.toUpperCase() + '_CLIENT_ID']), configured: oauthConfigured(prov) });
    res.json({ redirect_uri: redirectUri(req), google: info('google'), microsoft: info('microsoft') });
  });
  app.put('/api/mail/oauth/config', role('admin'), wrap((req, res) => {
    const b = req.body || {};
    for (const prov of ['google', 'microsoft']) {
      if (b[prov + '_client_id'] !== undefined) setSetting(prov + '_oauth_client_id', String(b[prov + '_client_id'] || '').trim());
      // only overwrite the secret when a new one is actually sent (blank keeps the stored one)
      if (b[prov + '_client_secret'] !== undefined && String(b[prov + '_client_secret']).trim() !== '') setSetting(prov + '_oauth_client_secret', String(b[prov + '_client_secret']).trim());
      if (b[prov + '_clear_secret']) setSetting(prov + '_oauth_client_secret', '');
    }
    log('user', req.user.id, req.user.id, 'email provider sign-in configured', '');
    res.json({ ok: true });
  }));

  // step 1: send the user to Google / Microsoft to sign in; state carries who is linking and where the mailbox goes
  app.get('/api/mail/oauth/start', officeOnly, (req, res) => {
    const prov = String(req.query.provider || '');
    const o = OAUTH[prov]; const cfg = oauthCfg(prov);
    if (!o) return res.status(400).send('Unknown sign-in provider.');
    if (!cfg.id) return res.status(400).send('This sign-in is not set up yet. Ask your administrator to add the ' + o.label + ' keys under Settings → Email.');
    const company = req.query.company === '1' && req.user.role === 'admin';
    // PKCE: lets a mailbox be linked without a client secret (public client) and hardens the confidential flow too.
    // The verifier travels inside the encrypted state, so no server-side session store is needed.
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = signState({ u: req.user.id, prov, company: company ? 1 : 0, make_default: req.query.make_default === '1' ? 1 : 0, from_name: String(req.query.from_name || '').slice(0, 120), cv: verifier });
    const p = new URLSearchParams({ client_id: cfg.id, redirect_uri: redirectUri(req), response_type: 'code', scope: o.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...(o.params || {}) });
    res.redirect(o.authz + '?' + p.toString());
  });
  // step 2: the provider sends the user back here with a code → exchange for tokens, link the mailbox, close the popup
  app.get('/api/mail/oauth/callback', (req, res) => {
    const closeHtml = (ok, msg) => `<!doctype html><meta charset="utf-8"><title>${ok ? 'Signed in' : 'Sign-in failed'}</title><body style="font-family:Segoe UI,Arial,sans-serif;padding:28px;text-align:center;color:#222"><p>${esc(msg)}</p><script>try{if(window.opener)window.opener.postMessage({type:${ok ? "'fp-oauth-ok'" : "'fp-oauth-err'"},message:${JSON.stringify(msg)}},'*')}catch(e){}setTimeout(function(){window.close()},${ok ? 600 : 2500})</script></body>`;
    (async () => {
      try {
        if (req.query.error) throw new Error(String(req.query.error_description || req.query.error));
        const st = unsignState(req.query.state);
        if (!st) throw new Error('The sign-in link expired. Please try again.');
        const user = get('SELECT * FROM users WHERE id=?', st.u);
        if (!user || !isOffice(user)) throw new Error('Only office users can link an email account.');
        const o = OAUTH[st.prov]; const cfg = oauthCfg(st.prov);
        if (!o || !cfg.id) throw new Error('This sign-in is no longer set up.');
        const body = new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code || ''), redirect_uri: redirectUri(req), client_id: cfg.id, scope: o.scope });
        if (st.cv) body.set('code_verifier', st.cv);
        if (cfg.secret) body.set('client_secret', cfg.secret);
        const r = await fetch(o.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        const tok = await r.json().catch(() => ({}));
        if (!r.ok || !tok.access_token) throw new Error('The provider did not grant access. ' + String(tok.error_description || tok.error || ''));
        if (!tok.refresh_token) throw new Error('No long-lived access was granted. Remove FieldPlan from your account and sign in again.');
        const email = jwtEmail(tok.id_token) || jwtEmail(tok.access_token);
        if (!email) throw new Error('Could not read the mailbox address from the sign-in.');
        const expiry = Date.now() + (Number(tok.expires_in) || 3600) * 1000;
        // personal Microsoft accounts (outlook.com / hotmail / live / msn) send through smtp-mail.outlook.com,
        // business Microsoft 365 through smtp.office365.com; both read through outlook.office365.com
        const srv = { ...o };
        if (st.prov === 'microsoft' && /@(outlook|hotmail|live|msn|passport|windowslive)\.[a-z0-9.-]+$/i.test(email)) { srv.smtp_host = 'smtp-mail.outlook.com'; srv.smtp_port = 587; srv.smtp_security = 'starttls'; srv.webmail_url = 'https://outlook.live.com/mail/'; }
        const data = { email, from_name: st.from_name || user.name, webmail_url: srv.webmail_url,
          smtp_host: srv.smtp_host, smtp_port: srv.smtp_port, smtp_security: srv.smtp_security, imap_enabled: 1, imap_host: srv.imap_host, imap_port: srv.imap_port, imap_security: srv.imap_security };
        const extra = { auth_type: 'oauth', oauth_provider: st.prov, oauth_refresh_enc: enc(tok.refresh_token), oauth_access_enc: enc(tok.access_token), oauth_expiry: expiry, password_enc: null };
        const id = st.company ? saveAccount({ company: true }, data, { ...extra, is_company: 1, user_id: null }) : saveAccount({ user_id: st.u, add: true }, data, { ...extra, user_id: st.u, is_company: 0 });
        if (st.make_default && !st.company) run('UPDATE mail_accounts SET is_default=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user_id=?', id, st.u);
        log('user', st.u, st.u, st.company ? 'company email account signed in (web)' : 'email address signed in (web)', email);
        res.status(200).send(closeHtml(true, 'Signed in as ' + email + '. You can close this window.'));
      } catch (e) {
        res.status(200).send(closeHtml(false, String(e && e.message || e).slice(0, 300)));
      }
    })();
  });

  // ---------------- step-by-step sign-in guide (clickable PDF + manual article) ----------------
  const { buildGuidePdf } = require('./pdf-simple');
  const guideDoc = () => ({
    title: 'E-mail sign-in guide',
    intro: 'This guide shows how to connect your mailbox to FieldPlan so it can send quotations, invoices and confirmations for you, and recognise the replies. Pick your e-mail provider below.',
    sections: [
      { num: 1, title: 'Before you start', blocks: [
        ['p', 'Only office users link a mailbox. Open it under My account -> My email addresses (or, for the shared company mailbox, under Settings -> Email). You can link more than one address; one is the default that customer e-mails are sent from.'],
        ['h', 'Two ways to sign in'],
        ['b', 'Sign in on the provider\u2019s own page (recommended for Gmail and Microsoft). A button opens Google or Microsoft, you log in there, and the mailbox links back by itself. No app password. This needs a one-time setup by your administrator (section 8).'],
        ['b', 'Sign in with your e-mail address and password. Works for most business and provider mailboxes. Gmail, iCloud and Yahoo need an app password instead of your normal password (steps below).'],
        ['small', 'Your password is stored encrypted on the main computer and is never shown again.'],
        ['h', 'Just want to read and write e-mail?'],
        ['b', 'In the sign-in window, open "Or just open your webmail in a window" and pick your provider. It opens your webmail (Hotmail/Outlook, Gmail, iCloud, Yahoo) inside FieldPlan; you log in on their own page and stay signed in. This does not link the mailbox for automatic FieldPlan e-mails, but it gives you your inbox right inside the program.'] ] },
      { num: 2, title: 'Gmail / Google Workspace', blocks: [
        ['h', 'Easiest: Sign in with Google'],
        ['b', 'In the sign-in window, if a "Sign in with Google" button is shown, click it, choose your Google account and allow access. Done, no app password.'],
        ['h', 'Otherwise: app password'],
        ['b', 'Google does not accept your normal password for mail programs, so make a free app password:'],
        ['b', '1. Go to your Google Account -> Security and switch on 2-Step Verification.'],
        ['b', '2. Open myaccount.google.com/apppasswords, type a name (e.g. FieldPlan) and create it.'],
        ['b', '3. Copy the 16-character code. In FieldPlan pick Gmail, enter your address and paste that code as the password.'],
        ['small', 'Servers (filled in automatically): smtp.gmail.com, SSL, port 465 \u00b7 imap.gmail.com, SSL, port 993.'] ] },
      { num: 3, title: 'Microsoft 365 (business e-mail)', blocks: [
        ['h', 'Easiest: Sign in with Microsoft'],
        ['b', 'If a "Sign in with Microsoft" button is shown, click it, sign in and allow access. No app password.'],
        ['h', 'Otherwise'],
        ['b', 'Pick Microsoft 365, enter your address and password. If it is refused, your IT administrator must switch on "Authenticated SMTP" for your mailbox, or set up Sign in with Microsoft (section 8).'],
        ['small', 'Servers: smtp.office365.com, STARTTLS, port 587 \u00b7 outlook.office365.com, SSL, port 993.'] ] },
      { num: 4, title: 'Outlook.com / Hotmail / Live / MSN (personal)', blocks: [
        ['p', 'Important: since 2024 Microsoft no longer lets personal Outlook.com, Hotmail, Live or MSN mailboxes sign in with a password or an app password for mail programs. The only way that works is Sign in with Microsoft.'],
        ['h', 'What to do'],
        ['b', 'In the sign-in window click "Sign in with Microsoft", sign in and allow access.'],
        ['b', 'Do not see that button? Then your administrator has to switch it on once (section 8). After that it appears for everyone.'],
        ['small', 'After signing in, FieldPlan sends through smtp-mail.outlook.com and reads through outlook.office365.com automatically.'] ] },
      { num: 5, title: 'iCloud Mail', blocks: [
        ['b', 'Apple needs an app-specific password:'],
        ['b', '1. Sign in at account.apple.com and make sure two-factor authentication is on.'],
        ['b', '2. Under Sign-In and Security -> App-Specific Passwords, create one (e.g. FieldPlan).'],
        ['b', '3. In FieldPlan pick iCloud, enter your @icloud.com address and paste that password.'],
        ['small', 'Servers: smtp.mail.me.com, STARTTLS, port 587 \u00b7 imap.mail.me.com, SSL, port 993.'] ] },
      { num: 6, title: 'Yahoo Mail', blocks: [
        ['b', '1. Go to Yahoo Account -> Account Security and turn on two-step verification.'],
        ['b', '2. Open "Generate app password" (login.yahoo.com/account/security/app-passwords) and create one.'],
        ['b', '3. In FieldPlan pick Yahoo, enter your address and paste the app password.'],
        ['small', 'Servers: smtp.mail.yahoo.com, SSL, port 465 \u00b7 imap.mail.yahoo.com, SSL, port 993.'] ] },
      { num: 7, title: 'Another provider / your own domain', blocks: [
        ['b', 'Pick "Other", enter your e-mail address and password. FieldPlan finds the mail servers automatically from your address (and from the public provider database).'],
        ['b', 'If it cannot find them, open "Advanced: server settings" and fill in the outgoing (SMTP) and incoming (IMAP) server, port and security. Your e-mail provider lists these on their help pages.'],
        ['small', 'Common security: SSL on port 465 or 993, or STARTTLS on port 587.'] ] },
      { num: 8, title: 'For administrators: switch on Sign in with Google / Microsoft', blocks: [
        ['p', 'Set this up once so everyone can link Gmail and Microsoft/Outlook/Hotmail mailboxes with a single click, without app passwords. It is free.'],
        ['h', 'Where'],
        ['b', 'Settings -> Email -> "Sign in with Google / Microsoft (no app password)". The exact redirect address you must register is shown there with a Copy button.'],
        ['h', 'Google'],
        ['b', 'Google Cloud console -> APIs & Services -> Credentials -> Create OAuth client ID (type: Web application). Add the redirect address. Enable the Gmail API. Paste the Client ID and Client secret into FieldPlan.'],
        ['h', 'Microsoft (covers Microsoft 365, Outlook.com and Hotmail)'],
        ['b', 'Azure portal -> App registrations -> New registration. Allow "accounts in any organizational directory and personal Microsoft accounts".'],
        ['b', 'Without a client secret (simplest): on the Authentication page, Add a platform -> "Mobile and desktop applications", and add the redirect address shown in FieldPlan. Set "Allow public client flows" to Yes. FieldPlan uses PKCE, so no secret is needed.'],
        ['b', 'With a client secret instead: add the redirect address as a "Web" platform and create a client secret (a Web registration always needs one).'],
        ['b', 'Under API permissions add IMAP.AccessAsUser.All, SMTP.Send and offline_access. Then paste the Application (client) ID into FieldPlan (and the secret if you made one).'],
        ['small', 'Any secret is stored encrypted and never shown again. Once set up, FieldPlan reuses the account you are already signed in to on the PC, and the link keeps working without anyone re-entering a password.'] ] }
    ]
  });
  let GUIDE_PDF = null;
  const guidePdf = () => (GUIDE_PDF || (GUIDE_PDF = buildGuidePdf(guideDoc())));
  app.get('/api/mail/guide.pdf', (req, res) => {
    const buf = guidePdf();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', "inline; filename*=UTF-8''" + encodeURIComponent('FieldPlan - E-mail sign-in guide.pdf'));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  });
  // put the guide in the Manuals database too (article + the PDF as a downloadable attachment), refreshed each boot
  function seedGuideManual() {
    try {
      const title = 'Signing in to your email \u2014 step by step';
      const body = `# Signing in to your email
Connect your mailbox so FieldPlan can send quotations, invoices and appointment confirmations for you and recognise the replies.

**Open the full step-by-step guide (PDF):** [FieldPlan \u2014 E-mail sign-in guide](/api/mail/guide.pdf) \u2014 one document for Gmail, Microsoft 365, Outlook.com / Hotmail, iCloud, Yahoo and other providers, with a clickable overview on the first page. It is also attached below.

## The short version
- **Gmail** and **Microsoft / Outlook / Hotmail**: use the **Sign in with Google / Microsoft** button in the sign-in window (no app password). An administrator switches this on once under **Settings \u2192 Email**.
- **Personal Outlook.com / Hotmail / Live / MSN**: a password or app password no longer works (Microsoft disabled it in 2024) \u2014 **Sign in with Microsoft** is the only way.
- **iCloud** and **Yahoo**: create an **app password** on the provider's website and use that instead of your normal password.
- **Other / your own domain**: just your email address and password; the servers are found automatically.

Open it under **My account \u2192 My email addresses**, or (for the shared company mailbox) under **Settings \u2192 Email**.`;
      let art = get('SELECT id FROM manual_articles WHERE title=?', title);
      if (!art) art = { id: insert('manual_articles', { title, category: 'FieldPlan manual', body, audience: 'office', pinned: 0 }) };
      else run('UPDATE manual_articles SET body=?, category=COALESCE(NULLIF(category,\'\'),?) WHERE id=?', body, 'FieldPlan manual', art.id);
      const buf = guidePdf();
      const name = 'FieldPlan - E-mail sign-in guide.pdf';
      fs.mkdirSync(c.UPLOAD_DIR, { recursive: true });
      let at = get("SELECT id, stored_name FROM attachments WHERE entity_type='manual' AND entity_id=? AND original_name=?", art.id, name);
      const stored = at ? at.stored_name : ('mailguide-' + crypto.randomUUID() + '.pdf');
      fs.writeFileSync(path.join(c.UPLOAD_DIR, stored), buf);
      if (at) run('UPDATE attachments SET size=? WHERE id=?', buf.length, at.id);
      else insert('attachments', { entity_type: 'manual', entity_id: art.id, stored_name: stored, original_name: name, mime: 'application/pdf', size: buf.length, kind: 'file' });
    } catch (e) { console.error('mail guide seed', e && e.message); }
  }
  seedGuideManual();

  // ---------------- documents as attachments ----------------
  const PORT = () => (typeof c.PORT === 'function' ? c.PORT() : c.PORT);
  function internalGet(urlPath) {
    return new Promise((resolve, reject) => {
      const token = c.pdfBridge.newToken();
      http.get({ host: '127.0.0.1', port: PORT(), path: urlPath, headers: { cookie: 'fp_ptk=' + token } }, (r) => {
        const chunks = []; r.on('data', (d) => chunks.push(d)); r.on('end', () => (r.statusCode < 300 ? resolve(Buffer.concat(chunks).toString('utf8')) : reject(new Error('HTTP ' + r.statusCode))));
      }).on('error', reject);
    });
  }
  // HTML fallback: make the file self-contained (logos and photos embedded, no print toolbar)
  function inlineHtml(html) {
    return html.replace(/src="\/files\/(\d+)[^"]*"/g, (m, id) => {
      const a = get('SELECT stored_name, mime FROM attachments WHERE id=?', id);
      try { return a ? `src="data:${a.mime || 'image/png'};base64,${fs.readFileSync(path.join(c.UPLOAD_DIR, a.stored_name)).toString('base64')}"` : m; } catch { return m; }
    }).replace(/<div class="toolbar">[\s\S]*?<\/div>/, '');
  }
  const safeName = (s) => String(s || 'document').replace(/[\\/:*?"<>|]+/g, '-').trim();
  const DOC = {
    invoice: (id) => { const d = get('SELECT number, title FROM invoices WHERE id=?', id); return d && { path: `/print/invoice/${id}`, name: `${d.title || getSettings().invoice_title_default || 'Invoice'} ${d.number}` }; },
    quote: (id) => { const d = get('SELECT number, title FROM quotes WHERE id=?', id); return d && { path: `/print/quote/${id}`, name: `${d.title || getSettings().quote_title_default || 'Quotation'} ${d.number}` }; },
    workorder: (id) => { const d = get('SELECT number FROM workorders WHERE id=?', id); return d && { path: `/print/workorder/${id}`, name: `Work order ${d.number}` }; },
    letter: (id) => { const d = get('SELECT number, title FROM dunning_letters WHERE id=?', id); return d && { path: `/print/letter/${id}`, name: `${d.title || 'Letter'} ${d.number || id}` }; }
  };
  async function docAttachment(kind, id) {
    const info = DOC[kind] && DOC[kind](id);
    if (!info) throw new Error('Document not found');
    try {
      const pdf = await c.pdfBridge.toPdf(info.path);
      if (pdf) return { filename: safeName(info.name) + '.pdf', content: pdf, contentType: 'application/pdf' };
    } catch (e) { console.error('pdf', e.message); }
    const html = inlineHtml(await internalGet(info.path));
    return { filename: safeName(info.name) + '.html', content: Buffer.from(html, 'utf8'), contentType: 'text/html; charset=utf-8' };
  }

  // ---------------- composing ----------------
  const money = (n) => '€ ' + (Number(n) || 0).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fdate = (s) => { if (!s) return ''; const d = new Date(String(s).length <= 10 ? s + 'T00:00' : String(s).replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleDateString('nl-NL'); };
  const daysLate = (due) => Math.max(0, Math.floor((Date.now() - new Date(due + 'T00:00').getTime()) / 864e5));
  function templateFor(kind) {
    const s = getSettings(); const d = tpl.defaultMail(kind, s.language);
    return { subject: s[`mail_tpl_${kind}_subject`] || d.subject, body: s[`mail_tpl_${kind}_body`] || d.body };
  }
  const invoiceOpen = (id) => { const r = get(`SELECT ${c.TOTAL_SQL('invoice', 'i')} total, i.paid_amount FROM invoices i WHERE i.id=?`, id); return r ? Math.round((r.total - (r.paid_amount || 0)) * 100) / 100 : 0; };
  // variables + default recipient for a kind / entity
  function context(kind, entityType, entityId, user) {
    const s = getSettings(); const acc = accountFor(user?.id);
    const v = { company_name: s.company_name, company_iban: s.company_iban, sender_name: acc?.from_name || user?.name || s.company_name };
    let to = '', customer = null, attach = [], subjectFallback = '', ref = null;
    const setCustomer = (cid, obj) => {
      customer = cid ? get('SELECT * FROM customers WHERE id=?', cid) : null;
      v.customer_name = customer?.name || ''; v.contact = obj?.contact_name || customer?.contact || customer?.name || '';
      to = customer?.email || obj?.contact_email || '';
    };
    if (entityType === 'invoice') {
      const i = get('SELECT * FROM invoices WHERE id=?', entityId); if (!i) throw new FieldError(null, 'Invoice not found');
      setCustomer(i.customer_id);
      const total = get(`SELECT ${c.TOTAL_SQL('invoice', 'i')} t FROM invoices i WHERE i.id=?`, i.id).t;
      Object.assign(v, { invoice_number: i.number, invoice_date: fdate(i.invoice_date), due_date: fdate(i.due_date), amount: money(total), amount_open: money(invoiceOpen(i.id)), days_overdue: i.due_date ? daysLate(i.due_date) : 0 });
      attach.push({ key: 'doc:invoice:' + i.id, label: (i.title || s.invoice_title_default || 'Invoice') + ' ' + i.number + ' (PDF)', checked: true });
      subjectFallback = 'Invoice ' + i.number;
    } else if (entityType === 'quote') {
      const q = get('SELECT * FROM quotes WHERE id=?', entityId); if (!q) throw new FieldError(null, 'Quotation not found');
      setCustomer(q.customer_id);
      Object.assign(v, { quote_number: q.number, valid_until: fdate(q.valid_until) });
      attach.push({ key: 'doc:quote:' + q.id, label: (q.title || s.quote_title_default || 'Quotation') + ' ' + q.number + ' (PDF)', checked: kind !== 'forward' || true });
      subjectFallback = 'Quotation ' + q.number;
    } else if (entityType === 'workorder' || entityType === 'appointment') {
      let ap = null, woId = entityId;
      if (entityType === 'appointment') { ap = get('SELECT a.*, u.name mech FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.id=?', entityId); if (!ap) throw new FieldError(null, 'Appointment not found'); woId = ap.workorder_id; }
      const w = woId ? get('SELECT * FROM workorders WHERE id=?', woId) : null;
      const o = w?.object_id ? get('SELECT * FROM objects WHERE id=?', w.object_id) : null;
      setCustomer(w?.customer_id, o);
      if (entityType === 'appointment' && o?.contact_email) to = o.contact_email;
      Object.assign(v, { wo_number: w?.number || '', wo_title: w?.title || ap?.title || '', address: o ? [o.address, [o.zip, o.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : [customer?.address, customer?.city].filter(Boolean).join(', ') });
      if (ap) {
        const others = w ? all('SELECT u.name FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.workorder_id=? AND substr(a.start,1,10)=substr(?,1,10) ORDER BY u.name', w.id, ap.start).map((x) => x.name) : [ap.mech];
        Object.assign(v, { date: fdate(ap.start.slice(0, 10)), time_from: ap.start.slice(11, 16), time_to: ap.end.slice(11, 16), mechanic: [...new Set(others)].join(', ') });
        ref = `appointment:${w?.id || 0}:${ap.start.slice(0, 16)}`;
      }
      if (w && entityType === 'workorder') attach.push({ key: 'doc:workorder:' + w.id, label: `Work order ${w.number} (PDF)`, checked: kind === 'workorder' });
      if (w) for (const a of all("SELECT id, original_name FROM attachments WHERE entity_type='workorder' AND entity_id=? ORDER BY id DESC LIMIT 40", w.id)) attach.push({ key: 'att:' + a.id, label: a.original_name, checked: false });
      subjectFallback = w ? `${w.number} — ${w.title}` : '';
    } else if (entityType === 'letter') {
      const l = get('SELECT * FROM dunning_letters WHERE id=?', entityId); if (!l) throw new FieldError(null, 'Letter not found');
      setCustomer(l.customer_id);
      Object.assign(v, { letter_title: l.title, total_open: money(l.total_open) });
      attach.push({ key: 'doc:letter:' + l.id, label: `${l.title} (PDF)`, checked: true });
    } else if (entityType === 'customer') {
      setCustomer(entityId);
      for (const a of all("SELECT id, original_name FROM attachments WHERE entity_type='customer' AND entity_id=? ORDER BY id DESC LIMIT 40", entityId)) attach.push({ key: 'att:' + a.id, label: a.original_name, checked: false });
      subjectFallback = customer?.name || '';
    } else if (entityType === 'object') {
      const o = get('SELECT * FROM objects WHERE id=?', entityId); if (!o) throw new FieldError(null, 'Location not found');
      setCustomer(o.customer_id, o);
      for (const a of all("SELECT id, original_name FROM attachments WHERE entity_type='object' AND entity_id=? ORDER BY id DESC LIMIT 40", entityId)) attach.push({ key: 'att:' + a.id, label: a.original_name, checked: false });
      subjectFallback = o.name;
    }
    if (kind === 'forward') to = '';
    return { vars: v, to, customer, attach, subjectFallback, ref, account: acc };
  }
  function fromOptions(user) {
    const list = [...(user && isOffice(user) ? all('SELECT * FROM mail_accounts WHERE user_id=? AND active=1 ORDER BY is_default DESC, email', user.id) : []), ...(companyAccount() ? [companyAccount()] : [])];
    return list.map((a) => ({ id: a.id, label: accLabel(a), default: !!a.is_default }));
  }
  function compose(kind, entityType, entityId, user) {
    const x = context(kind, entityType, entityId, user);
    const t = templateFor(kind);
    let subject = tpl.fill(t.subject, x.vars) || x.subjectFallback;
    let body = tpl.fill(t.body, x.vars);
    return { kind, entity_type: entityType, entity_id: Number(entityId) || null, to: x.to, cc: '', subject, body, attachments: x.attach, from_options: fromOptions(user), account_id: x.account?.id || null,
      from: x.account ? `${x.account.from_name ? x.account.from_name + ' <' + x.account.email + '>' : x.account.email}${x.account.is_company ? ' (company account)' : ''}` : null, customer_id: x.customer?.id || null, ref: x.ref };
  }
  app.get('/api/mail/compose', need('email.send'), wrap((req, res) => res.json(compose(String(req.query.kind || 'forward'), String(req.query.entity_type || ''), Number(req.query.entity_id) || 0, req.user))));

  // ---------------- sending ----------------
  const newKey = () => crypto.randomBytes(5).toString('hex').toUpperCase();
  const splitAddr = (s) => String(s || '').split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);
  const validAddr = (a) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(a);
  async function sendMail({ user, to, cc, subject, body, attachments = [], kind = 'forward', entity_type = null, entity_id = null, customer_id = null, key = null, ref = null, extraText = '', account_id = null }) {
    const acc = accountFor(user?.id, account_id);
    if (!acc) throw new FieldError(null, 'No email account is linked yet. Link your own account under "My account", or ask the administrator to set up the company email account under Settings → Email.');
    const toList = splitAddr(to), ccList = splitAddr(cc);
    if (!toList.length) throw new FieldError('to', 'Enter at least one email address');
    for (const a of [...toList, ...ccList]) if (!validAddr(a)) throw new FieldError(toList.includes(a) ? 'to' : 'cc', `"${a}" is not a valid email address`);
    if (!String(subject || '').trim()) throw new FieldError('subject', 'Enter a subject');
    key = key || newKey();
    const domain = acc.email.split('@')[1] || 'fieldplan.local';
    const messageId = `<fp-${key.toLowerCase()}.${crypto.randomBytes(4).toString('hex')}@${domain}>`;
    let text = String(body || '') + (extraText ? '\n\n' + extraText : '') + (acc.signature ? '\n\n-- \n' + acc.signature : '');
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`;
    const row = { key, account_id: acc.id, user_id: user?.id || null, from_addr: acc.email, to_addr: toList.join(', '), cc: ccList.join(', '), subject, body: text, kind, entity_type, entity_id, customer_id, ref,
      attachments: JSON.stringify(attachments.map((a) => a.filename)), message_id: messageId };
    try {
      const info = await (await transportFor(acc)).sendMail({ from: fromHeader(acc), to: toList, cc: ccList.length ? ccList : undefined, bcc: acc.bcc_self ? acc.email : undefined,
        subject, text, html, attachments, messageId, headers: { 'X-FieldPlan-Key': key, 'X-FieldPlan-Entity': entity_type ? `${entity_type}:${entity_id}` : '' } });
      const id = insert('mail_log', { ...row, status: 'sent', message_id: info.messageId || messageId });
      if (entity_type) log(entity_type === 'appointment' ? 'workorder' : entity_type, entity_type === 'appointment' ? (get('SELECT workorder_id w FROM appointments WHERE id=?', entity_id)?.w || entity_id) : entity_id, user?.id || null, 'email sent', `${subject} → ${toList.join(', ')}`);
      return { ok: true, id, key, message_id: info.messageId || messageId };
    } catch (e) {
      insert('mail_log', { ...row, status: 'failed', error: friendlyMailError(e) });
      const err = new Error('Sending failed: ' + friendlyMailError(e)); err.status = 400; throw err;
    }
  }
  async function buildAttachments(keys, entityType, entityId) {
    const out = [];
    for (const k of keys || []) {
      const [t, a, b] = String(k).split(':');
      if (t === 'doc') out.push(await docAttachment(a, Number(b)));
      else if (t === 'att') {
        const f = get('SELECT * FROM attachments WHERE id=?', Number(a));
        if (!f) continue;
        out.push({ filename: f.original_name, path: path.join(c.UPLOAD_DIR, f.stored_name), contentType: f.mime || undefined });
      }
    }
    return out;
  }
  app.post('/api/mail/send', need('email.send'), wrap(async (req, res) => {
    const b = req.body || {};
    // only attachments that belong to what is being sent can be added
    const allowed = new Set(context(b.kind || 'forward', b.entity_type, b.entity_id, req.user).attach.map((a) => a.key));
    const keys = (b.attachments || []).filter((k) => allowed.has(k));
    const attachments = await buildAttachments(keys, b.entity_type, b.entity_id);
    const r = await sendMail({ user: req.user, account_id: Number(b.account_id) || null, to: b.to, cc: b.cc, subject: b.subject, body: b.body, attachments, kind: b.kind, entity_type: b.entity_type || null, entity_id: Number(b.entity_id) || null, customer_id: b.customer_id || null, ref: b.ref || null });
    if (b.kind === 'invoice' && b.entity_type === 'invoice') run("UPDATE invoices SET status='sent' WHERE id=? AND status='draft'", b.entity_id);
    if (b.kind === 'quote' && b.entity_type === 'quote') run("UPDATE quotes SET status='sent' WHERE id=? AND status='draft'", b.entity_id);
    for (const fn of c.mailSentHandlers || []) { try { fn({ ...b, ...r, user: req.user }); } catch (e) { console.error(e); } }
    res.json(r);
  }));
  // Hand an email FieldPlan composed (any kind: invoice, quote, reminder, appointment, work order, letter,
  // forward, new-customer form) off to the user's OWN web mailbox to finish and send there. The recipient,
  // subject and body are put into a provider compose link; the key travels in the subject so replies are still
  // recognised; attachments are returned as download links to attach by hand (no provider accepts them via URL).
  app.post('/api/mail/webmail-send', need('email.send'), wrap(async (req, res) => {
    const b = req.body || {};
    const et = b.entity_type || null, eid = Number(b.entity_id) || null;
    let ctx = { attach: [] }; try { ctx = context(b.kind || 'forward', et, eid, req.user); } catch (e) {}
    const acc = accountFor(req.user?.id, Number(b.account_id) || null);
    const toList = splitAddr(b.to), ccList = splitAddr(b.cc);
    if (!toList.length) throw new FieldError('to', 'Enter at least one email address');
    for (const a of [...toList, ...ccList]) if (!validAddr(a)) throw new FieldError(toList.includes(a) ? 'to' : 'cc', `"${a}" is not a valid email address`);
    if (!String(b.subject || '').trim()) throw new FieldError('subject', 'Enter a subject');
    const base = String(b.webmail_url || '').trim() || webmailFor(acc);
    if (!base) throw new FieldError(null, 'Open your web mail first (the Webmail tab) or choose a provider, then try again.');
    const key = newKey();
    let subject = String(b.subject);
    if (!/\[FP-[A-Z0-9]{6,16}\]/i.test(subject)) subject = `${subject} [FP-${key}]`; // keeps reply recognition working
    const body = String(b.body || '') + (acc?.signature ? '\n\n-- \n' + acc.signature : '');
    const allowed = new Map(ctx.attach.map((a) => [a.key, a.label]));
    const keys = (b.attachments || []).filter((k) => allowed.has(k));
    const url = webmailComposeUrl(base, { to: toList, cc: ccList, subject, body });
    const id = insert('mail_log', { key, account_id: acc?.id || null, user_id: req.user?.id || null, from_addr: acc?.email || '', to_addr: toList.join(', '), cc: ccList.join(', '),
      subject, body, kind: b.kind || 'forward', entity_type: et, entity_id: eid, customer_id: b.customer_id || null, ref: b.ref || null,
      attachments: JSON.stringify(keys.map((k) => allowed.get(k))), status: 'sent', via: 'webmail' });
    if (et) log(et === 'appointment' ? 'workorder' : et, et === 'appointment' ? (get('SELECT workorder_id w FROM appointments WHERE id=?', eid)?.w || eid) : eid, req.user?.id || null, 'email handed to web mail', `${subject} → ${toList.join(', ')}`);
    if (b.kind === 'invoice' && et === 'invoice') run("UPDATE invoices SET status='sent' WHERE id=? AND status='draft'", eid);
    if (b.kind === 'quote' && et === 'quote') run("UPDATE quotes SET status='sent' WHERE id=? AND status='draft'", eid);
    for (const fn of c.mailSentHandlers || []) { try { fn({ ...b, id, key, via: 'webmail', user: req.user }); } catch (e) { console.error(e); } }
    const attachments = keys.map((k) => ({ key: k, name: allowed.get(k), download_url: `/api/mail/attachment?key=${encodeURIComponent(k)}&entity_type=${encodeURIComponent(et || '')}&entity_id=${eid || ''}` }));
    res.json({ ok: true, id, key, url, attachments });
  }));
  // download one attachment of a message being sent through web mail, so it can be attached by hand
  app.get('/api/mail/attachment', need('email.send'), wrap(async (req, res) => {
    const key = String(req.query.key || ''); const et = String(req.query.entity_type || '') || null; const eid = Number(req.query.entity_id) || 0;
    const allowed = new Set();
    for (const k of ['forward', 'invoice', 'quote', 'reminder', 'workorder', 'letter', 'appointment', 'customer_form']) { try { context(k, et, eid, req.user).attach.forEach((a) => allowed.add(a.key)); } catch (e) {} }
    if (!allowed.has(key)) throw new FieldError(null, 'This attachment does not belong to the message.');
    const [att] = await buildAttachments([key], et, eid);
    if (!att) throw new FieldError(null, 'Attachment not found');
    res.setHeader('Content-Type', att.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${String(att.filename || 'attachment').replace(/[\\"]/g, '')}"`);
    if (att.content) return res.end(Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content));
    if (att.path) return res.sendFile(att.path);
    res.status(404).end();
  }));
  app.get('/api/mail/log', need('email.send'), (req, res) => {
    const where = []; const p = [];
    if (req.query.entity_type) { where.push('l.entity_type=? AND l.entity_id=?'); p.push(req.query.entity_type, Number(req.query.entity_id)); }
    if (req.query.customer_id) { where.push('l.customer_id=?'); p.push(Number(req.query.customer_id)); }
    res.json(all(`SELECT l.id, l.key, l.from_addr, l.to_addr, l.cc, l.subject, l.kind, l.entity_type, l.entity_id, l.status, l.error, l.attachments, l.via, l.created_at, u.name user_name FROM mail_log l LEFT JOIN users u ON u.id=l.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.id DESC LIMIT 300`, ...p));
  });
  app.get('/api/mail/inbox', need('email.send'), (req, res) => res.json(all('SELECT * FROM mail_inbox ORDER BY id DESC LIMIT 200')));
  // where to sign in to the mailbox in the browser (webmail): own setting, else known providers
  function webmailFor(acc) {
    if (!acc) return null;
    if (acc.webmail_url) return acc.webmail_url;
    const dom = String(acc.email || '').split('@')[1]?.toLowerCase() || '', host = String(acc.smtp_host || '').toLowerCase();
    if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(dom)) return 'https://outlook.live.com/mail/';
    if (/office365|outlook\.com/.test(host)) return 'https://outlook.office.com/mail/';
    if (/^(gmail|googlemail)\.com$/.test(dom) || /gmail\.com|google/.test(host)) return 'https://mail.google.com/';
    if (/^(icloud|me|mac)\.com$/.test(dom) || /mail\.me\.com/.test(host)) return 'https://www.icloud.com/mail';
    if (/^yahoo\./.test(dom) || /yahoo/.test(host)) return 'https://mail.yahoo.com/';
    if (/^gmx\./.test(dom) || /gmx/.test(host)) return 'https://www.gmx.net/';
    return null;
  }
  app.get('/api/mail/webmail', (req, res) => {
    const own = isOffice(req.user) ? userAccount(req.user.id, Number(req.query.account_id) || undefined) : null; const acc = own || companyAccount();
    res.json({ url: webmailFor(acc), email: acc?.email || null, own: !!own, has_account: !!acc });
  });
  app.get('/api/mail/status', (req, res) => res.json({ own: !!(isOffice(req.user) && userAccount(req.user.id)), company: !!companyAccount(), can_send: !!accountFor(req.user.id), pdf: c.pdfBridge.available() }));

  // ---------------- templates (Settings → Email) ----------------
  const KIND_LABEL = { invoice: 'Sending an invoice', quote: 'Sending a quotation', reminder: 'Payment reminder', appointment: 'Appointment confirmation', workorder: 'Work order completed', letter: 'Sending a letter (dunning)', customer_form: 'New customer form' };
  app.get('/api/mail/templates', role('admin'), (req, res) => {
    const s = getSettings();
    res.json(tpl.KINDS.map((k) => { const d = tpl.defaultMail(k, s.language); return { kind: k, label: KIND_LABEL[k], subject: s[`mail_tpl_${k}_subject`] || '', body: s[`mail_tpl_${k}_body`] || '', default_subject: d.subject, default_body: d.body }; }));
  });
  app.put('/api/mail/templates', role('admin'), wrap((req, res) => {
    const st = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const t of req.body.templates || []) if (tpl.KINDS.includes(t.kind)) { st.run(`mail_tpl_${t.kind}_subject`, String(t.subject || '')); st.run(`mail_tpl_${t.kind}_body`, String(t.body || '')); }
    res.json({ ok: true });
  }));

  // ---------------- automatic emails ----------------
  async function autoSend(kind, entityType, entityId, user, attachKeys) {
    const m = compose(kind, entityType, entityId, user);
    if (!m.to) { log(entityType === 'appointment' ? 'workorder' : entityType, entityId, null, 'automatic email not sent', 'no email address known for the customer'); return null; }
    if (m.ref && get("SELECT 1 FROM mail_log WHERE ref=? AND status='sent'", m.ref)) return null; // already confirmed (e.g. several mechanics on one visit)
    try { return await sendMail({ user, to: m.to, subject: m.subject, body: m.body, attachments: await buildAttachments(attachKeys || [], entityType, entityId), kind, entity_type: entityType, entity_id: entityId, customer_id: m.customer_id, ref: m.ref }); }
    catch (e) { console.error('auto mail', e.message); return null; }
  }
  // planning several mechanics for one visit gives ONE confirmation (listing all of them): wait a moment
  // after the last appointment of that visit before sending
  const pendingConfirm = new Map();
  const confirmDelay = () => Number(process.env.FIELDPLAN_CONFIRM_DELAY_MS) || 30000;
  c.hooks.appointmentCreated = (id, user) => {
    if (getSettings().mail_auto_appointment !== '1') return;
    const a = get('SELECT workorder_id, kind, start FROM appointments WHERE id=?', id);
    if (!a || !a.workorder_id || a.kind === 'absence' || !accountFor(user?.id)) return;
    const ref = `appointment:${a.workorder_id}:${String(a.start).slice(0, 16)}`;
    if (pendingConfirm.has(ref)) clearTimeout(pendingConfirm.get(ref));
    pendingConfirm.set(ref, setTimeout(() => {
      pendingConfirm.delete(ref);
      if (get('SELECT 1 FROM appointments WHERE id=?', id)) autoSend('appointment', 'appointment', id, user);
    }, confirmDelay()));
  };
  c.hooks.workorderSigned = (id, user) => {
    if (getSettings().mail_auto_workorder !== '1') return;
    const sender = isOffice(user) ? user : (get('SELECT * FROM users WHERE id=(SELECT created_by FROM workorders WHERE id=?)', id) || null);
    if (!accountFor(sender?.id)) return;
    autoSend('workorder', 'workorder', id, sender, ['doc:workorder:' + id]);
  };

  // ---------------- reading replies (IMAP) ----------------
  // key recognition from the metadata: our own header, our Message-ID in In-Reply-To / References, or [FP-KEY] in the subject
  function findKey({ subject, headers }) {
    const h = String(headers || '');
    let m = h.match(/^x-fieldplan-key:\s*([A-Z0-9]{6,16})/im); if (m) return m[1].toUpperCase();
    m = h.match(/<fp-([a-z0-9]{6,16})\./i); if (m) return m[1].toUpperCase();
    m = String(subject || '').match(/\[FP-([A-Z0-9]{6,16})\]/i); if (m) return m[1].toUpperCase();
    return null;
  }
  c.mailHandlers = c.mailHandlers || [];
  // default handler: a reply to a mail FieldPlan sent → stored as .eml attachment with the record it was about
  function storeReply(key, parsed, raw, accId) {
    const sent = get('SELECT * FROM mail_log WHERE key=? ORDER BY id DESC LIMIT 1', key);
    if (!sent) return null;
    let type = sent.entity_type, id = sent.entity_id;
    if (type === 'appointment') { type = 'workorder'; id = get('SELECT workorder_id w FROM appointments WHERE id=?', id)?.w; }
    if (type === 'letter') { type = 'customer'; id = sent.customer_id; }
    if (!type || !id) { type = sent.customer_id ? 'customer' : null; id = sent.customer_id; }
    let attId = null;
    if (type && id) {
      const stored = crypto.randomBytes(16).toString('hex') + '.eml';
      fs.writeFileSync(path.join(c.UPLOAD_DIR, stored), raw);
      const name = `Reply - ${String(parsed.subject || 'email').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}.eml`;
      attId = insert('attachments', { entity_type: type, entity_id: id, stored_name: stored, original_name: name, mime: 'message/rfc822', size: raw.length, kind: 'file', caption: null,
        meta_json: JSON.stringify({ email_subject: parsed.subject || '', email_from: parsed.from?.text || '', email_date: parsed.date ? new Date(parsed.date).toISOString() : '' }), uploaded_by: null });
      log(type, id, null, 'email reply received', `${parsed.from?.text || ''}: ${parsed.subject || ''}`);
    }
    return { handled_as: 'reply', entity_type: type, entity_id: id, attachment_id: attId };
  }
  async function handleIncoming(acc, key, parsed, raw) {
    for (const fn of c.mailHandlers) { const r = await fn(key, parsed, raw); if (r) return r; }
    return storeReply(key, parsed, raw, acc?.id);
  }
  c.handleIncomingMail = handleIncoming; c.findMailKey = findKey; c.sendMail = sendMail; c.composeMail = compose; c.mailAccountFor = accountFor; c.buildMailAttachments = buildAttachments;
  c.recordIncoming = async (acc, raw) => {
    const { simpleParser } = require('mailparser');
    const parsed = await simpleParser(raw);
    const headerText = raw.toString('utf8').split(/\r?\n\r?\n/)[0];
    const key = findKey({ subject: parsed.subject, headers: headerText });
    const mid = parsed.messageId || crypto.createHash('sha1').update(raw).digest('hex');
    if (!key || get('SELECT 1 FROM mail_inbox WHERE message_id=?', mid)) return null;
    const known = get('SELECT 1 FROM mail_log WHERE key=?', key) || (c.knownMailKey && c.knownMailKey(key));
    if (!known) return null;
    const r = (await handleIncoming(acc, key, parsed, raw)) || {};
    insert('mail_inbox', { account_id: acc?.id || null, message_id: mid, key, from_addr: parsed.from?.text || '', subject: parsed.subject || '', received_at: parsed.date ? new Date(parsed.date).toISOString().slice(0, 19).replace('T', ' ') : nowStr(),
      entity_type: r.entity_type || null, entity_id: r.entity_id || null, handled_as: r.handled_as || 'ignored', attachment_id: r.attachment_id || null });
    return r;
  };

  async function imapClient(acc) {
    const { ImapFlow } = require('imapflow');
    const sec = acc.imap_security || (Number(acc.imap_port) === 143 ? 'starttls' : 'ssl');
    const auth = acc.auth_type === 'oauth' && acc.oauth_refresh_enc
      ? { user: acc.email, accessToken: await oauthAccessToken(acc) }
      : { user: acc.username || acc.email, pass: dec(acc.password_enc) };
    return new ImapFlow({ host: acc.imap_host, port: Number(acc.imap_port) || (sec === 'ssl' ? 993 : 143), secure: sec === 'ssl', doSTARTTLS: sec === 'starttls' ? true : sec === 'none' ? false : undefined,
      auth, logger: false, socketTimeout: 60000, connectionTimeout: 20000 });
  }
  async function imapTest(acc) { const cl = await imapClient(acc); await cl.connect(); await cl.logout(); }
  let checking = false;
  async function checkInboxes() {
    if (checking) return; checking = true;
    try {
      for (const acc of all('SELECT * FROM mail_accounts WHERE imap_enabled=1 AND active=1')) {
        const cl = await imapClient(acc);
        try {
          await cl.connect();
          const lock = await cl.getMailboxLock('INBOX');
          try {
            const since = new Date(Date.now() - 14 * 864e5);
            const cand = [];
            for await (const msg of cl.fetch({ since }, { uid: true, envelope: true, headers: ['x-fieldplan-key', 'in-reply-to', 'references'] })) {
              const key = findKey({ subject: msg.envelope?.subject, headers: msg.headers ? msg.headers.toString('utf8') : '' });
              if (key && !get('SELECT 1 FROM mail_inbox WHERE message_id=?', msg.envelope?.messageId || '')) cand.push(msg.uid);
            }
            for (const uid of cand) { const m = await cl.fetchOne(uid, { source: true }, { uid: true }); if (m?.source) await c.recordIncoming(acc, m.source); }
          } finally { lock.release(); }
          await cl.logout();
          run('UPDATE mail_accounts SET last_check=?, last_error=NULL WHERE id=?', nowStr(), acc.id);
        } catch (e) { run('UPDATE mail_accounts SET last_check=?, last_error=? WHERE id=?', nowStr(), friendlyMailError(e), acc.id); try { await cl.logout(); } catch {} }
      }
    } finally { checking = false; }
  }
  app.post('/api/mail/check', need('email.send', 'customer_forms'), wrap(async (req, res) => { await checkInboxes(); res.json({ ok: true, accounts: all('SELECT id, email, last_check, last_error FROM mail_accounts WHERE imap_enabled=1') }); }));
  // incoming mail can also be dropped in as an .eml file (e.g. from Outlook) — handled exactly like a mail from the inbox
  app.post('/api/mail/incoming', need('email.send', 'customer_forms'), require('express').raw({ type: '*/*', limit: '30mb' }), wrap(async (req, res) => {
    const r = await c.recordIncoming(null, Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || '')));
    if (!r) return res.status(400).json({ error: 'This email was not recognised as a reply to a FieldPlan email or form (no FieldPlan key found), or it was already processed.' });
    res.json({ ok: true, ...r });
  }));
  const minutes = () => Math.max(1, Number(getSettings().mail_check_minutes) || 5);
  const loop = () => setTimeout(() => { checkInboxes().catch((e) => console.error('imap', e.message)).finally(loop); }, minutes() * 60e3).unref();
  if (process.env.FIELDPLAN_NO_IMAP !== '1') loop();
}
module.exports = { register, webmailComposeUrl };
