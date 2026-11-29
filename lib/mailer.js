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

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, role, isOffice, getSettings, log, nowStr, FieldError } = c;
  const { enc, dec } = secretBox(c.DATA_DIR);
  db.exec(`
  CREATE TABLE IF NOT EXISTS mail_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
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
  const defaults = { mail_auto_appointment: '0', mail_auto_workorder: '0', mail_check_minutes: '5' };
  for (const [k, v] of Object.entries(defaults)) run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', k, v);

  // ---------------- accounts ----------------
  const ACC_COLS = ['from_name', 'email', 'smtp_host', 'smtp_port', 'smtp_security', 'username', 'imap_enabled', 'imap_host', 'imap_port', 'imap_security', 'signature', 'bcc_self', 'active', 'webmail_url'];
  const pub = (a) => { if (!a) return null; const { password_enc, ...x } = a; return { ...x, has_password: !!password_enc }; };
  const companyAccount = () => get('SELECT * FROM mail_accounts WHERE is_company=1 AND active=1 ORDER BY id LIMIT 1');
  const userAccount = (uid) => get('SELECT * FROM mail_accounts WHERE user_id=? AND active=1', uid);
  const accountFor = (uid) => (uid && userAccount(uid)) || companyAccount();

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
  function saveAccount(where, body, extra) {
    const d = { ...cleanAccount(body), ...extra };
    const ex = where.company ? get('SELECT id FROM mail_accounts WHERE is_company=1 ORDER BY id LIMIT 1') : get('SELECT id FROM mail_accounts WHERE user_id=?', where.user_id);
    if (ex) { const keys = Object.keys(d); run(`UPDATE mail_accounts SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), ex.id); return ex.id; }
    return insert('mail_accounts', d);
  }
  const officeOnly = (req, res, next) => (isOffice(req.user) ? next() : res.status(403).json({ error: 'Only office users can link an email account' }));
  app.get('/api/mail/account', officeOnly, (req, res) => res.json({ account: pub(get('SELECT * FROM mail_accounts WHERE user_id=?', req.user.id)), company: !!companyAccount(), company_email: companyAccount()?.email || null }));
  app.put('/api/mail/account', officeOnly, wrap((req, res) => { const id = saveAccount({ user_id: req.user.id }, req.body, { user_id: req.user.id, is_company: 0 }); log('user', req.user.id, req.user.id, 'email account linked', req.body.email); res.json({ ok: true, id }); }));
  app.delete('/api/mail/account', officeOnly, wrap((req, res) => { run('DELETE FROM mail_accounts WHERE user_id=?', req.user.id); res.json({ ok: true }); }));
  app.get('/api/mail/company-account', role('admin'), (req, res) => res.json(pub(get('SELECT * FROM mail_accounts WHERE is_company=1 ORDER BY id LIMIT 1'))));
  app.put('/api/mail/company-account', role('admin'), wrap((req, res) => res.json({ ok: true, id: saveAccount({ company: true }, req.body, { is_company: 1, user_id: null }) })));
  app.delete('/api/mail/company-account', role('admin'), wrap((req, res) => { run('DELETE FROM mail_accounts WHERE is_company=1'); res.json({ ok: true }); }));
  // the administrator can link an account for another user
  app.get('/api/users/:id/mail-account', role('admin'), (req, res) => res.json(pub(get('SELECT * FROM mail_accounts WHERE user_id=?', req.params.id))));
  app.put('/api/users/:id/mail-account', role('admin'), wrap((req, res) => res.json({ ok: true, id: saveAccount({ user_id: Number(req.params.id) }, req.body, { user_id: Number(req.params.id), is_company: 0 }) })));
  app.delete('/api/users/:id/mail-account', role('admin'), wrap((req, res) => { run('DELETE FROM mail_accounts WHERE user_id=?', req.params.id); res.json({ ok: true }); }));

  function transportFor(acc) {
    const sec = acc.smtp_security || 'starttls';
    return nodemailer.createTransport({
      host: acc.smtp_host, port: Number(acc.smtp_port) || 587, secure: sec === 'ssl', requireTLS: sec === 'starttls', ignoreTLS: sec === 'none',
      auth: acc.username && acc.password_enc ? { user: acc.username, pass: dec(acc.password_enc) } : undefined,
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 45000
    });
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
    const stored = req.body.which === 'company' && req.user.role === 'admin' ? get('SELECT * FROM mail_accounts WHERE is_company=1 LIMIT 1') : (req.body.which === 'user' && req.user.role === 'admin' && req.body.user_id ? get('SELECT * FROM mail_accounts WHERE user_id=?', req.body.user_id) : get('SELECT * FROM mail_accounts WHERE user_id=?', req.user.id));
    const acc = { ...(stored || {}), ...cleanAccount({ ...req.body }) };
    if (!acc.password_enc && stored?.password_enc) acc.password_enc = stored.password_enc;
    const out = { smtp: null, imap: null };
    try { await transportFor(acc).verify(); out.smtp = { ok: true }; } catch (e) { out.smtp = { ok: false, error: friendlyMailError(e) }; }
    if (out.smtp.ok && req.body.send_test) {
      try { await transportFor(acc).sendMail({ from: fromHeader(acc), to: acc.email, subject: 'FieldPlan test', text: 'This is a test message from FieldPlan. Your email account works.' }); out.smtp.sent = true; } catch (e) { out.smtp = { ok: false, error: friendlyMailError(e) }; }
    }
    if (acc.imap_enabled) { try { await imapTest(acc); out.imap = { ok: true }; } catch (e) { out.imap = { ok: false, error: friendlyMailError(e) }; } }
    res.json(out);
  }));
  const fromHeader = (acc) => (acc.from_name ? { name: acc.from_name, address: acc.email } : acc.email);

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
  function compose(kind, entityType, entityId, user) {
    const x = context(kind, entityType, entityId, user);
    const t = templateFor(kind);
    let subject = tpl.fill(t.subject, x.vars) || x.subjectFallback;
    let body = tpl.fill(t.body, x.vars);
    return { kind, entity_type: entityType, entity_id: Number(entityId) || null, to: x.to, cc: '', subject, body, attachments: x.attach,
      from: x.account ? `${x.account.from_name ? x.account.from_name + ' <' + x.account.email + '>' : x.account.email}${x.account.is_company ? ' (company account)' : ''}` : null, customer_id: x.customer?.id || null, ref: x.ref };
  }
  app.get('/api/mail/compose', need('email.send'), wrap((req, res) => res.json(compose(String(req.query.kind || 'forward'), String(req.query.entity_type || ''), Number(req.query.entity_id) || 0, req.user))));

  // ---------------- sending ----------------
  const newKey = () => crypto.randomBytes(5).toString('hex').toUpperCase();
  const splitAddr = (s) => String(s || '').split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);
  const validAddr = (a) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(a);
  async function sendMail({ user, to, cc, subject, body, attachments = [], kind = 'forward', entity_type = null, entity_id = null, customer_id = null, key = null, ref = null, extraText = '' }) {
    const acc = accountFor(user?.id);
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
      const info = await transportFor(acc).sendMail({ from: fromHeader(acc), to: toList, cc: ccList.length ? ccList : undefined, bcc: acc.bcc_self ? acc.email : undefined,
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
    const r = await sendMail({ user: req.user, to: b.to, cc: b.cc, subject: b.subject, body: b.body, attachments, kind: b.kind, entity_type: b.entity_type || null, entity_id: Number(b.entity_id) || null, customer_id: b.customer_id || null, ref: b.ref || null });
    if (b.kind === 'invoice' && b.entity_type === 'invoice') run("UPDATE invoices SET status='sent' WHERE id=? AND status='draft'", b.entity_id);
    if (b.kind === 'quote' && b.entity_type === 'quote') run("UPDATE quotes SET status='sent' WHERE id=? AND status='draft'", b.entity_id);
    for (const fn of c.mailSentHandlers || []) { try { fn({ ...b, ...r, user: req.user }); } catch (e) { console.error(e); } }
    res.json(r);
  }));
  app.get('/api/mail/log', need('email.send'), (req, res) => {
    const where = []; const p = [];
    if (req.query.entity_type) { where.push('l.entity_type=? AND l.entity_id=?'); p.push(req.query.entity_type, Number(req.query.entity_id)); }
    if (req.query.customer_id) { where.push('l.customer_id=?'); p.push(Number(req.query.customer_id)); }
    res.json(all(`SELECT l.id, l.key, l.from_addr, l.to_addr, l.cc, l.subject, l.kind, l.entity_type, l.entity_id, l.status, l.error, l.attachments, l.created_at, u.name user_name FROM mail_log l LEFT JOIN users u ON u.id=l.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.id DESC LIMIT 300`, ...p));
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
    const own = isOffice(req.user) ? userAccount(req.user.id) : null; const acc = own || companyAccount();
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

  function imapClient(acc) {
    const { ImapFlow } = require('imapflow');
    const sec = acc.imap_security || (Number(acc.imap_port) === 143 ? 'starttls' : 'ssl');
    return new ImapFlow({ host: acc.imap_host, port: Number(acc.imap_port) || (sec === 'ssl' ? 993 : 143), secure: sec === 'ssl', doSTARTTLS: sec === 'starttls' ? true : sec === 'none' ? false : undefined,
      auth: { user: acc.username || acc.email, pass: dec(acc.password_enc) }, logger: false, socketTimeout: 60000, connectionTimeout: 20000 });
  }
  async function imapTest(acc) { const cl = imapClient(acc); await cl.connect(); await cl.logout(); }
  let checking = false;
  async function checkInboxes() {
    if (checking) return; checking = true;
    try {
      for (const acc of all('SELECT * FROM mail_accounts WHERE imap_enabled=1 AND active=1')) {
        const cl = imapClient(acc);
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
module.exports = { register };
