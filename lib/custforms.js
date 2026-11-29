// New customer forms: a form you design yourself, sent by email with a unique key (FP-XXXXXXXXXX).
// The customer fills it in online (link) or simply replies to the email. Replies are recognised by the key in
// the email metadata (In-Reply-To / References carry our Message-ID with the key; the subject carries [FP-KEY])
// and processed automatically: a customer (and work location) is created or updated.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const tpl = require('./mail-templates');

const TARGETS = {
  'customer.name': 'Customer: name / company name', 'customer.contact': 'Customer: contact person', 'customer.email': 'Customer: email', 'customer.phone': 'Customer: phone',
  'customer.address': 'Customer: address', 'customer.zip': 'Customer: postal code', 'customer.city': 'Customer: city', 'customer.country': 'Customer: country',
  'customer.vat_number': 'Customer: VAT number', 'customer.coc_number': 'Customer: CoC number', 'customer.iban': 'Customer: IBAN',
  'object.name': 'Location: name', 'object.address': 'Location: address', 'object.zip': 'Location: postal code', 'object.city': 'Location: city',
  'object.contact_name': 'Location: on-site contact', 'object.contact_phone': 'Location: on-site phone', 'object.contact_email': 'Location: on-site email',
  'object.access_info': 'Location: access / key / parking', 'object.object_type': 'Location: type of installation', 'object.brand': 'Location: brand', 'object.model': 'Location: model / type',
  notes: 'Remarks (added to the customer notes)'
};
const F = (key, label, maps_to, extra = {}) => ({ key, label, maps_to, type: 'text', required: false, ...extra });
const DEFAULT_FIELDS = [
  F('name', 'Name / company name', 'customer.name', { required: true }), F('contact', 'Contact person', 'customer.contact'),
  F('email', 'Email', 'customer.email', { type: 'email', required: true }), F('phone', 'Phone', 'customer.phone', { type: 'tel', required: true }),
  F('address', 'Address', 'customer.address', { required: true }), F('zip', 'Postal code', 'customer.zip', { required: true }), F('city', 'City', 'customer.city', { required: true }),
  F('vat', 'VAT number (businesses)', 'customer.vat_number'), F('coc', 'Chamber of Commerce number (businesses)', 'customer.coc_number'),
  F('waddr', 'Work address (if different)', 'object.address'), F('wzip', 'Work address postal code', 'object.zip'), F('wcity', 'Work address city', 'object.city'),
  F('wcontact', 'On-site contact person', 'object.contact_name'), F('wphone', 'On-site phone', 'object.contact_phone'),
  F('access', 'Access / key / parking information', 'object.access_info', { type: 'textarea' }), F('remarks', 'Remarks', 'notes', { type: 'textarea' })
];

function register(app, c) {
  const { db, all, get, run, insert, update, wrap, need, getSettings, log, nowStr, FieldError } = c;
  db.exec(`
  CREATE TABLE IF NOT EXISTS customer_forms (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, intro TEXT, thanks TEXT, fields_json TEXT DEFAULT '[]',
    create_object INTEGER DEFAULT 1, active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS form_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, form_id INTEGER, email TEXT, name TEXT, customer_id INTEGER,
    status TEXT DEFAULT 'sent', source TEXT, answers_json TEXT, missing_json TEXT, created_customer_id INTEGER, created_object_id INTEGER,
    sent_at TEXT, received_at TEXT, processed_at TEXT, created_by INTEGER, error TEXT, created_at TEXT DEFAULT (datetime('now'))
  );`);
  if (get('SELECT COUNT(*) n FROM customer_forms').n === 0) {
    insert('customer_forms', { name: 'New customer', intro: 'Please fill in your details so we can plan the work and send the invoice to the right address. Fields marked * are required.', thanks: 'Thank you! We have received your details.', fields_json: JSON.stringify(DEFAULT_FIELDS), create_object: 1 });
  }
  const parseFields = (f) => { try { return JSON.parse(f.fields_json || '[]'); } catch { return []; } };
  const newKey = () => crypto.randomBytes(5).toString('hex').toUpperCase();

  // ---------------- designer ----------------
  app.get('/api/customer-forms', need('customer_forms'), (req, res) => res.json({ forms: all('SELECT * FROM customer_forms ORDER BY active DESC, name').map((f) => ({ ...f, fields: parseFields(f) })), targets: TARGETS }));
  function cleanForm(b) {
    const name = String(b.name || '').trim(); if (!name) throw new FieldError('name', 'Give the form a name');
    const fields = (Array.isArray(b.fields) ? b.fields : []).map((f, i) => ({
      key: String(f.key || 'f' + (i + 1)).replace(/[^\w-]/g, '').slice(0, 30) || 'f' + (i + 1), label: String(f.label || '').trim().replace(/:/g, '').slice(0, 120),
      type: ['text', 'textarea', 'email', 'tel', 'date', 'number', 'select', 'checkbox'].includes(f.type) ? f.type : 'text',
      required: !!f.required, maps_to: TARGETS[f.maps_to] ? f.maps_to : 'notes', options: f.type === 'select' ? String(f.options || '').slice(0, 1000) : undefined, help: String(f.help || '').slice(0, 300) || undefined
    })).filter((f) => f.label);
    if (!fields.length) throw new FieldError(null, 'Add at least one field to the form');
    if (!fields.some((f) => f.maps_to === 'customer.name')) throw new FieldError(null, 'One field must be linked to "Customer: name / company name" — otherwise no customer can be created');
    const seen = new Set(); for (const f of fields) { while (seen.has(f.key)) f.key += '_'; seen.add(f.key); }
    const labels = new Set(); for (const f of fields) { if (labels.has(f.label.toLowerCase())) throw new FieldError(null, `Two fields are called "${f.label}" — every field needs its own name (replies by email are read by field name)`); labels.add(f.label.toLowerCase()); }
    return { name, intro: b.intro || '', thanks: b.thanks || '', fields_json: JSON.stringify(fields), create_object: b.create_object ? 1 : 0, active: b.active === undefined ? 1 : (b.active ? 1 : 0) };
  }
  app.post('/api/customer-forms', need('customer_forms'), wrap((req, res) => res.json({ id: insert('customer_forms', cleanForm(req.body)) })));
  app.put('/api/customer-forms/:id', need('customer_forms'), wrap((req, res) => { update('customer_forms', req.params.id, cleanForm(req.body)); res.json({ ok: true }); }));
  app.delete('/api/customer-forms/:id', need('customer_forms'), wrap((req, res) => { run('UPDATE customer_forms SET active=0 WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // ---------------- sending ----------------
  const publicBase = () => String(getSettings().public_url || '').replace(/\/+$/, '');
  const formLink = (key) => (publicBase() ? `${publicBase()}/form/${key}` : '');
  // the block the customer can fill in when replying by email
  function emailBlock(form, key) {
    const fields = parseFields(form);
    return `===== ${form.name} · FP-${key} =====\n` + fields.map((f) => `${f.label}${f.required ? ' *' : ''}: `).join('\n') + '\n===== end =====';
  }
  function compose(form, { name, email }, user) {
    const s = getSettings();
    const t = { subject: s.mail_tpl_customer_form_subject || tpl.defaultMail('customer_form', s.language).subject, body: s.mail_tpl_customer_form_body || tpl.defaultMail('customer_form', s.language).body };
    const acc = c.mailAccountFor?.(user?.id);
    const vars = { contact: name || '', customer_name: name || '', company_name: s.company_name, sender_name: acc?.from_name || user?.name || s.company_name, form_link: '{{form_link}}' };
    vars.form_link_text = publicBase() ? tpl.fill(tpl.formLinkText(s.language), { form_link: '{{form_link}}' }) : '';
    return { subject: tpl.fill(t.subject, vars), body: tpl.fill(t.body, vars).replace(/\n{3,}/g, '\n\n'), has_link: !!publicBase() };
  }
  app.get('/api/customer-forms/:id/compose', need('customer_forms'), (req, res) => {
    const f = get('SELECT * FROM customer_forms WHERE id=?', req.params.id); if (!f) return res.status(404).json({ error: 'Form not found' });
    res.json({ ...compose(f, { name: req.query.name, email: req.query.email }, req.user), block_preview: emailBlock(f, 'XXXXXXXXXX') });
  });
  app.post('/api/customer-forms/:id/send', need('customer_forms'), wrap(async (req, res) => {
    const f = get('SELECT * FROM customer_forms WHERE id=? AND active=1', req.params.id); if (!f) throw new FieldError('form_id', 'Choose a form');
    const email = String(req.body.email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new FieldError('email', 'Enter the email address of the (new) customer');
    const key = newKey();
    const m = compose(f, { name: req.body.name, email }, req.user);
    const subject = `${req.body.subject || m.subject} [FP-${key}]`;
    const body = String(req.body.body || m.body).replace(/\{\{form_link\}\}/g, formLink(key));
    const rid = insert('form_requests', { key, form_id: f.id, email, name: req.body.name || null, customer_id: Number(req.body.customer_id) || null, status: 'sent', sent_at: nowStr(), created_by: req.user.id });
    try {
      await c.sendMail({ user: req.user, to: email, subject, body, extraText: emailBlock(f, key), kind: 'customer_form', entity_type: Number(req.body.customer_id) ? 'customer' : null, entity_id: Number(req.body.customer_id) || null, customer_id: Number(req.body.customer_id) || null, key });
    } catch (e) { run('DELETE FROM form_requests WHERE id=?', rid); throw e; }
    res.json({ ok: true, id: rid, key, link: formLink(key) });
  }));
  // a link without email (e.g. to send by WhatsApp or text message)
  app.post('/api/customer-forms/:id/link', need('customer_forms'), wrap((req, res) => {
    const f = get('SELECT * FROM customer_forms WHERE id=? AND active=1', req.params.id); if (!f) throw new FieldError('form_id', 'Choose a form');
    if (!publicBase()) throw new FieldError(null, 'A link only works from outside the office when remote access is switched on (System → Remote access). You can still send the form by email: the customer can reply to it.');
    const key = newKey();
    insert('form_requests', { key, form_id: f.id, email: req.body.email || null, name: req.body.name || null, customer_id: Number(req.body.customer_id) || null, status: 'sent', sent_at: nowStr(), created_by: req.user.id, source: 'link' });
    res.json({ key, link: formLink(key) });
  }));
  app.get('/api/customer-forms/requests/list', need('customer_forms'), (req, res) => res.json(all(`SELECT r.*, f.name form_name, c.name customer_name, u.name created_by_name FROM form_requests r LEFT JOIN customer_forms f ON f.id=r.form_id
    LEFT JOIN customers c ON c.id=COALESCE(r.created_customer_id, r.customer_id) LEFT JOIN users u ON u.id=r.created_by ORDER BY CASE r.status WHEN 'review' THEN 0 WHEN 'received' THEN 1 ELSE 2 END, r.id DESC LIMIT 300`).map((r) => ({ ...r, answers: JSON.parse(r.answers_json || '{}'), missing: JSON.parse(r.missing_json || '[]') }))));
  app.get('/api/customer-forms/requests/count', need('customer_forms'), (req, res) => res.json({ review: get("SELECT COUNT(*) n FROM form_requests WHERE status='review'").n, processed_today: get("SELECT COUNT(*) n FROM form_requests WHERE status='processed' AND processed_at >= date('now')").n }));
  // office corrects the answers / processes a form that missed required fields
  app.post('/api/customer-forms/requests/:id/process', need('customer_forms'), wrap((req, res) => {
    const r = get('SELECT * FROM form_requests WHERE id=?', req.params.id); if (!r) return res.status(404).json({ error: 'Not found' });
    const answers = req.body.answers || JSON.parse(r.answers_json || '{}');
    res.json(processAnswers(r, answers, r.source || 'email', { force: true, user: req.user }));
  }));
  app.delete('/api/customer-forms/requests/:id', need('customer_forms'), wrap((req, res) => { run('DELETE FROM form_requests WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // ---------------- processing ----------------
  const truthy = (v) => /^(1|y|yes|ja|j|x|true|on|si|sí|oui|tak|✓|✔)$/i.test(String(v || '').trim());
  function processAnswers(r, answers, source, { force = false, user = null } = {}) {
    const form = get('SELECT * FROM customer_forms WHERE id=?', r.form_id);
    const fields = form ? parseFields(form) : [];
    const clean = {};
    for (const f of fields) {
      let v = answers[f.key];
      if (v === undefined || v === null) continue;
      v = f.type === 'checkbox' ? (truthy(v) ? 'yes' : '') : String(v).trim().slice(0, f.type === 'textarea' ? 4000 : 400);
      if (v) clean[f.key] = v;
    }
    const missing = fields.filter((f) => f.required && !clean[f.key]).map((f) => f.label);
    const emailField = fields.find((f) => f.maps_to === 'customer.email');
    if (emailField && clean[emailField.key] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean[emailField.key])) missing.push(emailField.label + ' (not a valid email address)');
    const base = { answers_json: JSON.stringify(clean), missing_json: JSON.stringify(missing), received_at: r.received_at || nowStr(), source };
    if (missing.length && !force) { update('form_requests', r.id, { ...base, status: 'review' }); log('customer', r.customer_id || 0, null, 'customer form needs checking', `${r.key}: missing ${missing.join(', ')}`); return { status: 'review', missing }; }
    const cust = {}, obj = {}, notes = [];
    for (const f of fields) {
      const v = clean[f.key]; if (!v) continue;
      const [kind, col] = f.maps_to.split('.');
      if (kind === 'customer') cust[col] = v; else if (kind === 'object') obj[col] = v; else notes.push(`${f.label}: ${v}`);
    }
    if (!cust.name) cust.name = r.name || cust.contact || cust.email || r.email || 'New customer';
    if (!cust.email && r.email) cust.email = r.email;
    let cid = r.customer_id || (cust.email && get('SELECT id FROM customers WHERE lower(email)=lower(?) ORDER BY id LIMIT 1', cust.email)?.id) || null;
    const noteText = notes.length ? `Customer form ${r.key} (${new Date().toLocaleDateString('nl-NL')}):\n${notes.join('\n')}` : null;
    if (cid) {
      const ex = get('SELECT notes FROM customers WHERE id=?', cid);
      if (!ex) cid = null;
      else { const upd = { ...cust }; if (noteText) upd.notes = [ex.notes, noteText].filter(Boolean).join('\n\n'); update('customers', cid, upd); }
    }
    let created = false;
    if (!cid) {
      const n = get('SELECT COUNT(*) c FROM customers').c + 1;
      cid = insert('customers', { ...cust, number: `${getSettings().customer_prefix || 'REL'}-${String(n).padStart(4, '0')}`, notes: noteText });
      created = true;
    }
    let oid = null;
    const hasObj = Object.values(obj).some(Boolean);
    if (hasObj || (form?.create_object && created)) {
      const o = { customer_id: cid, address: obj.address || cust.address || null, zip: obj.zip || cust.zip || null, city: obj.city || cust.city || null, ...obj };
      o.name = obj.name || [cust.name, o.address].filter(Boolean).join(' — ');
      if (!o.address && !hasObj) o.address = cust.address;
      const same = o.address && get('SELECT id FROM objects WHERE customer_id=? AND lower(address)=lower(?) AND COALESCE(zip,\'\')=COALESCE(?,\'\')', cid, o.address, o.zip || '');
      if (same) { oid = same.id; const { customer_id, name, ...rest } = o; update('objects', oid, Object.fromEntries(Object.entries(rest).filter(([, v]) => v))); }
      else { o.code = `OBJ-${String(get('SELECT COALESCE(MAX(id),0)+1 n FROM objects').n).padStart(4, '0')}`; oid = insert('objects', o); }
    }
    update('form_requests', r.id, { ...base, status: 'processed', processed_at: nowStr(), created_customer_id: cid, created_object_id: oid, missing_json: JSON.stringify(missing) });
    log('customer', cid, user?.id || null, created ? 'created from customer form' : 'updated from customer form', `${form?.name || ''} ${r.key} (${source})`);
    return { status: 'processed', customer_id: cid, object_id: oid, created, missing };
  }
  // read "Label: value" lines from an email reply (quoted lines "> " are skipped; the first filled-in value wins)
  function parseReply(form, text) {
    const fields = parseFields(form);
    const out = {};
    const lines = String(text || '').split(/\r?\n/);
    for (const raw of lines) {
      if (/^\s*>/.test(raw)) continue;
      const line = raw.replace(/^[\s*_]+/, '');
      for (const f of fields) {
        if (out[f.key]) continue;
        const re = new RegExp('^' + f.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\*?[*_]*\\s*:\\s*(.*)$', 'i');
        const m = line.match(re);
        if (m && m[1].trim() && !/^=+/.test(m[1].trim())) out[f.key] = m[1].trim().replace(/[*_]+$/, '').trim();
      }
    }
    return out;
  }
  c.knownMailKey = (key) => !!get('SELECT 1 FROM form_requests WHERE key=?', key);
  c.mailHandlers = c.mailHandlers || [];
  c.mailHandlers.unshift(async (key, parsed, raw) => {
    const r = get('SELECT * FROM form_requests WHERE key=?', key);
    if (!r) return null;
    const form = get('SELECT * FROM customer_forms WHERE id=?', r.form_id);
    if (r.status === 'processed') return { handled_as: 'customer_form_duplicate', entity_type: 'customer', entity_id: r.created_customer_id };
    const answers = parseReply(form, parsed.text || '');
    if (!r.email && parsed.from?.value?.[0]?.address) r.email = parsed.from.value[0].address;
    const out = processAnswers(r, answers, 'email');
    const cid = out.customer_id || r.customer_id;
    let attId = null;
    if (cid) {
      const stored = crypto.randomBytes(16).toString('hex') + '.eml';
      fs.writeFileSync(path.join(c.UPLOAD_DIR, stored), raw);
      attId = insert('attachments', { entity_type: 'customer', entity_id: cid, stored_name: stored, original_name: `Customer form ${r.key}.eml`, mime: 'message/rfc822', size: raw.length, kind: 'file',
        meta_json: JSON.stringify({ email_subject: parsed.subject || '', email_from: parsed.from?.text || '' }), uploaded_by: null });
    }
    return { handled_as: 'customer_form_' + out.status, entity_type: cid ? 'customer' : null, entity_id: cid, attachment_id: attId };
  });
  c.parseFormReply = parseReply;

  // ---------------- public form (no login; reachable through remote access) ----------------
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function page(title, inner) {
    const s = getSettings();
    return `<!doctype html><html lang="${esc(s.language || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="robots" content="noindex">
    <style>body{font-family:Segoe UI,system-ui,Arial,sans-serif;background:#eef2f6;margin:0;color:#1d2b3a}.box{max-width:620px;margin:24px auto;background:#fff;border-radius:10px;padding:24px;box-shadow:0 4px 20px rgba(0,0,0,.08)}
    h1{font-size:22px;margin:0 0 6px;color:#1d3b5a}.co{color:#5b6b7b;font-size:14px;margin-bottom:16px}label{display:block;margin:12px 0}label span{display:block;font-size:13px;color:#4a5a6a;margin-bottom:4px}
    input,textarea,select{width:100%;box-sizing:border-box;padding:10px;border:1px solid #c9d3de;border-radius:6px;font:inherit}textarea{min-height:80px}label.ck{display:flex;gap:8px;align-items:center}label.ck input{width:auto}
    .help{font-size:12px;color:#7a8896;margin-top:3px}button{background:#2f7fc1;color:#fff;border:0;border-radius:6px;padding:12px 20px;font-size:16px;cursor:pointer;margin-top:10px}.err{color:#b3261e;font-size:13px}
    .ok{font-size:17px;line-height:1.5}</style></head><body><div class="box">${inner}</div></body></html>`;
  }
  function loadRequest(key) {
    const r = get('SELECT * FROM form_requests WHERE key=?', String(key || '').toUpperCase());
    if (!r) return null;
    const ageDays = (Date.now() - new Date(String(r.created_at).replace(' ', 'T') + 'Z').getTime()) / 864e5;
    return { r, expired: ageDays > 90, form: get('SELECT * FROM customer_forms WHERE id=?', r.form_id) };
  }
  app.get('/form/:key', (req, res) => {
    const x = loadRequest(req.params.key); const s = getSettings();
    res.set('Cache-Control', 'no-store');
    if (!x || !x.form) return res.status(404).send(page('Form', '<h1>Form not found</h1><p>This link is not (or no longer) valid.</p>'));
    if (x.r.status === 'processed') return res.send(page(x.form.name, `<h1>${esc(x.form.name)}</h1><p class="ok">${esc(x.form.thanks || 'Thank you, we have received your details.')}</p>`));
    if (x.expired) return res.send(page(x.form.name, '<h1>This link has expired</h1><p>Please contact us for a new form.</p>'));
    const ans = JSON.parse(x.r.answers_json || '{}');
    const fields = parseFields(x.form);
    const input = (f) => {
      const v = ans[f.key] ?? (f.maps_to === 'customer.email' ? x.r.email : f.maps_to === 'customer.name' ? x.r.name : '') ?? '';
      const req1 = f.required ? 'required' : '';
      if (f.type === 'textarea') return `<textarea name="${esc(f.key)}" ${req1}>${esc(v)}</textarea>`;
      if (f.type === 'select') return `<select name="${esc(f.key)}" ${req1}><option value=""></option>${String(f.options || '').split(',').map((o) => o.trim()).filter(Boolean).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      return `<input name="${esc(f.key)}" type="${f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}" value="${esc(v)}" ${req1}>`;
    };
    res.send(page(x.form.name, `<h1>${esc(x.form.name)}</h1><div class="co">${esc(s.company_name)}</div>${x.form.intro ? `<p>${esc(x.form.intro).replace(/\n/g, '<br>')}</p>` : ''}
      ${x.r.status === 'review' ? `<p class="err">Some required fields were still missing. Please complete the form.</p>` : ''}
      <form method="post" action="/form/${esc(x.r.key)}">${fields.map((f) => (f.type === 'checkbox' ? `<label class="ck"><input type="checkbox" name="${esc(f.key)}" value="yes" ${ans[f.key] ? 'checked' : ''}> ${esc(f.label)}${f.required ? ' *' : ''}</label>`
        : `<label><span>${esc(f.label)}${f.required ? ' *' : ''}</span>${input(f)}${f.help ? `<div class="help">${esc(f.help)}</div>` : ''}</label>`)).join('')}
      <button type="submit">Send</button></form><p class="help" style="margin-top:18px">Reference FP-${esc(x.r.key)}</p>`));
  });
  app.post('/form/:key', require('express').urlencoded({ extended: false, limit: '200kb' }), (req, res) => {
    const x = loadRequest(req.params.key);
    if (!x || !x.form || x.expired) return res.status(404).send(page('Form', '<h1>Form not found</h1><p>This link is not (or no longer) valid.</p>'));
    if (x.r.status === 'processed') return res.redirect(303, '/form/' + x.r.key);
    const out = processAnswers(x.r, req.body || {}, 'web');
    if (out.status === 'review') return res.redirect(303, '/form/' + x.r.key);
    res.send(page(x.form.name, `<h1>${esc(x.form.name)}</h1><p class="ok">${esc(x.form.thanks || 'Thank you, we have received your details.')}</p>`));
  });
}
module.exports = { register, DEFAULT_FIELDS };
