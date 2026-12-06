// Inventory: stock per item with a minimum (threshold). Items at or below their minimum are shown at the top.
// Stock changes are booked as movements (received, issued, counted) and follow the materials that mechanics
// register on work orders automatically (can be switched off in Settings).
// Parse a simple list of items from plain text. Items are separated by new lines and/or commas.
// A number at the end of an item (after a space, ":" or "=") is taken as its stock amount.
//   "Screws 4x40 100, Sealant: 25\nLadder" -> [{name:'Screws 4x40',stock:100},{name:'Sealant',stock:25},{name:'Ladder',stock:null}]
function parseSimpleList(text) {
  const num = /^-?\d+(?:[.,]\d+)?$/;
  const out = [];
  for (let tok of String(text || '').replace(/^﻿/, '').split(/[\r\n,;]+/)) {
    tok = tok.trim();
    if (!tok) continue;
    // a bare number right after an item ("Screws, 250") is that item's stock amount
    if (num.test(tok)) { if (out.length && out[out.length - 1].stock == null) out[out.length - 1].stock = Number(tok.replace(',', '.')); continue; }
    // otherwise: a trailing number (after a space, ":" or "=") is the stock amount
    const m = tok.match(/^(.+?)[\s:=]+(-?\d+(?:[.,]\d+)?)$/);
    if (m) out.push({ name: m[1].trim().replace(/\s+/g, ' '), stock: Number(m[2].replace(',', '.')) });
    else out.push({ name: tok.replace(/\s+/g, ' '), stock: null });
  }
  return out.filter((e) => e.name);
}

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, getSettings, nowStr, FieldError } = c;
  const cols = db.prepare('PRAGMA table_info(items)').all().map((x) => x.name);
  for (const [k, def] of [['min_stock', 'REAL'], ['reorder_qty', 'REAL'], ['stock_location', 'TEXT']]) if (!cols.includes(k)) db.exec(`ALTER TABLE items ADD COLUMN ${k} ${def}`);
  db.exec(`CREATE TABLE IF NOT EXISTS stock_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
    kind TEXT, qty REAL, stock_after REAL, note TEXT, workorder_id INTEGER, material_id INTEGER, user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  ); CREATE INDEX IF NOT EXISTS idx_stock_moves_item ON stock_moves(item_id);`);
  run("INSERT OR IGNORE INTO settings (key,value) VALUES ('inventory_auto_deduct','1')");
  // the old extra field "Min. stock" (from the item custom fields) becomes the real threshold once
  if (!get("SELECT 1 FROM settings WHERE key='inventory_min_migrated'")) {
    for (const it of all("SELECT id, custom_json FROM items WHERE min_stock IS NULL AND custom_json LIKE '%stock%'")) {
      try { const j = JSON.parse(it.custom_json || '{}'); const k = Object.keys(j).find((x) => /^min\.?\s*stock$/i.test(x.trim())); const v = k && Number(String(j[k]).replace(',', '.')); if (v || v === 0) run('UPDATE items SET min_stock=? WHERE id=?', v, it.id); } catch {}
    }
    run("INSERT INTO settings (key,value) VALUES ('inventory_min_migrated','1')");
  }
  const may = need('inventory', 'items.edit');
  const can = (u, ...k) => c.can(u, ...k);
  const round = (n) => Math.round(Number(n) * 1000) / 1000;

  function lowStock() {
    return all(`SELECT id, code, name, unit, category, supplier, stock, min_stock, reorder_qty, stock_location FROM items
      WHERE active=1 AND COALESCE(is_labour,0)=0 AND min_stock IS NOT NULL AND stock IS NOT NULL AND stock <= min_stock`)
      .map((i) => ({ ...i, shortage: round(i.min_stock - i.stock), order_qty: round(i.reorder_qty || Math.max(i.min_stock * 2 - i.stock, i.min_stock - i.stock, 1)) }))
      .sort((a, b) => (a.min_stock ? a.stock / a.min_stock : 0) - (b.min_stock ? b.stock / b.min_stock : 0) || a.stock - b.stock);
  }
  c.lowStock = lowStock;

  // book a movement; kind: receive (+), issue (−), count (set to), correction (+/−), workorder (−/+ from materials)
  function book(itemId, kind, qty, { note = null, user = null, workorder_id = null, material_id = null } = {}) {
    const it = get('SELECT id, stock FROM items WHERE id=?', itemId);
    if (!it) throw new FieldError(null, 'Item not found');
    qty = Number(String(qty ?? '').replace(',', '.'));
    if (!isFinite(qty)) throw new FieldError('qty', 'Enter a quantity');
    const before = Number(it.stock) || 0;
    let after, change;
    if (kind === 'count') { if (qty < 0) throw new FieldError('qty', 'A counted stock cannot be negative'); after = qty; change = qty - before; }
    else if (kind === 'receive') { if (qty <= 0) throw new FieldError('qty', 'Enter a quantity above 0'); change = qty; after = before + qty; }
    else if (kind === 'issue') { if (qty <= 0) throw new FieldError('qty', 'Enter a quantity above 0'); change = -qty; after = before - qty; }
    else { change = qty; after = before + qty; }
    after = round(after);
    run('UPDATE items SET stock=? WHERE id=?', after, itemId);
    insert('stock_moves', { item_id: itemId, kind, qty: round(change), stock_after: after, note, workorder_id, material_id, user_id: user?.id || null });
    return after;
  }
  // expose to other modules (order picking books stock through the same audited path)
  c.bookStock = book;
  c.itemTracked = (id) => !!get('SELECT 1 FROM items WHERE id=? AND stock IS NOT NULL AND COALESCE(is_labour,0)=0', id);

  app.get('/api/inventory', may, (req, res) => {
    const q = `%${req.query.q || ''}%`;
    const where = ["i.active=1", "COALESCE(i.is_labour,0)=0", '(i.name LIKE ? OR i.code LIKE ? OR COALESCE(i.ean,\'\') LIKE ? OR COALESCE(i.stock_location,\'\') LIKE ?)'];
    if (req.query.category) where.push('i.category=' + db.prepare('SELECT quote(?) q').get(String(req.query.category)).q);
    if (req.query.filter === 'tracked') where.push('i.stock IS NOT NULL');
    const items = all(`SELECT i.id, i.code, i.name, i.unit, i.category, i.supplier, i.stock, i.min_stock, i.reorder_qty, i.stock_location, i.cost, i.ean,
      (SELECT MAX(created_at) FROM stock_moves m WHERE m.item_id=i.id) last_move FROM items i WHERE ${where.join(' AND ')} ORDER BY i.category, i.name LIMIT 2000`, q, q, q, q);
    const low = lowStock();
    const value = can(req.user, 'prices.view') ? round(items.reduce((a, i) => a + (i.stock > 0 ? i.stock * (i.cost || 0) : 0), 0)) : null;
    res.json({ low, items: can(req.user, 'prices.view') ? items : items.map(({ cost, ...x }) => x), value, auto_deduct: getSettings().inventory_auto_deduct === '1',
      categories: [...new Set(all("SELECT DISTINCT category FROM items WHERE active=1 AND COALESCE(is_labour,0)=0 AND category IS NOT NULL AND category!=''").map((x) => x.category))] });
  });
  app.put('/api/inventory/:id', may, wrap((req, res) => {
    const d = {};
    for (const k of ['min_stock', 'reorder_qty']) if (req.body[k] !== undefined) { const v = req.body[k] === '' || req.body[k] === null ? null : Number(String(req.body[k]).replace(',', '.')); if (v !== null && (!isFinite(v) || v < 0)) throw new FieldError(k, 'Enter a number of 0 or more (or leave empty)'); d[k] = v; }
    if (req.body.stock_location !== undefined) d.stock_location = String(req.body.stock_location || '').slice(0, 100) || null;
    const keys = Object.keys(d);
    if (keys.length) run(`UPDATE items SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), req.params.id);
    // start tracking: an item without stock gets a first count
    if (req.body.start_stock !== undefined && req.body.start_stock !== '' && get('SELECT stock FROM items WHERE id=?', req.params.id)?.stock == null) book(Number(req.params.id), 'count', req.body.start_stock, { note: 'start of stock tracking', user: req.user });
    res.json({ ok: true });
  }));
  app.post('/api/inventory/:id/move', may, wrap((req, res) => {
    const kind = String(req.body.kind || '');
    if (!['receive', 'issue', 'count', 'correction'].includes(kind)) throw new FieldError('kind', 'Choose received, issued or counted');
    res.json({ ok: true, stock: book(Number(req.params.id), kind, req.body.qty, { note: req.body.note || null, user: req.user }) });
  }));
  app.get('/api/inventory/:id/moves', may, (req, res) => res.json(all(`SELECT m.*, u.name user_name, w.number wo_number FROM stock_moves m LEFT JOIN users u ON u.id=m.user_id LEFT JOIN workorders w ON w.id=m.workorder_id WHERE m.item_id=? ORDER BY m.id DESC LIMIT 200`, req.params.id)));

  // Simple text import: a plain .txt (or pasted text) with the items separated by commas and/or new lines.
  // A number after an item name is its stock amount, booked as a stock count. "Screws 4x40 100, Sealant 25"
  // adds/updates "Screws 4x40" with stock 100 and "Sealant" with stock 25. Items are matched by name (new ones
  // are created). Used from both the item database and the inventory screen.
  app.post('/api/items/import-text', may, c.express.text({ type: '*/*', limit: '2mb' }), wrap((req, res) => {
    const entries = parseSimpleList(typeof req.body === 'string' ? req.body : req.body?.text || '');
    if (!entries.length) throw new FieldError('text', 'No items found. Put one item per line (or separated by commas), optionally followed by a stock number.');
    const defVat = Number((getSettings().default_vat || '21').replace(',', '.')) || 21;
    const out = { created: 0, updated: 0, stocked: 0, items: [] };
    c.tx(() => {
      for (const e of entries) {
        let it = get('SELECT id, stock FROM items WHERE lower(name)=lower(?) ORDER BY active DESC, id LIMIT 1', e.name);
        let action;
        if (it) { if (!get('SELECT 1 FROM items WHERE id=? AND active=1', it.id)) run('UPDATE items SET active=1 WHERE id=?', it.id); action = 'updated'; out.updated++; }
        else { const id = insert('items', { name: e.name, unit: 'pcs', vat_rate: defVat, active: 1 }); it = { id, stock: null }; action = 'created'; out.created++; }
        if (e.stock != null) { book(it.id, 'count', e.stock, { note: 'text import', user: req.user }); out.stocked++; }
        out.items.push({ name: e.name, stock: e.stock, action });
      }
    });
    res.json(out);
  }));
  app.get('/api/inventory-low', (req, res) => res.json(can(req.user, 'inventory', 'items.edit') ? lowStock() : []));

  // materials on work orders: stock goes down when used, back up when removed (only for items whose stock is tracked)
  c.hooks.materialChanged = (oldM, newM, user) => {
    if (getSettings().inventory_auto_deduct !== '1') return;
    const wo = (newM || oldM).workorder_id, mid = (newM || oldM).id;
    // Once a work order is being picked with the barcode station, picking is the single stock authority for it:
    // skip the automatic material deduction so the same item is never counted twice.
    const pickedItem = (id) => id && get('SELECT 1 FROM picks WHERE workorder_id=? AND item_id=? LIMIT 1', wo, id);
    const tracked = (id) => id && !pickedItem(id) && get('SELECT 1 FROM items WHERE id=? AND stock IS NOT NULL AND COALESCE(is_labour,0)=0', id);
    if (oldM && newM && oldM.item_id === newM.item_id) {
      const diff = round((Number(newM.qty) || 0) - (Number(oldM.qty) || 0));
      if (diff && tracked(newM.item_id)) book(newM.item_id, 'workorder', -diff, { note: 'quantity changed on work order', user, workorder_id: wo, material_id: mid });
      return;
    }
    if (oldM && tracked(oldM.item_id)) book(oldM.item_id, 'workorder', Number(oldM.qty) || 0, { note: 'removed from work order', user, workorder_id: wo, material_id: mid });
    if (newM && tracked(newM.item_id)) book(newM.item_id, 'workorder', -(Number(newM.qty) || 0), { note: 'used on work order', user, workorder_id: wo, material_id: mid });
  };
}
module.exports = { register, parseSimpleList };
