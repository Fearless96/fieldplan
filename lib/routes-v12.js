// Manuals (knowledge base), password vault, printable data sheets
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const render = require('./render');

module.exports = function register(app, c) {
  const { db, all, get, run, insert, update, pick, wrap, need, can, role, isOffice, getSettings, nowStr, log } = c;

  db.exec(`
  CREATE TABLE IF NOT EXISTS manual_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, category TEXT, body TEXT,
    audience TEXT DEFAULT 'all', pinned INTEGER DEFAULT 0, sort INTEGER DEFAULT 0,
    created_by INTEGER, updated_by INTEGER, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS vault_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, category TEXT, username TEXT, url TEXT,
    secret_enc TEXT, notes_enc TEXT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    object_id INTEGER REFERENCES objects(id) ON DELETE SET NULL,
    visibility TEXT DEFAULT 'office',
    created_by INTEGER, updated_by INTEGER, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS vault_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER, user_id INTEGER, action TEXT, ip TEXT, created_at TEXT DEFAULT (datetime('now'))
  );`);

  // ======================= manuals =======================
  if (get('SELECT COUNT(*) c FROM manual_articles').c === 0) seedManual();
  const canSeeArticle = (u, a) => a.audience !== 'office' || isOffice(u);
  app.get('/api/manuals', (req, res) => {
    const q = `%${req.query.q || ''}%`;
    res.json(all(`SELECT id,title,category,audience,pinned,updated_at,folder_id,source_url,(SELECT COUNT(*) FROM attachments t WHERE t.entity_type='manual' AND t.entity_id=manual_articles.id) files FROM manual_articles WHERE (title LIKE ? OR body LIKE ? OR category LIKE ?) ORDER BY pinned DESC, category, sort, title`, q, q, q).filter((a) => canSeeArticle(req.user, a)));
  });
  app.get('/api/manuals/:id', (req, res) => {
    const a = get('SELECT m.*, u.name updated_by_name FROM manual_articles m LEFT JOIN users u ON u.id=m.updated_by WHERE m.id=?', req.params.id);
    if (!a || !canSeeArticle(req.user, a)) return res.status(404).json({ error: 'Not found' });
    a.attachments = all("SELECT id, original_name, mime, size FROM attachments WHERE entity_type='manual' AND entity_id=? ORDER BY id", a.id);
    res.json(a);
  });
  const ART = ['title', 'category', 'body', 'audience', 'pinned', 'sort', 'folder_id', 'source_url'];
  // the folder decides the category text (kept for search and older screens)
  const withFolder = (d) => { if (d.folder_id === '' || d.folder_id === 0) d.folder_id = null; if (d.folder_id) { const f = get('SELECT name FROM manual_folders WHERE id=?', d.folder_id); if (!f) throw Object.assign(new Error('Folder not found'), { status: 400, field: 'folder_id' }); d.category = f.name; } return d; };
  app.post('/api/manuals', need('manuals.edit'), wrap((req, res) => {
    const d = withFolder(pick(req.body, ART)); if (!d.title) return res.status(400).json({ error: 'Title is required', field: 'title' });
    res.json({ id: insert('manual_articles', { ...d, created_by: req.user.id, updated_by: req.user.id }) });
  }));
  app.put('/api/manuals/:id', need('manuals.edit'), wrap((req, res) => { update('manual_articles', req.params.id, { ...withFolder(pick(req.body, ART)), updated_by: req.user.id, updated_at: nowStr() }); res.json({ ok: true }); }));
  app.delete('/api/manuals/:id', need('manuals.edit'), wrap((req, res) => { run('DELETE FROM manual_articles WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // ======================= password vault =======================
  // AES-256-GCM. The key lives in the data folder (vault.key) and is included in every backup.
  const keyFile = path.join(c.DATA_DIR, 'vault.key');
  let KEY = null;
  const key = () => {
    if (KEY) return KEY;
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    KEY = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    return KEY;
  };
  const enc = (text) => {
    if (text === undefined || text === null || text === '') return null;
    const iv = crypto.randomBytes(12); const ci = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const data = Buffer.concat([ci.update(String(text), 'utf8'), ci.final()]);
    return ['v1', iv.toString('base64'), ci.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  };
  const dec = (blob) => {
    if (!blob) return '';
    const [, iv, tag, data] = blob.split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64')); d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  };
  if (!db.prepare('PRAGMA table_info(vault_entries)').all().some((x) => x.name === 'user_id')) db.exec('ALTER TABLE vault_entries ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  key();
  const vlog = (req, id, action) => run('INSERT INTO vault_log (entry_id,user_id,action,ip) VALUES (?,?,?,?)', id, req.user.id, action, String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || ''));
  const LIST = `SELECT v.id, v.title, v.category, v.username, v.url, v.customer_id, v.object_id, v.user_id, v.visibility, v.updated_at, v.created_by, (v.secret_enc IS NOT NULL) has_secret, (v.notes_enc IS NOT NULL) has_notes,
    c.name customer_name, o.name object_name, p.name person_name, u.name updated_by_name FROM vault_entries v LEFT JOIN customers c ON c.id=v.customer_id LEFT JOIN objects o ON o.id=v.object_id LEFT JOIN users p ON p.id=v.user_id LEFT JOIN users u ON u.id=v.updated_by`;
  // Passwords can be linked to work orders. A mechanic only sees an entry that belongs to the SAME work address
  // (location) as a work order they are on, and only when it is linked to that work order or shared with mechanics.
  db.exec('CREATE TABLE IF NOT EXISTS vault_wo_links (entry_id INTEGER REFERENCES vault_entries(id) ON DELETE CASCADE, workorder_id INTEGER REFERENCES workorders(id) ON DELETE CASCADE, created_by INTEGER, created_at TEXT DEFAULT (datetime(\'now\')), PRIMARY KEY (entry_id, workorder_id))');
  const ON_WO = '(EXISTS (SELECT 1 FROM workorder_mechanics m WHERE m.workorder_id=w.id AND m.user_id=?) OR EXISTS (SELECT 1 FROM appointments a WHERE a.workorder_id=w.id AND a.user_id=?))';
  const canSeePersonal = (user, e) => user.id === e.user_id || user.id === e.created_by || user.role === 'admin';
  function mechanicMay(user, e, woId) {
    if (!can(user, 'm.vault') || !e.object_id || e.visibility === 'personal') return false;
    return !!get(`SELECT 1 FROM workorders w WHERE w.object_id=? ${woId ? 'AND w.id=' + Number(woId) : ''} AND ${ON_WO}
      AND (? = 'mechanics' OR EXISTS (SELECT 1 FROM vault_wo_links k WHERE k.entry_id=? AND k.workorder_id=w.id)) LIMIT 1`, e.object_id, user.id, user.id, e.visibility, e.id);
  }
  const mayView = (user, e) => (e.visibility === 'personal' ? canSeePersonal(user, e) : isOffice(user) ? can(user, 'vault.view') : mechanicMay(user, e));
  // what shows in the vault list: office entries for office staff, personal entries only to the person (+ creator/admin)
  const mayList = (user, e) => (e.visibility === 'personal' ? canSeePersonal(user, e) : isOffice(user));
  app.get('/api/vault', need('vault.view'), (req, res) => {
    const q = `%${req.query.q || ''}%`;
    const where = ['(v.title LIKE ? OR v.category LIKE ? OR v.username LIKE ? OR c.name LIKE ? OR o.name LIKE ? OR p.name LIKE ?)'];
    const params = [q, q, q, q, q, q];
    if (req.query.object_id) where.push('v.object_id=' + Number(req.query.object_id));
    if (req.query.user_id) where.push('v.user_id=' + Number(req.query.user_id));
    res.json(all(`${LIST} WHERE ${where.join(' AND ')} ORDER BY v.category, v.title`, ...params).filter((e) => mayList(req.user, e)));
  });
  app.get('/api/workorders/:id/vault', (req, res) => {
    const w = get('SELECT id, object_id, customer_id FROM workorders WHERE id=?', req.params.id);
    if (!w || !c.mechanicCanSeeWO(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
    const linked = new Set(all('SELECT entry_id FROM vault_wo_links WHERE workorder_id=?', w.id).map((x) => x.entry_id));
    if (isOffice(req.user)) {
      if (!can(req.user, 'vault.view')) return res.json([]);
      // office: every entry of this work address (linkable) and of the customer in general (for information)
      const rows = all(`${LIST} WHERE (v.object_id=? OR (v.customer_id=? AND v.object_id IS NULL)) ORDER BY v.title`, w.object_id || -1, w.customer_id || -1);
      return res.json(rows.map((e) => ({ ...e, linked: linked.has(e.id), linkable: !!w.object_id && e.object_id === w.object_id })));
    }
    // mechanic: only this work address, and only linked / shared entries
    const rows = w.object_id ? all(`${LIST} WHERE v.object_id=? ORDER BY v.title`, w.object_id) : [];
    res.json(rows.filter((e) => linked.has(e.id) || (e.visibility === 'mechanics' && can(req.user, 'm.vault'))).filter(() => can(req.user, 'm.vault')).map((e) => ({ ...e, linked: linked.has(e.id) })));
  });
  app.put('/api/workorders/:id/vault-links', need(['workorders.edit', 'vault.view']), wrap((req, res) => {
    const w = get('SELECT id, object_id FROM workorders WHERE id=?', req.params.id);
    if (!w) return res.status(404).json({ error: 'Work order not found' });
    const ids = (req.body.entry_ids || []).map(Number).filter(Boolean);
    if (ids.length && !w.object_id) return res.status(400).json({ error: 'Link a work address (object / location) to this work order first: passwords can only be shared for the address where the work takes place.' });
    for (const id of ids) {
      const e = get('SELECT id, title, object_id, visibility FROM vault_entries WHERE id=?', id);
      if (!e || e.object_id !== w.object_id) return res.status(400).json({ error: `"${e ? e.title : 'This password'}" belongs to another address and cannot be shared on this work order.` });
      if (e.visibility === 'personal') return res.status(400).json({ error: `"${e.title}" is a personal password and cannot be shared on a work order.` });
    }
    const before = all('SELECT entry_id FROM vault_wo_links WHERE workorder_id=?', w.id).map((x) => x.entry_id);
    run('DELETE FROM vault_wo_links WHERE workorder_id=?', w.id);
    for (const id of ids) run('INSERT OR IGNORE INTO vault_wo_links (entry_id, workorder_id, created_by) VALUES (?,?,?)', id, w.id, req.user.id);
    for (const id of ids.filter((x) => !before.includes(x))) vlog(req, id, 'shared on work order ' + w.id);
    for (const id of before.filter((x) => !ids.includes(x))) vlog(req, id, 'removed from work order ' + w.id);
    res.json({ ok: true, linked: ids.length });
  }));
  app.post('/api/vault/:id/reveal', wrap((req, res) => {
    const e = get('SELECT * FROM vault_entries WHERE id=?', req.params.id);
    if (!e || !mayView(req.user, e)) return res.status(403).json({ error: 'No permission' });
    vlog(req, e.id, 'viewed');
    res.json({ secret: dec(e.secret_enc), notes: dec(e.notes_enc) });
  }));
  const VCOLS = ['title', 'category', 'username', 'url', 'customer_id', 'object_id', 'user_id', 'visibility'];
  const vdata = (body) => {
    const d = pick(body, VCOLS);
    for (const k of ['customer_id', 'object_id', 'user_id']) if (d[k] === '' || d[k] === undefined) d[k] = d[k] === undefined ? undefined : (Number(d[k]) || null);
    if (d.visibility && !['office', 'mechanics', 'personal'].includes(d.visibility)) d.visibility = 'office';
    if (d.visibility === 'personal' && d.user_id === undefined && body.user_id === undefined) {} // keep existing person on edit
    if (body.secret !== undefined) d.secret_enc = enc(body.secret);
    if (body.notes !== undefined) d.notes_enc = enc(body.notes);
    for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
    return d;
  };
  // a personal password must belong to a person
  const checkPersonal = (d, existing) => { if ((d.visibility === 'personal' || (existing && existing.visibility === 'personal' && d.visibility === undefined)) && !(d.user_id || existing?.user_id)) throw Object.assign(new Error('Choose the person this password belongs to'), { field: 'user_id', status: 400 }); };
  // people to link a password to (names only; office staff with vault access)
  app.get('/api/people', need('vault.view'), (req, res) => res.json(all("SELECT id, name, role FROM users WHERE active=1 ORDER BY role='mechanic', name")));
  app.post('/api/vault', need('vault.edit'), wrap((req, res) => {
    const d = vdata(req.body); if (!d.title) return res.status(400).json({ error: 'Title is required', field: 'title' });
    checkPersonal(d, null);
    const id = insert('vault_entries', { ...d, created_by: req.user.id, updated_by: req.user.id });
    vlog(req, id, 'created'); res.json({ id });
  }));
  app.put('/api/vault/:id', need('vault.edit'), wrap((req, res) => {
    const d = vdata(req.body); checkPersonal(d, get('SELECT visibility, user_id FROM vault_entries WHERE id=?', req.params.id));
    update('vault_entries', req.params.id, { ...d, updated_by: req.user.id, updated_at: nowStr() });
    vlog(req, Number(req.params.id), req.body.secret !== undefined ? 'password changed' : 'updated'); res.json({ ok: true });
  }));
  app.delete('/api/vault/:id', need('vault.edit'), wrap((req, res) => { vlog(req, Number(req.params.id), 'deleted'); run('DELETE FROM vault_entries WHERE id=?', req.params.id); res.json({ ok: true }); }));
  app.get('/api/vault/:id/log', role('admin'), (req, res) => res.json(all('SELECT l.*, u.name user_name FROM vault_log l LEFT JOIN users u ON u.id=l.user_id WHERE entry_id=? ORDER BY l.id DESC LIMIT 200', req.params.id)));

  // ======================= printable data sheets =======================
  function sheetHtml(form, m, { blank = false } = {}) {
    const fields = JSON.parse(form.fields_json || '[]');
    const data = m ? JSON.parse(m.data_json || '{}') : {};
    const s = getSettings();
    const tpl = get("SELECT * FROM templates WHERE doc_type='workorder' ORDER BY is_default DESC LIMIT 1") || { primary_color: '#1f4e8c' };
    const t = { ...tpl, primary_color: form.color || tpl.primary_color };
    const esc = render.esc;
    render.setDocLang(s.language); const D = render.docLabel;
    const value = (f) => {
      if (blank) return f.type === 'checkbox' ? '☐' : '';
      const v = data[f.key];
      if (f.type === 'checkbox') return v ? '☑ ' + D('yes') : '☐';
      if (v === undefined || v === null || v === '') return '';
      return esc(v).replace(/\n/g, '<br>') + (f.unit ? ' ' + esc(f.unit) : '');
    };
    const span = (f) => ({ third: 2, half: 3, twothirds: 4 }[f.width] || 6);
    const cells = fields.map((f) => {
      if (f.type === 'heading') return `<div class="ds-h" style="grid-column:span 6">${esc(f.label)}</div>`;
      if (f.type === 'note') return `<div class="ds-note" style="grid-column:span 6">${esc(f.label)}</div>`;
      const big = f.type === 'textarea' || f.type === 'signature';
      return `<div class="ds-f" style="grid-column:span ${span(f)}"><div class="ds-l">${esc(f.label)}${f.unit && blank ? ` (${esc(f.unit)})` : ''}</div><div class="ds-v ${big ? 'big' : ''}">${value(f)}</div></div>`;
    }).join('');
    const obj = m?.object_id ? get('SELECT o.*, c.name customer_name FROM objects o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?', m.object_id) : null;
    const wo = m?.workorder_id ? get('SELECT number FROM workorders WHERE id=?', m.workorder_id) : null;
    const logo = t.logo_attachment_id ? `<img src="/files/${t.logo_attachment_id}" style="max-height:60px;max-width:200px">` : '';
    const body = `<div class="page"><div class="content">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px">${logo}<div style="text-align:right;flex:1"><strong style="font-size:14px">${esc(s.company_name)}</strong><br>${esc(s.company_address)}, ${esc(s.company_zip)} ${esc(s.company_city)}<br>${esc(s.company_phone)}</div></div>
      <h1 style="margin-top:18px">${esc(form.sheet_title || form.name)}</h1>
      ${form.description ? `<div class="muted" style="margin-bottom:8px">${esc(form.description)}</div>` : ''}
      <table class="meta" style="width:100%;margin-bottom:10px"><tr>${m?.label ? `<td>${D('Label')}</td><td><b>${esc(m.label)}</b></td>` : ''}${obj ? `<td>${D('Location')}</td><td><b>${esc(obj.name)}</b><br>${esc(obj.address || '')} ${esc(obj.city || '')}${obj.customer_name ? '<br>' + esc(obj.customer_name) : ''}</td>` : ''}
        ${wo ? `<td>${D('Work order')}</td><td>${esc(wo.number)}</td>` : ''}<td>${D('Date')}</td><td>${m ? esc((m.updated_at || '').slice(0, 10).split('-').reverse().join('-')) : '____-____-______'}</td></tr></table>
      <div class="ds-grid">${cells}</div>
      ${form.footer_note ? `<div class="ds-note" style="margin-top:14px">${esc(form.footer_note)}</div>` : ''}
      ${form.signature_lines ? `<div class="sig"><div>${D('Mechanic (name, signature)')}</div><div>${D('Customer (name, signature)')}</div></div>` : ''}
      </div><div class="ftr" style="text-align:center;font-size:8pt;color:#666;border-top:1px solid #ccc;padding-top:6px">${esc(s.company_name)} · ${esc(s.company_website || '')}</div></div>`;
    const css = `<style>.ds-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:0;border:1px solid #bbb;border-bottom:0;border-right:0}
      .ds-f{border-right:1px solid #bbb;border-bottom:1px solid #bbb;padding:4px 7px;min-height:38px;page-break-inside:avoid}.ds-l{font-size:8pt;color:#666;text-transform:uppercase;letter-spacing:.3px}.ds-v{font-size:10.5pt;min-height:16px;font-weight:600}.ds-v.big{min-height:54px;font-weight:400}
      .ds-h{background:${esc(t.primary_color)};color:#fff;font-weight:700;padding:5px 8px;border-right:1px solid #bbb;border-bottom:1px solid #bbb}.ds-note{font-size:9pt;color:#444;padding:5px 8px;border-right:1px solid #bbb;border-bottom:1px solid #bbb;font-style:italic}</style>`;
    return render.shell(`${form.sheet_title || form.name}${m?.label ? ' - ' + m.label : ''}`, t, css + body);
  }
  app.get('/print/datasheet/:id', (req, res) => {
    const m = get('SELECT * FROM measurements WHERE id=?', req.params.id);
    if (!m) return res.status(404).send('Not found');
    if (!(m.workorder_id ? c.mechanicCanSeeWO(req.user, m.workorder_id) : c.mechanicCanSeeObject(req.user, m.object_id))) return res.status(403).send('No permission');
    const form = get('SELECT * FROM measurement_forms WHERE id=?', m.form_id) || { name: m.form_name, fields_json: JSON.stringify(Object.keys(JSON.parse(m.data_json || '{}')).map((k) => ({ key: k, label: k }))) };
    res.send(sheetHtml(form, m));
  });
  app.get('/print/datasheet-blank/:formId', (req, res) => {
    const form = get('SELECT * FROM measurement_forms WHERE id=?', req.params.formId);
    if (!form) return res.status(404).send('Not found');
    res.send(sheetHtml(form, null, { blank: true }));
  });
  app.post('/print/datasheet-preview', need('measurements.edit'), wrap((req, res) => {
    const form = { name: req.body.name || 'Data sheet', sheet_title: req.body.sheet_title, description: req.body.description, footer_note: req.body.footer_note, signature_lines: req.body.signature_lines, color: req.body.color, fields_json: JSON.stringify(req.body.fields || []) };
    res.send(sheetHtml(form, null, { blank: true }));
  }));

  // ---------- built-in FieldPlan manual ----------
  function seedManual() {
    const A = (title, category, body, audience = 'all', pinned = 0) => insert('manual_articles', { title, category, body, audience, pinned });
    A('Getting started with FieldPlan', 'FieldPlan manual', `# Getting started
FieldPlan runs on **one main computer** in the office. Other office computers (workstations), browsers and the mechanics' phones connect to it.

## First steps for the administrator
1. Fill in your company details under **Settings** (used on quotations, invoices and work orders).
2. Create a profile for every employee under **Users & permissions**. Choose the role and, where needed, switch individual permissions on or off.
3. Choose a **second backup location** under **Backups** (USB disk, NAS or OneDrive folder).
4. Switch on **Remote access** so mechanics can use FieldPlan outside the office.
5. Import your existing data under **Import data** (customers first, then objects, items and work orders).

## Light or dark
Use the selector at the top right (or *Me* in the mechanic app) to choose **Light**, **Dark** or **Automatic**.`, 'all', 1);
    A('Planning work', 'FieldPlan manual', `# Planning work
1. Create a work order (**Work orders → + New work order**) or convert an accepted quotation.
2. Open the **Planning board**. Work that still needs planning is listed on the left.
3. **Drag** a work order onto a mechanic and a day. Choose the times and save.
4. Drag appointments to move them; double-click an empty spot for a new appointment.

Customers on **payment hold** cannot be planned (unless you have permission to override).`, 'office');
    A('For mechanics: registering your work', 'FieldPlan manual', `# Registering your work
1. Open the job from **Agenda** or **Work orders**.
2. Tap **Start work**.
3. Under **Work**, fill in your **start and end time** — the hours are calculated automatically in quarters (0.25 = 15 minutes). Adjust them if you had a break.
4. Write what you did in **Work carried out** — the customer sees this.
5. Remarks for the office go in the yellow **Internal notes** field — the customer never sees that.
6. Add **materials**, **photos** and **measurements / data sheets**.
7. Let the customer **sign** on your phone.

Codes and passwords for the location (alarm, key box, Wi-Fi) are on the **Info** tab when the office has shared them with mechanics.`);
    A('Data sheets & measurements', 'FieldPlan manual', `# Data sheets & measurements
Under **Data sheets & forms** you design your own sheets: sections, fields (text, number, choice list, yes/no, date, long text), units and column widths. A live preview shows what the printed sheet looks like.

Mechanics fill in the sheets on the phone. Every filled sheet is saved with the location and can be **printed or saved as PDF**. You can also print an **empty sheet** to fill in on paper.`, 'all');
    A('Password vault', 'FieldPlan manual', `# Password vault
Store codes and passwords safely: customer Wi-Fi, alarm codes, key boxes, supplier portals.

- Everything is stored **encrypted**.
- Every time someone looks at a password, this is **logged** (who and when).
- Link an entry to a **customer or location** and choose *Visible for mechanics*: mechanics with a job at that location see it in their app.`, 'office');
    A('Backups and restoring', 'FieldPlan manual', `# Backups
FieldPlan makes a backup every 15 minutes when something changed, and copies it to your second backup location. A backup is also made before every update.

## Restoring
Go to **Backups**, choose the moment and click **Restore**. FieldPlan restarts by itself.
On a new computer: install FieldPlan as *Main computer* and use **Restore from another location** with the folder on your USB disk or NAS.`, 'office');
  }
};
