// Extra modules: measurement forms & technical data, customer payment hold, password reset, data import
const multer = require('multer');
const crypto = require('crypto');
const { readXlsx } = require('./xlsx');

module.exports = function register(app, c) {
  const { all, get, run, insert, update, pick, wrap, need, can, role, isOffice, getSettings, nextNumber, tx, log, nowStr, today, bcrypt } = c;

  // ======================= measurement forms =======================
  app.get('/api/measurement-forms', (req, res) => res.json(all(`SELECT * FROM measurement_forms ${req.query.all === '1' ? '' : 'WHERE active=1'} ORDER BY sort, name`)));
  // keep a position (0-100 %) placed on a scanned/blank document background, when present
  const pct = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n * 100) / 100)) : undefined; };
  const cleanFields = (fields) => (Array.isArray(fields) ? fields : []).filter((f) => f && f.label).map((f, i) => ({
    key: f.key || 'f' + crypto.randomBytes(4).toString('hex'), label: String(f.label).slice(0, 100),
    type: ['text', 'number', 'select', 'checkbox', 'textarea', 'date', 'heading', 'note'].includes(f.type) ? f.type : 'text',
    unit: f.unit ? String(f.unit).slice(0, 20) : undefined,
    width: ['full', 'twothirds', 'half', 'third'].includes(f.width) ? f.width : undefined,
    required: f.required ? true : undefined,
    options: f.type === 'select' ? (Array.isArray(f.options) ? f.options : String(f.options || '').split(',')).map((o) => String(o).trim()).filter(Boolean) : undefined,
    // placement on a scanned-document background (percentages of the image box)
    x: pct(f.x), y: pct(f.y), w: pct(f.w), h: pct(f.h)
  }));
  app.post('/api/measurement-forms', need('measurements.edit'), wrap((req, res) => {
    if (!req.body.name) return res.status(400).json({ error: 'Name is required', field: 'name' });
    const scan = req.body.sheet_type === 'scan';
    res.json({ id: insert('measurement_forms', { name: req.body.name, description: req.body.description || '', fields_json: JSON.stringify(cleanFields(req.body.fields)), sort: Number(req.body.sort) || 0, sheet_title: req.body.sheet_title || null, footer_note: req.body.footer_note || null, signature_lines: req.body.signature_lines ? 1 : 0, color: req.body.color || null, sheet_type: scan ? 'scan' : 'fields', background_attachment_id: req.body.background_attachment_id || null }) });
  }));
  app.put('/api/measurement-forms/:id', need('measurements.edit'), wrap((req, res) => {
    const d = pick(req.body, ['name', 'description', 'active', 'sort', 'sheet_title', 'footer_note', 'signature_lines', 'color', 'sheet_type', 'background_attachment_id']);
    if (d.name === '') return res.status(400).json({ error: 'Name is required', field: 'name' });
    if (req.body.fields) d.fields_json = JSON.stringify(cleanFields(req.body.fields));
    update('measurement_forms', req.params.id, d); res.json({ ok: true });
  }));
  // Upload a blank/scanned document image as the background of a data sheet. Stored like any other
  // attachment (served via /files/:id); the form is switched to sheet_type 'scan'.
  const path = require('path');
  const bgUpload = multer({
    storage: multer.diskStorage({ destination: c.UPLOAD_DIR, filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase().replace(/[^.\w]/g, '')) }),
    limits: { fileSize: 25 * 1024 * 1024 }
  });
  app.post('/api/measurement-forms/:id/background', need('measurements.edit'), bgUpload.single('file'), wrap((req, res) => {
    const form = get('SELECT * FROM measurement_forms WHERE id=?', req.params.id);
    if (!form) return res.status(404).json({ error: 'Data sheet not found' });
    if (!req.file || !/^image\//.test(req.file.mimetype)) return res.status(400).json({ error: 'Please choose an image (photo or scan) of the document' });
    const attId = insert('attachments', { entity_type: 'measurement_form', entity_id: form.id, stored_name: req.file.filename, original_name: req.file.originalname, mime: req.file.mimetype, size: req.file.size, kind: 'file', uploaded_by: req.user.id });
    update('measurement_forms', form.id, { background_attachment_id: attId, sheet_type: 'scan' });
    res.json({ attachment_id: attId });
  }));

  // ======================= measurements / technical data =======================
  const MEAS_SELECT = 'SELECT m.*, u.name user_name, w.number wo_number FROM measurements m LEFT JOIN users u ON u.id=m.user_id LEFT JOIN workorders w ON w.id=m.workorder_id';
  app.get('/api/objects/:id/measurements', (req, res) => {
    if (!c.mechanicCanSeeObject(req.user, req.params.id)) return res.status(403).json({ error: 'No permission' });
    res.json(all(`${MEAS_SELECT} WHERE m.object_id=? ORDER BY m.updated_at DESC`, req.params.id));
  });
  app.post('/api/workorders/:id/measurements', wrap((req, res) => {
    const office = isOffice(req.user);
    if (!c.mechanicCanSeeWO(req.user, req.params.id) || !can(req.user, office ? 'measurements.edit' : 'm.measurements')) return res.status(403).json({ error: 'No permission' });
    const w = get('SELECT id, object_id FROM workorders WHERE id=?', req.params.id);
    const form = req.body.form_id ? get('SELECT * FROM measurement_forms WHERE id=?', req.body.form_id) : null;
    for (const f of JSON.parse(form?.fields_json || '[]')) if (f.required && (req.body.data?.[f.key] === undefined || req.body.data?.[f.key] === '' || req.body.data?.[f.key] === null)) return res.status(400).json({ error: `"${f.label}" is required`, field: 'mf:' + f.key });
    const id = insert('measurements', { workorder_id: w.id, object_id: w.object_id, form_id: form?.id || null, form_name: form?.name || req.body.form_name || 'Measurement', label: req.body.label || '', data_json: JSON.stringify(req.body.data || {}), customer_visible: req.body.customer_visible ? 1 : 0, user_id: req.user.id });
    log('workorder', w.id, req.user.id, 'measurement added', form?.name || '');
    res.json({ id });
  }));
  app.post('/api/objects/:id/measurements', need('measurements.edit'), wrap((req, res) => {
    const form = req.body.form_id ? get('SELECT * FROM measurement_forms WHERE id=?', req.body.form_id) : null;
    res.json({ id: insert('measurements', { object_id: req.params.id, form_id: form?.id || null, form_name: form?.name || 'Measurement', label: req.body.label || '', data_json: JSON.stringify(req.body.data || {}), customer_visible: req.body.customer_visible ? 1 : 0, user_id: req.user.id }) });
  }));
  const canEditMeas = (user, m) => (isOffice(user) ? can(user, 'measurements.edit') : m.user_id === user.id && can(user, 'm.measurements'));
  app.put('/api/measurements/:id', wrap((req, res) => {
    const m = get('SELECT * FROM measurements WHERE id=?', req.params.id);
    if (!m || !canEditMeas(req.user, m)) return res.status(403).json({ error: 'No permission' });
    const d = pick(req.body, ['label', 'customer_visible']);
    if (req.body.data) d.data_json = JSON.stringify(req.body.data);
    d.updated_at = nowStr();
    update('measurements', m.id, d); res.json({ ok: true });
  }));
  app.delete('/api/measurements/:id', wrap((req, res) => {
    const m = get('SELECT * FROM measurements WHERE id=?', req.params.id);
    if (!m || !canEditMeas(req.user, m)) return res.status(403).json({ error: 'No permission' });
    run('DELETE FROM measurements WHERE id=?', m.id); res.json({ ok: true });
  }));

  // ======================= customer payment hold =======================
  app.post('/api/customers/:id/hold', need('customers.hold'), wrap((req, res) => {
    const on = req.body.on_hold ? 1 : 0;
    run('UPDATE customers SET on_hold=?, hold_reason=?, hold_since=?, hold_by=?, hold_auto=0 WHERE id=?', on, on ? (req.body.reason || 'Unpaid invoices') : null, on ? nowStr() : null, on ? req.user.id : null, req.params.id);
    log('customer', req.params.id, req.user.id, on ? 'put on payment hold' : 'payment hold released', req.body.reason || '');
    res.json({ ok: true });
  }));
  // Overview: customers on hold + customers with long overdue invoices (candidates)
  app.get('/api/holds', need('customers.hold', 'invoices.view'), (req, res) => {
    const days = Number(getSettings().auto_hold_days) || 30;
    const overdue = {};
    for (const i of c.openInvoices()) {
      if (!i.due_date || i.status === 'draft') continue;
      const late = Math.floor((Date.now() - new Date(i.due_date + 'T00:00').getTime()) / 864e5);
      if (late <= 0) continue;
      const o = (overdue[i.customer_id] ||= { amount: 0, invoices: [], max_days: 0 });
      o.amount += i.open_amount; o.invoices.push(i.number); o.max_days = Math.max(o.max_days, late);
    }
    const customers = all('SELECT c.id, c.number, c.name, c.city, c.on_hold, c.hold_reason, c.hold_since, c.hold_auto, u.name hold_by_name FROM customers c LEFT JOIN users u ON u.id=c.hold_by');
    res.json({
      threshold_days: days,
      on_hold: customers.filter((x) => x.on_hold).map((x) => ({ ...x, overdue: overdue[x.id] || null })),
      candidates: customers.filter((x) => !x.on_hold && overdue[x.id]).map((x) => ({ ...x, overdue: overdue[x.id] })).sort((a, b) => b.overdue.max_days - a.overdue.max_days)
    });
  });
  // Automatic hold / release (runs every hour)
  function autoHold() {
    const st = getSettings();
    const days = Number(st.auto_hold_days) || 0;
    const late = new Map();
    for (const i of c.openInvoices()) {
      if (!i.due_date || i.status === 'draft' || !i.customer_id) continue;
      const d = Math.floor((Date.now() - new Date(i.due_date + 'T00:00').getTime()) / 864e5);
      if (d > (late.get(i.customer_id)?.d ?? -1)) late.set(i.customer_id, { d, number: i.number });
    }
    if (days > 0) {
      for (const [cid, x] of late) {
        if (x.d < days) continue;
        const r = run("UPDATE customers SET on_hold=1, hold_auto=1, hold_since=?, hold_reason=? WHERE id=? AND (on_hold IS NULL OR on_hold=0)", nowStr(), `Automatic: invoice ${x.number} is ${x.d} days overdue`, cid);
        if (r.changes) log('customer', cid, null, 'automatic payment hold', x.number);
      }
    }
    if (st.auto_release_on_payment === '1') {
      for (const cu of all('SELECT id FROM customers WHERE on_hold=1 AND hold_auto=1')) {
        const x = late.get(cu.id);
        if (!x || (days > 0 && x.d < days)) { run('UPDATE customers SET on_hold=0, hold_auto=0, hold_reason=NULL, hold_since=NULL WHERE id=?', cu.id); log('customer', cu.id, null, 'payment hold released automatically (paid)'); }
      }
    }
  }
  setTimeout(() => { try { autoHold(); } catch (e) { console.error('auto-hold', e); } }, 5000);
  setInterval(() => { try { autoHold(); } catch (e) { console.error('auto-hold', e); } }, 3600e3).unref();
  app.post('/api/holds/run', need('customers.hold'), wrap((req, res) => { autoHold(); res.json({ ok: true }); }));

  // ======================= admin: reset password =======================
  app.post('/api/users/:id/reset-password', role('admin'), wrap((req, res) => {
    const u = get('SELECT id, name FROM users WHERE id=?', req.params.id);
    if (!u) return res.status(404).json({ error: 'Not found' });
    const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const pwd = req.body.password ? String(req.body.password) : Array.from(crypto.randomBytes(10), (b) => alphabet[b % alphabet.length]).join('');
    if (pwd.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const mustChange = req.body.must_change === undefined ? 1 : (req.body.must_change ? 1 : 0);
    run('UPDATE users SET password_hash=?, must_change_password=? WHERE id=?', bcrypt.hashSync(pwd, 10), mustChange, u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
    log('user', u.id, req.user.id, 'password reset by administrator');
    res.json({ ok: true, password: pwd, must_change: !!mustChange });
  }));

  // ======================= data import (CSV / Excel, e.g. exports from Admicom/Admicon) =======================
  const FIELDS = {
    customers: [
      ['external_ref', 'External ID', ['id', 'extern id', 'external id']], ['number', 'Customer number', ['relatienummer', 'relatienr', 'klantnummer', 'klantnr', 'debiteurnummer', 'debiteur', 'customer number', 'nummer', 'code']],
      ['name', 'Name *', ['naam', 'bedrijfsnaam', 'relatienaam', 'klantnaam', 'name', 'company', 'firma']], ['contact', 'Contact person', ['contactpersoon', 'contact', 'tav', 't a v', 'aanhef naam']],
      ['email', 'Email', ['email', 'e mail', 'emailadres', 'e mailadres', 'mail']], ['phone', 'Phone', ['telefoon', 'telefoonnummer', 'tel', 'mobiel', 'gsm', 'phone']],
      ['street', 'Street', ['straat', 'street']], ['house_number', 'House number', ['huisnummer', 'huisnr', 'nr', 'number house']], ['address', 'Address (street + no.)', ['adres', 'address', 'bezoekadres', 'straat en huisnummer']],
      ['zip', 'Postal code', ['postcode', 'zip', 'zipcode', 'postal code']], ['city', 'City', ['plaats', 'woonplaats', 'stad', 'city', 'vestigingsplaats']], ['country', 'Country', ['land', 'country']],
      ['vat_number', 'VAT number', ['btw nummer', 'btwnummer', 'btw', 'vat', 'vat number']], ['coc_number', 'CoC number', ['kvk', 'kvk nummer', 'kvknummer', 'coc']],
      ['iban', 'IBAN', ['iban', 'rekeningnummer', 'bankrekening']], ['bic', 'BIC', ['bic']], ['payment_days', 'Payment term (days)', ['betalingstermijn', 'betaaltermijn', 'payment term']],
      ['notes', 'Notes', ['opmerking', 'opmerkingen', 'notities', 'memo', 'notes']]],
    objects: [
      ['external_ref', 'External ID', ['id', 'extern id']], ['code', 'Object code', ['objectnummer', 'objectcode', 'object nr', 'installatienummer', 'objectnr', 'code']],
      ['name', 'Object name *', ['objectnaam', 'object', 'omschrijving', 'installatie', 'naam', 'name']], ['customer', 'Customer (number or name)', ['relatienummer', 'relatie', 'klantnummer', 'klant', 'debiteur', 'customer']],
      ['object_type', 'Type', ['soort', 'objectsoort', 'type installatie', 'objecttype', 'categorie']], ['street', 'Street', ['straat']], ['house_number', 'House number', ['huisnummer', 'huisnr']],
      ['address', 'Address', ['adres', 'installatieadres', 'objectadres', 'address']], ['zip', 'Postal code', ['postcode', 'zip']], ['city', 'City', ['plaats', 'woonplaats', 'city']],
      ['contact_name', 'On-site contact', ['contactpersoon', 'contact']], ['contact_phone', 'Contact phone', ['telefoon', 'tel', 'mobiel']], ['brand', 'Brand', ['merk', 'fabrikaat', 'brand']],
      ['model', 'Model', ['model', 'type', 'typenummer']], ['serial_number', 'Serial number', ['serienummer', 'serie nr', 'serial']], ['install_date', 'Installation date', ['installatiedatum', 'plaatsingsdatum', 'datum installatie']],
      ['warranty_until', 'Warranty until', ['garantie tot', 'garantiedatum']], ['maintenance_interval', 'Maintenance interval', ['onderhoudsinterval', 'interval']], ['next_maintenance', 'Next maintenance', ['volgend onderhoud', 'volgende onderhoudsdatum', 'onderhoudsdatum']],
      ['access_info', 'Access information', ['toegang', 'sleutel', 'bereikbaarheid']], ['notes', 'Notes', ['opmerking', 'opmerkingen', 'notities']]],
    items: [
      ['code', 'Item code', ['artikelnummer', 'artikelcode', 'artikel nr', 'artnr', 'code', 'sku']], ['name', 'Name *', ['omschrijving', 'artikelomschrijving', 'naam', 'name', 'description']],
      ['description', 'Long description', ['uitgebreide omschrijving', 'lange omschrijving', 'specificatie']], ['category', 'Category', ['artikelgroep', 'groep', 'categorie', 'category']],
      ['unit', 'Unit', ['eenheid', 'unit']], ['price', 'Sales price', ['verkoopprijs', 'prijs', 'adviesprijs', 'price']], ['cost', 'Cost price', ['inkoopprijs', 'kostprijs', 'cost']],
      ['vat_rate', 'VAT %', ['btw', 'btw percentage', 'btw tarief', 'vat']], ['stock', 'Stock', ['voorraad', 'stock']], ['supplier', 'Supplier', ['leverancier', 'supplier']], ['ean', 'EAN', ['ean', 'barcode', 'ean code']]],
    workorders: [
      ['external_ref', 'External work order no.', ['werkbonnummer', 'werkbon', 'werkbon nr', 'ordernummer', 'opdrachtnummer', 'id']], ['title', 'Title *', ['omschrijving', 'korte omschrijving', 'onderwerp', 'titel', 'title']],
      ['description', 'Description / instructions', ['werkomschrijving', 'uitgebreide omschrijving', 'toelichting', 'storing', 'instructie', 'description']],
      ['customer', 'Customer (number or name)', ['relatienummer', 'relatie', 'klantnummer', 'klant', 'debiteur', 'customer']], ['object', 'Object (code)', ['objectnummer', 'objectcode', 'object', 'installatie']],
      ['address', 'Work address (if no object)', ['adres', 'werkadres', 'uitvoeradres']], ['order_type', 'Type', ['soort', 'type', 'werksoort', 'soort werk']], ['status', 'Status', ['status']], ['priority', 'Priority', ['prioriteit', 'priority', 'urgentie']],
      ['reference', 'Customer reference', ['referentie', 'uw referentie', 'kenmerk', 'po']], ['date', 'Planned date', ['datum', 'uitvoerdatum', 'geplande datum', 'plandatum', 'date']],
      ['start_time', 'Start time', ['starttijd', 'begintijd', 'van', 'start']], ['end_time', 'End time', ['eindtijd', 'tot', 'end']], ['mechanic', 'Mechanic (username or name)', ['monteur', 'uitvoerder', 'medewerker', 'technicus', 'mechanic']]]
  };
  const norm = (h) => String(h || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function suggest(entity, headers) {
    const map = {}; const used = new Set();
    for (const [key, , aliases] of FIELDS[entity]) {
      const cands = [key.replace(/_/g, ' '), ...aliases].map(norm);
      let idx = headers.findIndex((h, i) => !used.has(i) && cands.includes(norm(h)));
      if (idx < 0) idx = headers.findIndex((h, i) => !used.has(i) && cands.some((a) => a.length > 3 && norm(h).includes(a)));
      if (idx >= 0) { map[key] = idx; used.add(idx); }
    }
    return map;
  }
  const uploads = new Map(); // token → { headers, rows, name, ts }
  const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
  app.post('/api/import/preview', need('import'), memUpload.single('file'), wrap((req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file' });
    let rows;
    const name = req.file.originalname || '';
    if (/\.xlsx$/i.test(name)) rows = readXlsx(req.file.buffer);
    else if (/\.xls$/i.test(name)) return res.status(400).json({ error: 'Old .xls format: open it in Excel and save as .xlsx or .csv first' });
    else {
      let text = req.file.buffer.toString('utf8');
      if (text.includes('�')) text = req.file.buffer.toString('latin1');
      rows = parseRows(text);
    }
    rows = rows.filter((r) => r.some((x) => String(x).trim() !== ''));
    if (rows.length < 2) return res.status(400).json({ error: 'The file needs a header row and at least one data row' });
    const headers = rows.shift().map((h) => String(h).trim());
    const token = crypto.randomBytes(12).toString('hex');
    for (const [k, v] of uploads) if (Date.now() - v.ts > 3600e3) uploads.delete(k);
    uploads.set(token, { headers, rows, name, ts: Date.now() });
    const entity = req.body.entity && FIELDS[req.body.entity] ? req.body.entity : guessEntity(headers);
    res.json({ token, name, headers, total: rows.length, sample: rows.slice(0, 15), entity, fields: Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v.map(([key, label]) => ({ key, label }))])), suggestions: Object.fromEntries(Object.keys(FIELDS).map((e) => [e, suggest(e, headers)])) });
  }));
  function guessEntity(headers) {
    let best = 'customers', score = -1;
    for (const e of Object.keys(FIELDS)) { const n = Object.keys(suggest(e, headers)).length; if (n > score) { score = n; best = e; } }
    const h = headers.map(norm).join(' ');
    if (/werkbon|order|opdracht/.test(h)) return 'workorders';
    if (/artikel|verkoopprijs|inkoopprijs/.test(h)) return 'items';
    if (/serienummer|object|installatie|merk/.test(h)) return 'objects';
    return best;
  }
  function parseRows(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split('\n')[0];
    const counts = { ';': (first.match(/;/g) || []).length, ',': (first.match(/,/g) || []).length, '\t': (first.match(/\t/g) || []).length };
    const sep = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') q = false; else field += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch !== '\r') field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  // Accepts 12.50 / 12,50 / 1.234,56 / 1,234.56 / € 1 234,56
  const toNum = (v) => {
    let x = String(v ?? '').replace(/[€\s]/g, '');
    if (!x) return null;
    const lc = x.lastIndexOf(','), ld = x.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) x = lc > ld ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
    else if (lc >= 0) x = x.replace(/,/g, (m, i) => (i === lc ? '.' : ''));
    else if ((x.match(/\./g) || []).length > 1) x = x.replace(/\./g, '');
    const n = Number(x);
    return isNaN(n) ? null : n;
  };
  const toDate = (v) => {
    const s = String(v || '').trim(); if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((Number(s) - 25569) * 864e5)).toISOString().slice(0, 10);
    return null;
  };
  const toTime = (v) => { const m = String(v || '').match(/(\d{1,2})[:.](\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
  const STATUS_MAP = { nieuw: 'new', open: 'new', new: 'new', gepland: 'planned', planned: 'planned', 'in behandeling': 'in_progress', onderhanden: 'in_progress', 'in uitvoering': 'in_progress', in_progress: 'in_progress', gereed: 'completed', afgerond: 'completed', voltooid: 'completed', completed: 'completed', gefactureerd: 'invoiced', invoiced: 'invoiced', geannuleerd: 'cancelled', vervallen: 'cancelled', cancelled: 'cancelled' };
  const PRIO_MAP = { laag: 'low', low: 'low', normaal: 'normal', normal: 'normal', hoog: 'high', high: 'high', spoed: 'urgent', urgent: 'urgent' };

  app.post('/api/import/run', need('import'), wrap((req, res) => {
    const up = uploads.get(req.body.token);
    if (!up) return res.status(400).json({ error: 'Upload expired, please upload the file again' });
    const entity = req.body.entity; const map = req.body.mapping || {};
    if (!FIELDS[entity]) return res.status(400).json({ error: 'Unknown import type' });
    const required = { customers: 'name', objects: 'name', items: 'name', workorders: 'title' }[entity];
    if (map[required] === undefined || map[required] === '' || map[required] === null) return res.status(400).json({ error: `Choose which column contains "${FIELDS[entity].find((f) => f[0] === required)[1].replace(' *', '')}"` });
    const dryRun = !!req.body.dry_run;
    const updateExisting = req.body.update_existing !== false;
    const st = getSettings();
    const result = { created: 0, updated: 0, skipped: 0, errors: [] };
    const val = (row, key) => (map[key] === undefined || map[key] === '' || map[key] === null ? undefined : String(row[Number(map[key])] ?? '').trim());
    const findCustomer = (v) => (v ? get('SELECT id FROM customers WHERE number=? OR external_ref=? OR lower(name)=lower(?) LIMIT 1', v, v, v)?.id ?? null : null);
    const findUser = (v) => (v ? get("SELECT id FROM users WHERE (lower(username)=lower(?) OR lower(name)=lower(?)) AND role='mechanic' LIMIT 1", v, v)?.id ?? null : null);
    const work = () => {
      up.rows.forEach((row, i) => {
        const line = i + 2;
        try {
          const g = (k) => val(row, k);
          let addr = g('address');
          if (!addr && (g('street') || g('house_number'))) addr = [g('street'), g('house_number')].filter(Boolean).join(' ');
          if (entity === 'customers') {
            const d = { name: g('name') };
            if (!d.name) { result.skipped++; return; }
            for (const k of ['external_ref', 'number', 'contact', 'email', 'phone', 'zip', 'city', 'country', 'vat_number', 'coc_number', 'iban', 'bic', 'notes']) if (g(k)) d[k] = g(k);
            if (addr) d.address = addr; if (g('payment_days')) d.payment_days = toNum(g('payment_days'));
            if (d.iban) d.iban = d.iban.replace(/\s/g, '').toUpperCase();
            const ex = (d.number && get('SELECT id FROM customers WHERE number=?', d.number)) || (d.external_ref && get('SELECT id FROM customers WHERE external_ref=?', d.external_ref)) || (d.zip && get('SELECT id FROM customers WHERE lower(name)=lower(?) AND zip=?', d.name, d.zip));
            if (ex) { if (updateExisting) { update('customers', ex.id, d); result.updated++; } else result.skipped++; }
            else { if (!d.number) d.number = `${st.customer_prefix}-${String(get('SELECT COALESCE(MAX(id),0)+1 n FROM customers').n).padStart(4, '0')}`; insert('customers', d); result.created++; }
          } else if (entity === 'objects') {
            const d = { name: g('name') };
            if (!d.name) { result.skipped++; return; }
            for (const k of ['external_ref', 'code', 'object_type', 'zip', 'city', 'contact_name', 'contact_phone', 'brand', 'model', 'serial_number', 'maintenance_interval', 'access_info', 'notes']) if (g(k)) d[k] = g(k);
            for (const k of ['install_date', 'warranty_until', 'next_maintenance']) if (g(k)) d[k] = toDate(g(k));
            if (addr) d.address = addr;
            if (g('customer')) { d.customer_id = findCustomer(g('customer')); if (!d.customer_id) result.errors.push(`Row ${line}: customer "${g('customer')}" not found (object imported without customer)`); }
            for (const k of Object.keys(d)) if (d[k] === undefined) d[k] = null;
            const ex = (d.code && get('SELECT id FROM objects WHERE code=?', d.code)) || (d.external_ref && get('SELECT id FROM objects WHERE external_ref=?', d.external_ref));
            if (ex) { if (updateExisting) { update('objects', ex.id, d); result.updated++; } else result.skipped++; }
            else { if (!d.code) d.code = `OBJ-${String(get('SELECT COALESCE(MAX(id),0)+1 n FROM objects').n).padStart(4, '0')}`; insert('objects', d); result.created++; }
          } else if (entity === 'items') {
            const d = { name: g('name') };
            if (!d.name) { result.skipped++; return; }
            for (const k of ['code', 'description', 'category', 'unit', 'supplier', 'ean']) if (g(k)) d[k] = g(k);
            for (const k of ['price', 'cost', 'vat_rate', 'stock']) if (g(k)) d[k] = toNum(g(k));
            if (d.vat_rate !== undefined && d.vat_rate !== null && d.vat_rate < 1 && d.vat_rate > 0) d.vat_rate = Math.round(d.vat_rate * 100);
            const ex = d.code && get('SELECT id FROM items WHERE code=?', d.code);
            if (ex) { if (updateExisting) { update('items', ex.id, d); result.updated++; } else result.skipped++; }
            else { insert('items', { vat_rate: Number(st.default_vat) || 21, unit: 'pcs', ...d }); result.created++; }
          } else if (entity === 'workorders') {
            const d = { title: g('title') };
            if (!d.title) { result.skipped++; return; }
            for (const k of ['external_ref', 'description', 'order_type', 'reference']) if (g(k)) d[k] = g(k);
            if (g('status')) d.status = STATUS_MAP[norm(g('status'))] || 'new';
            if (g('priority')) d.priority = PRIO_MAP[norm(g('priority'))] || 'normal';
            if (g('customer')) { d.customer_id = findCustomer(g('customer')); if (!d.customer_id) result.errors.push(`Row ${line}: customer "${g('customer')}" not found`); }
            if (g('object')) { const o = get('SELECT id, customer_id FROM objects WHERE code=? OR external_ref=? OR lower(name)=lower(?) LIMIT 1', g('object'), g('object'), g('object')); if (o) { d.object_id = o.id; d.customer_id ||= o.customer_id; } else result.errors.push(`Row ${line}: object "${g('object')}" not found`); }
            if (!d.object_id && addr) { const o = get('SELECT id, customer_id FROM objects WHERE lower(address)=lower(?) LIMIT 1', addr); if (o) { d.object_id = o.id; d.customer_id ||= o.customer_id; } else d.description = [`Address: ${addr}`, d.description].filter(Boolean).join('\n'); }
            for (const k of Object.keys(d)) if (d[k] === undefined) d[k] = null;
            const ex = d.external_ref && get('SELECT id FROM workorders WHERE external_ref=?', d.external_ref);
            let woId;
            if (ex) { if (!updateExisting) { result.skipped++; return; } update('workorders', ex.id, d); woId = ex.id; result.updated++; }
            else { d.number = nextNumber('workorders', st.workorder_prefix); d.created_by = req.user.id; woId = insert('workorders', { status: 'new', ...d }); result.created++; }
            const date = toDate(g('date'));
            const mech = findUser(g('mechanic'));
            if (g('mechanic') && !mech) result.errors.push(`Row ${line}: mechanic "${g('mechanic')}" not found (not planned)`);
            if (mech) run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', woId, mech);
            if (date && mech) {
              const s1 = toTime(g('start_time')) || '08:00', e1 = toTime(g('end_time')) || (s1 < '12:00' ? '12:00' : '17:00');
              if (!get('SELECT 1 FROM appointments WHERE workorder_id=? AND user_id=? AND start=?', woId, mech, `${date}T${s1}`)) {
                insert('appointments', { workorder_id: woId, user_id: mech, start: `${date}T${s1}`, end: `${date}T${e1}`, title: d.title, created_by: req.user.id });
                run("UPDATE workorders SET status='planned' WHERE id=? AND status='new'", woId);
              }
            }
          }
        } catch (e) { result.errors.push(`Row ${line}: ${e.message}`); }
      });
    };
    if (dryRun) {
      // run inside a transaction and roll back: shows exactly what would happen
      c.db.exec('BEGIN'); try { work(); } finally { c.db.exec('ROLLBACK'); }
    } else tx(work);
    if (!dryRun) log('import', 0, req.user.id, `import ${entity}`, `${up.name}: ${result.created} created, ${result.updated} updated`);
    result.errors = result.errors.slice(0, 200);
    res.json({ ...result, dry_run: dryRun });
  }));
  // Downloadable templates so people know which columns are recognised
  app.get('/api/import/template/:entity', need('import'), (req, res) => {
    const f = FIELDS[req.params.entity]; if (!f) return res.status(404).end();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-${req.params.entity}.csv"`);
    res.send('﻿' + f.map(([, label]) => label.replace(' *', '')).join(';') + '\n');
  });
};
