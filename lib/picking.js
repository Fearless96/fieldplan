// Order picking & barcode scanning.
// A warehouse worker scans their own badge (so the system knows WHO is picking), then scans a work order's
// code to open its picking list, then scans the items (their product barcode / EAN, or a FieldPlan label) to
// pick them off the shelf. Scanning updates the real stock through the same audited path as the inventory
// screen. Items can also be returned. Each work order carries a QR/barcode so it can be opened by scanning.
// A generic connector lets stock movements be mirrored to any external inventory system.
const QRCode = require('qrcode');
const { code128DataUri } = require('./barcode');

// The 10 most used barcode scanner systems for a small installer's warehouse. Almost all of them behave as a
// USB "keyboard wedge": the scanner types the barcode and presses Enter, so no driver or setup is needed and
// FieldPlan simply listens for fast key input. The phone/tablet camera is offered as an 11th, driver-free option.
const SCANNERS = [
  { id: 'zebra_ds2208', name: 'Zebra DS2208 (2D)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Works out of the box; scan beeps and types the code.' },
  { id: 'zebra_ls2208', name: 'Zebra LS2208 (1D laser)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Reliable 1D laser; works out of the box.' },
  { id: 'honeywell_voyager_1250g', name: 'Honeywell Voyager 1250g (1D)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Classic 1D scanner; no setup needed.' },
  { id: 'honeywell_xenon_1950g', name: 'Honeywell Xenon 1950g (2D)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Reads 1D and 2D (QR) codes.' },
  { id: 'datalogic_quickscan_qd2430', name: 'Datalogic QuickScan QD2430 (2D)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Reads 1D and QR codes out of the box.' },
  { id: 'datalogic_gryphon_gd4520', name: 'Datalogic Gryphon GD4520 (2D)', conn: 'USB', wedge: true, hint: 'Plug in by USB. Premium 2D scanner; no setup needed.' },
  { id: 'inateck_bcst70', name: 'Inateck BCST-70 (Bluetooth)', conn: 'Bluetooth', wedge: true, hint: 'Pair over Bluetooth as a keyboard. Then it types scanned codes.' },
  { id: 'netum_nsl6', name: 'NETUM NSL6 (Bluetooth / 2.4G)', conn: 'Wireless', wedge: true, hint: 'Pair as a keyboard (Bluetooth) or plug in the 2.4G dongle.' },
  { id: 'tera_hw0002', name: 'Tera HW0002 (2.4G wireless)', conn: 'Wireless', wedge: true, hint: 'Plug in the 2.4G USB dongle. Types scanned codes like a keyboard.' },
  { id: 'eyoyo_ms2d', name: 'Eyoyo 2D pocket scanner (Bluetooth)', conn: 'Bluetooth', wedge: true, hint: 'Pair over Bluetooth as a keyboard. Pocket size for the van.' },
  { id: 'generic_wedge', name: 'Any other USB / Bluetooth keyboard-wedge scanner', conn: 'USB/BT', wedge: true, hint: 'Any scanner that types the code and presses Enter will work.' },
  { id: 'camera', name: 'Phone / tablet / webcam camera', conn: 'Camera', wedge: false, hint: 'No hardware needed — use the device camera to read the codes.' }
];

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, role, can, getSettings, nowStr, FieldError } = c;
  const fail = (field, message, status) => { const e = new FieldError(field, message); if (status) e.status = status; return e; };
  const norm = (s) => String(s == null ? '' : s).trim();
  const round = (n) => Math.round(Number(n) * 1000) / 1000;
  const may = need('picking');              // scanning station
  const mayInv = need('inventory', 'items.edit', 'picking');
  const book = (...a) => (c.bookStock ? c.bookStock(...a) : null);
  const tracked = (id) => (c.itemTracked ? c.itemTracked(id) : !!get('SELECT 1 FROM items WHERE id=? AND stock IS NOT NULL', id));

  // ---- badge codes (who is scanning) -------------------------------------------------
  function ensureBadge(userId) {
    let u = get('SELECT id, badge_code FROM users WHERE id=?', userId);
    if (u && !u.badge_code) { const code = 'FP-U' + u.id + '-' + c.crypto.randomBytes(3).toString('hex').toUpperCase(); run('UPDATE users SET badge_code=? WHERE id=?', code, u.id); u.badge_code = code; }
    return u ? u.badge_code : null;
  }
  // my own badge, or (admin) anyone's
  app.get('/api/users/:id/badge', may, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (id !== req.user.id && req.user.role !== 'admin') throw fail(null, 'Only the administrator can see other badges', 403);
    const u = get('SELECT id, name, badge_code FROM users WHERE id=?', id);
    if (!u) throw fail(null, 'User not found', 404);
    const code = u.badge_code || ensureBadge(id);
    res.json({ id: u.id, name: u.name, badge_code: code, qr: await QRCode.toDataURL(code, { margin: 1, width: 300 }), barcode: code128DataUri(code, { unit: 2, height: 70 }) });
  }));
  // admin regenerates a badge (e.g. a lost card)
  app.post('/api/users/:id/badge/reset', role('admin'), wrap((req, res) => {
    if (!get('SELECT 1 FROM users WHERE id=?', req.params.id)) throw fail(null, 'User not found', 404);
    const code = 'FP-U' + Number(req.params.id) + '-' + c.crypto.randomBytes(4).toString('hex').toUpperCase();
    run('UPDATE users SET badge_code=? WHERE id=?', code, req.params.id);
    c.log && c.log('user', Number(req.params.id), req.user.id, 'badge reset');
    res.json({ badge_code: code });
  }));
  // admin sets a CUSTOM scanner / badge id — e.g. the id this person already has in another warehouse system,
  // so the same printed badge can be scanned there too. resolveCode() matches on badge_code, so once set the
  // custom id opens this operator at the FieldPlan picking station as well.
  app.put('/api/users/:id/badge', role('admin'), wrap((req, res) => {
    const id = Number(req.params.id);
    if (!get('SELECT 1 FROM users WHERE id=?', id)) throw fail(null, 'User not found', 404);
    const code = norm(req.body.badge_code);
    if (!code) throw new FieldError('badge_code', 'Enter a scanner ID, or leave it on the automatic one');
    if (code.length > 40) throw new FieldError('badge_code', 'Scanner ID is too long (max 40 characters)');
    if (!code128DataUri(code)) throw new FieldError('badge_code', 'Use only normal letters, digits and symbols so it prints as a barcode');
    const clash = get('SELECT id, name FROM users WHERE badge_code=? AND id<>?', code, id);
    if (clash) throw new FieldError('badge_code', 'This scanner ID is already used by ' + clash.name);
    run('UPDATE users SET badge_code=? WHERE id=?', code, id);
    c.log && c.log('user', id, req.user.id, 'badge code set');
    res.json({ badge_code: code });
  }));

  // ---- resolve a scanned code: operator badge, work order, or item -------------------
  function resolveCode(code) {
    code = norm(code);
    if (!code) return { type: 'empty' };
    // operator badge
    const u = get('SELECT id, name, role, active FROM users WHERE badge_code=?', code);
    if (u) return u.active ? { type: 'operator', operator: { id: u.id, name: u.name, role: u.role } } : { type: 'operator_inactive', name: u.name };
    // work order: FP-WO-<id>, or a plain work order number
    let m = code.match(/^FP-WO-(\d+)$/i);
    let wo = m ? get('SELECT id, number, title, status FROM workorders WHERE id=?', Number(m[1]))
      : get('SELECT id, number, title, status FROM workorders WHERE number=? COLLATE NOCASE', code);
    if (wo) return { type: 'workorder', workorder: wo };
    // item: FP-ITEM-<id>, EAN, or internal code
    m = code.match(/^FP-ITEM-(\d+)$/i);
    let it = m ? get('SELECT id, code, ean, name, unit, stock FROM items WHERE id=? AND active=1', Number(m[1]))
      : get("SELECT id, code, ean, name, unit, stock FROM items WHERE active=1 AND COALESCE(is_labour,0)=0 AND (ean=? OR code=? COLLATE NOCASE) ORDER BY (ean=?) DESC LIMIT 1", code, code, code);
    if (it) return { type: 'item', item: it };
    return { type: 'unknown', code };
  }
  app.post('/api/picking/resolve', may, wrap((req, res) => res.json(resolveCode(req.body.code))));

  // ---- scanner systems + external connectors -----------------------------------------
  app.get('/api/picking/config', may, (req, res) => {
    const s = getSettings();
    const integrations = (req.user.role === 'admin' || can(req.user, 'items.edit'))
      ? all('SELECT id, system, name, base_url, enabled, last_status, (api_key IS NOT NULL AND api_key!=\'\') has_key FROM inventory_integrations ORDER BY id')
      : [];
    res.json({ scanners: SCANNERS, scanner: s.picking_scanner || 'generic_wedge', deduct: (s.picking_deduct_stock || '1') === '1', integrations });
  });
  app.put('/api/picking/config', mayInv, wrap((req, res) => {
    if (req.body.scanner !== undefined) { const ok = SCANNERS.some((x) => x.id === req.body.scanner); run("INSERT INTO settings (key,value) VALUES ('picking_scanner',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", ok ? req.body.scanner : 'generic_wedge'); }
    if (req.body.deduct !== undefined) run("INSERT INTO settings (key,value) VALUES ('picking_deduct_stock',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", req.body.deduct ? '1' : '0');
    res.json({ ok: true });
  }));
  // connectors to any external inventory system (secrets are admin-only and never returned)
  app.post('/api/picking/integrations', role('admin'), wrap((req, res) => {
    const base = norm(req.body.base_url);
    if (base && !/^https?:\/\//i.test(base)) throw new FieldError('base_url', 'Enter a full address starting with https://');
    const id = insert('inventory_integrations', { system: norm(req.body.system) || 'generic', name: norm(req.body.name) || 'Inventory system', base_url: base || null, api_key: norm(req.body.api_key) || null, enabled: req.body.enabled ? 1 : 0, config_json: JSON.stringify(req.body.config || {}) });
    res.json({ id });
  }));
  app.put('/api/picking/integrations/:id', role('admin'), wrap((req, res) => {
    const row = get('SELECT * FROM inventory_integrations WHERE id=?', req.params.id); if (!row) throw fail(null, 'Not found', 404);
    const d = {};
    if (req.body.name !== undefined) d.name = norm(req.body.name) || 'Inventory system';
    if (req.body.system !== undefined) d.system = norm(req.body.system) || 'generic';
    if (req.body.base_url !== undefined) { const b = norm(req.body.base_url); if (b && !/^https?:\/\//i.test(b)) throw new FieldError('base_url', 'Enter a full address starting with https://'); d.base_url = b || null; }
    if (req.body.enabled !== undefined) d.enabled = req.body.enabled ? 1 : 0;
    if (req.body.config !== undefined) d.config_json = JSON.stringify(req.body.config || {});
    if (req.body.api_key) d.api_key = norm(req.body.api_key);          // only overwrite the secret when a new one is given
    else if (req.body.clear_key) d.api_key = null;
    const keys = Object.keys(d); if (keys.length) run(`UPDATE inventory_integrations SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), req.params.id);
    res.json({ ok: true });
  }));
  app.delete('/api/picking/integrations/:id', role('admin'), wrap((req, res) => { run('DELETE FROM inventory_integrations WHERE id=?', req.params.id); res.json({ ok: true }); }));

  // fire-and-forget: mirror a movement to every enabled external system (best effort, never blocks a scan)
  function mirror(move) {
    let rows = [];
    try { rows = all("SELECT * FROM inventory_integrations WHERE enabled=1 AND base_url IS NOT NULL AND base_url!=''"); } catch { return; }
    for (const r of rows) {
      try {
        const u = new URL(r.base_url);
        const lib = u.protocol === 'http:' ? require('http') : require('https');
        const payload = JSON.stringify({ source: 'fieldplan', event: 'stock_move', ...move });
        const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
        if (r.api_key) headers.Authorization = 'Bearer ' + r.api_key;
        const rq = lib.request(r.base_url, { method: 'POST', headers, timeout: 6000 }, (rs) => {
          rs.resume(); try { run('UPDATE inventory_integrations SET last_status=? WHERE id=?', (rs.statusCode < 400 ? 'ok ' : 'http ' + rs.statusCode + ' ') + nowStr(), r.id); } catch {}
        });
        rq.on('error', (e) => { try { run('UPDATE inventory_integrations SET last_status=? WHERE id=?', 'error: ' + String(e.message || e).slice(0, 80) + ' ' + nowStr(), r.id); } catch {} });
        rq.on('timeout', () => rq.destroy());
        rq.end(payload);
      } catch (e) { try { run('UPDATE inventory_integrations SET last_status=? WHERE id=?', 'error: ' + String(e.message || e).slice(0, 80), r.id); } catch {} }
    }
  }

  // ---- the picking list of a work order ----------------------------------------------
  function picklist(woId) {
    const wo = get('SELECT id, number, title, status, customer_id, object_id FROM workorders WHERE id=?', woId);
    if (!wo) return null;
    wo.customer = wo.customer_id ? get('SELECT name FROM customers WHERE id=?', wo.customer_id) : null;
    wo.object = wo.object_id ? get('SELECT name, city FROM objects WHERE id=?', wo.object_id) : null;
    // lines needed = materials on the work order, grouped per item; manual lines (no item) are shown as info
    const mats = all('SELECT item_id, description, unit, SUM(qty) qty FROM wo_materials WHERE workorder_id=? GROUP BY item_id, description, unit', woId);
    const picked = {}; for (const p of all("SELECT item_id, SUM(CASE WHEN mode='return' THEN -qty ELSE qty END) q FROM picks WHERE workorder_id=? AND item_id IS NOT NULL GROUP BY item_id", woId)) picked[p.item_id] = round(p.q || 0);
    const lines = mats.map((m) => {
      const it = m.item_id ? get('SELECT id, code, ean, name, unit, stock, stock_location FROM items WHERE id=?', m.item_id) : null;
      return { item_id: m.item_id, code: it?.code || null, ean: it?.ean || null, label: 'FP-ITEM-' + (m.item_id || ''),
        name: it?.name || m.description, unit: m.unit || it?.unit || 'pcs', location: it?.stock_location || null,
        need: round(m.qty || 0), picked: m.item_id ? (picked[m.item_id] || 0) : 0,
        stock: it ? it.stock : null, tracked: !!(m.item_id && tracked(m.item_id)) };
    });
    // items picked that were not on the material list (extra picks) still show up
    for (const [iid, q] of Object.entries(picked)) if (!lines.some((l) => String(l.item_id) === String(iid))) {
      const it = get('SELECT id, code, ean, name, unit, stock, stock_location FROM items WHERE id=?', iid);
      if (it) lines.push({ item_id: it.id, code: it.code, ean: it.ean, label: 'FP-ITEM-' + it.id, name: it.name, unit: it.unit || 'pcs', location: it.stock_location, need: 0, picked: q, stock: it.stock, tracked: !!tracked(it.id), extra: true });
    }
    return { workorder: wo, lines, history: all("SELECT p.*, u.name operator_name, i.name item_name FROM picks p LEFT JOIN users u ON u.id=p.operator_id LEFT JOIN items i ON i.id=p.item_id WHERE p.workorder_id=? ORDER BY p.id DESC LIMIT 100", woId) };
  }
  app.get('/api/workorders/:id/picklist', may, wrap(async (req, res) => {
    const pl = picklist(Number(req.params.id)); if (!pl) throw fail(null, 'Work order not found', 404);
    pl.qr = await QRCode.toDataURL('FP-WO-' + pl.workorder.id, { margin: 1, width: 240 });
    res.json(pl);
  }));
  // open work orders to pick (not finished / invoiced), newest first
  app.get('/api/picking/workorders', may, (req, res) => {
    const q = '%' + norm(req.query.q) + '%';
    res.json(all(`SELECT w.id, w.number, w.title, w.status, c.name customer_name, o.city object_city,
      (SELECT COUNT(*) FROM wo_materials m WHERE m.workorder_id=w.id) lines
      FROM workorders w LEFT JOIN customers c ON c.id=w.customer_id LEFT JOIN objects o ON o.id=w.object_id
      WHERE COALESCE(w.status,'') NOT IN ('done','cancelled','invoiced') AND (w.number LIKE ? OR w.title LIKE ? OR c.name LIKE ?)
      ORDER BY w.id DESC LIMIT 100`, q, q, q));
  });

  // ---- scan an item for a work order: pick (−) or return (+) --------------------------
  app.post('/api/picking/:woId/scan', may, wrap((req, res) => {
    const wo = get('SELECT id, number FROM workorders WHERE id=?', req.params.woId);
    if (!wo) throw fail(null, 'Work order not found', 404);
    const mode = req.body.mode === 'return' ? 'return' : 'pick';
    let qty = req.body.qty == null || req.body.qty === '' ? 1 : Number(String(req.body.qty).replace(',', '.'));
    if (!isFinite(qty) || qty <= 0) throw new FieldError('qty', 'Enter a quantity above 0');
    // who is picking: the scanned operator badge, else the signed-in user
    let operatorId = req.user.id;
    if (req.body.operator_id) { const op = get('SELECT id FROM users WHERE id=? AND active=1', req.body.operator_id); if (!op) throw new FieldError('operator', 'Unknown operator — scan a valid badge'); operatorId = op.id; }
    // which item
    let item = null;
    if (req.body.item_id) item = get('SELECT id, name, unit, stock FROM items WHERE id=? AND active=1', req.body.item_id);
    else { const r = resolveCode(req.body.code); if (r.type !== 'item') throw new FieldError('code', r.type === 'unknown' ? 'This code is not a known item' : 'Scan an item code'); item = get('SELECT id, name, unit, stock FROM items WHERE id=?', r.item.id); }
    if (!item) throw new FieldError('code', 'Item not found');
    const deduct = (getSettings().picking_deduct_stock || '1') === '1';
    const isTracked = tracked(item.id);
    let stock = item.stock;
    c.tx(() => {
      // Order picking is the single stock authority for a work order. On the FIRST scan of an item for this
      // work order, undo any stock the older "auto-deduct materials" feature already moved for it, so the item
      // is never counted twice — the net stock change then equals exactly what is physically picked (minus
      // returns). After the first pick the material hook skips this item, so no new auto-deductions accrue.
      const firstPick = !get('SELECT 1 FROM picks WHERE workorder_id=? AND item_id=? LIMIT 1', wo.id, item.id);
      if (deduct && isTracked && firstPick) {
        const autoNet = get("SELECT COALESCE(SUM(qty),0) q FROM stock_moves WHERE workorder_id=? AND item_id=? AND material_id IS NOT NULL", wo.id, item.id)?.q || 0;
        if (autoNet) book(item.id, 'correction', -autoNet, { note: 'order picking takes over stock for this work order', user: { id: operatorId }, workorder_id: wo.id });
      }
      insert('picks', { workorder_id: wo.id, item_id: item.id, qty: round(qty), mode, operator_id: operatorId });
      if (deduct && isTracked) stock = book(item.id, 'workorder', mode === 'return' ? qty : -qty, { note: mode === 'return' ? 'returned from order picking' : 'order picking', user: { id: operatorId }, workorder_id: wo.id });
    });
    mirror({ workorder: wo.number, workorder_id: wo.id, item_id: item.id, item: item.name, qty: round(qty), mode, operator_id: operatorId, at: nowStr(), stock_after: stock });
    res.json({ ok: true, item: { id: item.id, name: item.name, unit: item.unit }, mode, qty: round(qty), stock, tracked: isTracked, deducted: deduct && isTracked });
  }));
  // undo the last pick line (mis-scan)
  app.delete('/api/picking/line/:id', may, wrap((req, res) => {
    const p = get('SELECT * FROM picks WHERE id=?', req.params.id); if (!p) throw fail(null, 'Not found', 404);
    const deduct = (getSettings().picking_deduct_stock || '1') === '1';
    c.tx(() => {
      run('DELETE FROM picks WHERE id=?', p.id);
      if (deduct && p.item_id && tracked(p.item_id)) book(p.item_id, 'workorder', p.mode === 'return' ? -p.qty : p.qty, { note: 'undo order picking', user: req.user, workorder_id: p.workorder_id });
    });
    res.json({ ok: true });
  }));

  // ---- printable picking list with the work-order QR ---------------------------------
  app.get('/print/picklist/:woId', wrap(async (req, res) => {
    if (c.mechanicCanSeeWO && !c.mechanicCanSeeWO(req.user, req.params.woId)) return res.status(403).send('No permission');
    const pl = picklist(Number(req.params.woId)); if (!pl) return res.status(404).send('Not found');
    const s = getSettings();
    const woQr = await QRCode.toDataURL('FP-WO-' + pl.workorder.id, { margin: 1, width: 150 });
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
    const rows = await Promise.all(pl.lines.filter((l) => l.item_id).map(async (l) => {
      const code = await QRCode.toDataURL(l.ean || l.code || l.label, { margin: 0, width: 90 });
      return `<tr><td class="c"><img src="${code}"><div class="lbl">${esc(l.ean || l.code || l.label)}</div></td>
        <td><b>${esc(l.name)}</b>${l.location ? '<div class="loc">📍 ' + esc(l.location) + '</div>' : ''}</td>
        <td class="n">${l.need}</td><td class="n">${l.unit ? esc(l.unit) : ''}</td><td class="box"></td></tr>`;
    }));
    res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Picking list ${esc(pl.workorder.number)}</title>
<style>body{font:13px/1.4 Arial,sans-serif;color:#1a1a1a;margin:24px}h1{font-size:19px;margin:0 0 2px}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #2f6f4f;padding-bottom:10px;margin-bottom:12px}
.muted{color:#555}.woqr{text-align:center}.woqr img{width:110px;height:110px}.woqr .lbl{font:11px monospace;color:#555}
table{width:100%;border-collapse:collapse;margin-top:8px}th{text-align:left;border-bottom:1px solid #999;padding:6px 8px;font-size:11px;text-transform:uppercase;color:#555}
td{border-bottom:1px solid #e3e3e3;padding:7px 8px;vertical-align:middle}td.c{width:104px}td.c img{width:84px;height:84px;display:block}td.c .lbl{font:9px monospace;color:#666;word-break:break-all}
td.n{text-align:right;white-space:nowrap;font-weight:bold}td.box{width:34px;border:1px solid #999;height:26px}.loc{color:#2f6f4f;font-size:11px;margin-top:2px}
.foot{margin-top:18px;color:#555;font-size:11px}@media print{body{margin:10mm}}</style></head><body>
<div class="top"><div><h1>${esc(s.company_name || 'FieldPlan')} — Picking list</h1>
<div>Work order <b>${esc(pl.workorder.number)}</b> — ${esc(pl.workorder.title || '')}</div>
<div class="muted">${esc(pl.workorder.customer?.name || '')}${pl.workorder.object?.city ? ' · ' + esc(pl.workorder.object.city) : ''}</div></div>
<div class="woqr"><img src="${woQr}"><div class="lbl">FP-WO-${pl.workorder.id}</div><div class="muted">Scan to open</div></div></div>
<table><thead><tr><th>Code</th><th>Item</th><th>To pick</th><th>Unit</th><th>✓</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="5" class="muted">No materials on this work order yet.</td></tr>'}</tbody></table>
<div class="foot">Scan the work-order code above at the picking station, then scan each item as you pick it. Printed ${nowStr()}.</div>
</body></html>`);
  }));
  // printable badge card for a user (admin or self)
  app.get('/print/badge/:userId', wrap(async (req, res) => {
    const id = Number(req.params.userId);
    if (id !== req.user.id && req.user.role !== 'admin') return res.status(403).send('No permission');
    const u = get('SELECT id, name, role FROM users WHERE id=?', id); if (!u) return res.status(404).send('Not found');
    const code = ensureBadge(id); const s = getSettings();
    const qr = await QRCode.toDataURL(code, { margin: 1, width: 300 });
    const bc = code128DataUri(code, { unit: 2, height: 64 });
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
    res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Badge ${esc(u.name)}</title>
<style>body{font:14px Arial,sans-serif;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#eee}
.card{width:86mm;height:54mm;border:1px solid #ccc;border-radius:10px;background:#fff;display:flex;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.15)}
.l{background:#2f6f4f;color:#fff;width:38%;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:8px}
.l .co{font-size:11px;opacity:.85;text-align:center}.l .nm{font-weight:bold;font-size:15px;text-align:center;margin-top:6px}.l .ro{font-size:11px;opacity:.85;margin-top:2px}
.r{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:8px}.r .qr{width:96px;height:96px}.r .bc{width:95%;height:34px;margin-top:4px}.r .bc img{width:100%;height:100%}.r .cd{font:10px monospace;color:#666;margin-top:3px;text-align:center;word-break:break-all}
@media print{body{background:#fff}.card{box-shadow:none}}</style></head><body>
<div class="card"><div class="l"><div class="co">${esc(s.company_name || 'FieldPlan')}</div><div class="nm">${esc(u.name)}</div><div class="ro">${esc(u.role)}</div></div>
<div class="r"><img class="qr" src="${qr}">${bc ? `<div class="bc"><img src="${bc}"></div>` : ''}<div class="cd">${esc(code)}</div></div></div></body></html>`);
  }));
}
module.exports = { register, SCANNERS };
