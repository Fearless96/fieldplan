/* FieldPlan — finance UI: calculations, purchasing (purchase orders + supplier invoices), bookkeeping */
'use strict';

// ---------- shared: item line editor with an item autocomplete ----------
let ITEMS_CACHE = null;
async function itemsList() { if (!ITEMS_CACHE) ITEMS_CACHE = await api.get('/api/items').catch(() => []); return ITEMS_CACHE; }
function itemDatalist(items, id) { return `<datalist id="${id}">${items.map((i) => `<option data-id="${i.id}" value="${esc((i.code ? i.code + ' — ' : '') + i.name)}">`).join('')}</datalist>`; }

// Generic editable line table. cols: [{key,label,type,step,width,readonly}]. Returns getRows().
function makeLineEditor(host, cols, rows, items, dlId, onChange) {
  const draw = () => {
    host.innerHTML = `<table class="list line-ed"><thead><tr>${cols.map((c) => `<th style="${c.width ? 'width:' + c.width : ''}">${esc(c.label)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr data-i="${i}">${cols.map((c) => `<td>${c.type === 'select' ? `<select data-k="${c.key}" class="notr">${c.options.map((o) => `<option value="${esc(o[0])}" ${String(r[c.key] ?? '') === String(o[0]) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : `<input data-k="${c.key}" ${c.key === 'desc_item' ? `list="${dlId}"` : ''} type="${c.type || 'text'}" ${c.type === 'number' ? `step="${c.step || 'any'}"` : ''} value="${esc(r[c.key] ?? '')}" ${c.readonly ? 'readonly' : ''}>`}</td>`).join('')}<td class="r"><button type="button" class="btn sm danger" data-del="${i}">✕</button></td></tr>`).join('')}</tbody></table>
      <button type="button" class="btn sm" id="leAdd">+ Add line</button>`;
    $$('input,select', host).forEach((inp) => { inp.onchange = () => {
      const i = Number(inp.closest('tr').dataset.i); rows[i][inp.dataset.k] = inp.value;
      if (inp.dataset.k === 'desc_item' && inp.getAttribute('list')) { const opt = [...document.querySelectorAll('#' + dlId + ' option')].find((o) => o.value === inp.value); if (opt && opt.dataset.id) { const it = items.find((x) => x.id === Number(opt.dataset.id)); if (it) { rows[i].item_id = it.id; rows[i].description = it.name; if (rows[i].unit_cost == null || rows[i].unit_cost === '') rows[i].unit_cost = it.cost; if (rows[i].unit_price == null || rows[i].unit_price === '') rows[i].unit_price = it.price; if (!rows[i].unit) rows[i].unit = it.unit; if (rows[i].vat_rate == null || rows[i].vat_rate === '') rows[i].vat_rate = it.vat_rate; if (!rows[i].kind) rows[i].kind = it.is_labour ? 'labour' : 'material'; draw(); } } else { rows[i].item_id = null; rows[i].description = inp.value; } }
      onChange?.();
    }; });
    $$('[data-del]', host).forEach((b) => (b.onclick = () => { rows.splice(Number(b.dataset.del), 1); draw(); onChange?.(); }));
    $('#leAdd', host).onclick = () => { rows.push({}); draw(); onChange?.(); };
  };
  draw();
  return () => rows.filter((r) => (r.desc_item || r.description || r.item_id));
}

// ---------- update buy-in & retail prices per supplier by a percentage ----------
async function supplierRepriceDialog(after) {
  const suppliers = await api.get('/api/suppliers').catch(() => []);
  if (!suppliers.length) return toast('No items have a supplier set yet', 'error');
  modal({ title: 'Update prices per supplier', wide: true,
    body: `<p class="small muted">Raise or lower the buy-in (cost) and retail (sales) prices for all items of one supplier by a percentage. Use a negative number to lower prices. Leave a field empty to leave that price unchanged.</p>
      <form id="rpF">${formHtml([
        { name: 'supplier', label: 'Supplier *', required: true, type: 'select', options: suppliers.map((s) => [s.supplier, `${s.supplier} (${s.n} item${s.n > 1 ? 's' : ''})`]) },
        { name: 'cost_pct', label: 'Buy-in price change %', type: 'number', placeholder: 'e.g. 5 or -3' },
        { name: 'price_pct', label: 'Retail price change %', type: 'number', placeholder: 'e.g. 5' }])}</form>
      <div id="rpPrev" class="small muted"></div>`,
    buttons: [{ label: 'Cancel' }, { label: 'Apply', cls: 'primary', onClick: async (close, bg) => {
      const d = readForm($('#rpF', bg));
      const prev = await api.post('/api/items/supplier-reprice', { ...d, dry_run: true }).catch((e) => { toast(e.message, 'error'); return null; });
      if (!prev) return;
      if (!await confirmBox(`Update ${prev.items} item${prev.items > 1 ? 's' : ''} of "${prev.supplier}"? This changes the stored prices.`, 'Update prices')) return;
      try { const r = await api.post('/api/items/supplier-reprice', d); close(); toast(`Updated ${r.updated} item(s)`, 'ok'); after?.(); } catch (e) { toast(e.message, 'error'); }
    } }] });
}

// =================================================================== CALCULATIONS
// Compute the sell shown to the office, applying any mark-up and the quick round-up.
function calcDisplaySell(r) {
  const base = Number(r.sell_raw != null ? r.sell_raw : r.sell) || 0;
  let sell = base * (1 + (Number(r.markup_pct) || 0) / 100);
  if (r.quick) sell = Math.ceil(sell);
  return sell;
}
// Chooser shown by "+ New calculation": work-order calc, plain calc, or a quick non-binding estimate.
function newCalcChooser() {
  const m = modal({ title: tr('New calculation'), wide: true,
    body: `<p class="small muted">${tr('What would you like to make?')}</p>
      <div class="choices">
        <button type="button" class="choice" data-pick="wo"><b>${tr('Calculation for a work order')}</b><span class="small muted">${tr('Estimate the cost of an existing job and optionally turn it into a quotation.')}</span></button>
        <button type="button" class="choice" data-pick="plain"><b>${tr('New calculation')}</b><span class="small muted">${tr('A calculation for a customer, not tied to a work order yet.')}</span></button>
        <button type="button" class="choice" data-pick="quick"><b>${tr('Quick non-binding estimate')}</b><span class="small muted">${tr('Just time and materials — no customer or location needed. The total is raised by 10% and rounded up.')}</span></button>
      </div>`,
    buttons: [{ label: tr('Cancel') }],
    onOpen: (bg) => { $$('[data-pick]', bg).forEach((b) => (b.onclick = () => { m.close(); const p = b.dataset.pick; location.hash = '#/calculations/new' + (p === 'quick' ? '?quick=1' : p === 'wo' ? '?wo=1' : ''); })); } });
}
route(/^#\/calculations$/, async () => {
  const el = page('Calculations', can('quotes.edit') ? '<button class="btn primary" id="cNew">+ New calculation</button>' : '');
  if ($('#cNew')) $('#cNew').onclick = () => newCalcChooser();
  const rows = await api.get('/api/calculations');
  el.innerHTML = `<div class="panel">${rows.length ? `<table class="list"><thead><tr><th>Number</th><th>Title</th><th>Customer</th><th>Work order</th><th class="r">Cost</th><th class="r">Sell</th><th class="r">Margin</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => { const sell = calcDisplaySell(r); const margin = sell - (Number(r.cost) || 0); return `<tr class="click" data-id="${r.id}"><td><b>${esc(r.number)}</b>${r.quick ? ` <span class="badge">${tr('Quick')}</span>` : ''}</td><td>${esc(r.title || '')}</td><td>${esc(r.customer_name || '')}</td><td>${r.wo_number ? esc(r.wo_number) : ''}</td><td class="r">${fmt.money(r.cost)}</td><td class="r">${fmt.money(sell)}</td><td class="r ${margin < 0 ? 'neg' : ''}">${fmt.money(margin)}</td><td><span class="badge">${esc(r.status)}</span></td></tr>`; }).join('')}
    </tbody></table>` : '<div class="empty">No calculations yet. Make one to estimate what a job will cost.</div>'}</div>`;
  $$('tr.click', el).forEach((tr) => (tr.onclick = () => { location.hash = '#/calculations/' + tr.dataset.id; }));
});

route(/^#\/calculations\/(new|\d+)(?:\?(.*))?$/, async (idOrNew, query) => {
  const isNew = idOrNew === 'new';
  const q = qs(query || '');
  const items = await itemsList();
  const c = isNew ? { lines: [{ kind: 'labour' }], status: 'draft', totals: {}, quick: q.quick ? 1 : 0, workorder_id: q.wo ? null : null } : await api.get('/api/calculations/' + idOrNew);
  const quick = isNew ? !!q.quick : !!(c.quick || (c.totals && c.totals.quick));
  const wantWo = isNew && !!q.wo;
  const [customers, workorders] = quick ? [[], []] : await Promise.all([api.get('/api/customers').catch(() => []), api.get('/api/workorders').catch(() => [])]);
  const el = page(isNew ? (quick ? 'Quick estimate' : 'New calculation') : 'Calculation ' + esc(c.number), '<button class="btn primary" id="cSave">Save</button>' + (isNew || quick || !can('quotes.edit') ? '' : ' <button class="btn" id="cQuote">→ Make quotation</button>'), `<a href="#/calculations">Calculations</a> › ${isNew ? (quick ? tr('Quick estimate') : 'New') : esc(c.number)}`);
  const dlId = 'cItems';
  const rows = (c.lines || []).map((l) => ({ ...l, desc_item: l.item_id ? ((items.find((x) => x.id === l.item_id)?.code || '') + ' — ' + l.description).replace(/^ — /, '') : l.description }));
  const headDefs = quick ? [
      { name: 'title', label: 'Title *', required: true, value: c.title || tr('Quick estimate'), wide: true },
      { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, wide: true }]
    : [
      { name: 'title', label: 'Title *', required: true, value: c.title, wide: true },
      { name: 'customer_id', label: 'Customer', type: 'select', value: c.customer_id, options: [['', '—'], ...customers.map((x) => [x.id, x.name])] },
      { name: 'workorder_id', label: 'Linked work order (optional)', type: 'select', value: c.workorder_id || (wantWo ? '' : ''), options: [['', '— none —'], ...workorders.map((x) => [x.id, x.number + ' — ' + (x.title || '')])] },
      { name: 'fixed_price', label: 'Fixed price / contract (compare against the agreed amount)', type: 'checkbox', value: c.fixed_price, wide: true },
      { name: 'agreed_amount', label: 'Agreed amount (ex. VAT)', type: 'number', value: c.agreed_amount },
      { name: 'status', label: 'Status', type: 'select', value: c.status, options: [['draft', 'Draft'], ['quoted', 'Quoted'], ['approved', 'Approved'], ['done', 'Done']] },
      { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, wide: true }];
  el.innerHTML = `${itemDatalist(items, dlId)}${quick ? `<div class="panel" style="border-left:3px solid var(--accent)"><b>${tr('Quick non-binding estimate')}</b><p class="small muted" style="margin:4px 0 0">${tr('No customer or location needed. The total is raised by 10% and rounded up to the whole euro. Not a binding offer.')}</p></div>` : ''}<div class="grid2"><div class="panel"><h2>Details</h2><form id="cHead">${formHtml(headDefs)}</form></div>
    <div class="panel"><h2>Totals</h2><div id="cTot"></div>${c.compare ? '<h2 style="margin-top:14px">Estimate vs actual</h2><div id="cCmp"></div>' : ''}</div></div>
    <div class="panel"><h2>Lines</h2><p class="small muted">Buy-in = your cost, Sell = what you charge. Type in the first box to pick an item from the database, or just type a description.</p><div id="cLines"></div></div>`;
  const cols = [
    { key: 'kind', label: 'Type', type: 'select', width: '90px', options: [['labour', 'Labour'], ['material', 'Material'], ['other', 'Other']] },
    { key: 'desc_item', label: 'Item / description', width: '32%' },
    { key: 'qty', label: 'Qty', type: 'number', width: '70px' }, { key: 'unit', label: 'Unit', width: '60px' },
    { key: 'unit_cost', label: 'Buy-in €', type: 'number', width: '90px' }, { key: 'unit_price', label: 'Sell €', type: 'number', width: '90px' },
    { key: 'vat_rate', label: 'VAT%', type: 'number', width: '60px' }
  ];
  const markup = quick ? 10 : (Number(c.markup_pct) || 0);
  const recalc = () => {
    let cost = 0, sellRaw = 0, hours = 0;
    rows.forEach((r) => { const qn = Number(r.qty) || 0; cost += qn * (Number(r.unit_cost) || 0); sellRaw += qn * (Number(r.unit_price) || 0); if (r.kind === 'labour') hours += qn; });
    let sell = sellRaw * (1 + markup / 100);
    if (quick) sell = Math.ceil(sell);
    const margin = sell - cost;
    $('#cTot').innerHTML = `<div class="kv"><div>Estimated hours</div><div>${fmt.num(hours)}</div><div>Total buy-in</div><div>${fmt.money(cost)}</div>${markup ? `<div>Subtotal sell</div><div>${fmt.money(sellRaw)}</div><div>${quick ? tr('+10% rounded up') : tr('Mark-up') + ' ' + markup + '%'}</div><div>+${fmt.money(sell - sellRaw)}</div>` : ''}<div>Total sell (ex. VAT)</div><div><b>${fmt.money(sell)}</b></div><div>Margin</div><div class="${margin < 0 ? 'neg' : ''}"><b>${fmt.money(margin)}</b> (${sell ? Math.round(margin / sell * 100) : 0}%)</div></div>`;
  };
  const getRows = makeLineEditor($('#cLines'), cols, rows, items, dlId, recalc);
  recalc();
  if (c.compare) { const cm = c.compare; $('#cCmp').innerHTML = `<div class="kv"><div>Budget</div><div>${fmt.money(cm.budget)}</div><div>Actual booked (sell)</div><div>${fmt.money(cm.actual_sell)}</div><div>Hours est. / actual</div><div>${fmt.num(cm.est_hours)} / ${fmt.num(cm.actual_hours)}</div><div>Over budget</div><div class="${cm.overrun ? 'neg' : 'pos'}"><b>${fmt.money(cm.sell_over)}</b> (${cm.over_pct}%)</div><div>Invoiced</div><div>${fmt.money(cm.invoiced)}</div></div>${cm.overrun ? '<p class="small neg">⚠ This job went over the budget.</p>' : ''}`; }
  const collect = () => { const d = readForm($('#cHead')); d.customer_id = d.customer_id || null; d.object_id = d.object_id || null; d.workorder_id = d.workorder_id || null; if (quick) d.quick = 1; d.lines = getRows().map((r) => ({ kind: r.kind, item_id: r.item_id || null, description: r.description || r.desc_item, qty: r.qty, unit: r.unit, unit_cost: r.unit_cost, unit_price: r.unit_price, vat_rate: r.vat_rate })); return d; };
  $('#cSave').onclick = async () => {
    try { const d = collect(); if (isNew) { const r = await api.post('/api/calculations', d); toast('Saved', 'ok'); location.hash = '#/calculations/' + r.id; } else { await api.put('/api/calculations/' + c.id, d); toast('Saved', 'ok'); router(); } }
    catch (e) { toast(e.message, 'error'); }
  };
  if ($('#cQuote')) $('#cQuote').onclick = async () => { if (!await confirmBox('Create a quotation from this calculation?', 'Create')) return; try { const r = await api.post('/api/calculations/' + c.id + '/to-quote'); toast('Quotation created', 'ok'); location.hash = '#/quotes/' + r.quote_id; } catch (e) { toast(e.message, 'error'); } };
});

// =================================================================== PURCHASING
route(/^#\/purchasing$/, async () => {
  const el = page('Purchasing', '<button class="btn primary" id="poNew">+ New purchase order</button>');
  $('#poNew').onclick = () => editPO(null);
  const tb = document.createElement('div'); tb.className = 'tabs'; el.appendChild(tb);
  const body = document.createElement('div'); el.appendChild(body);
  const views = {
    orders: async () => {
      const rows = await api.get('/api/purchase-orders');
      body.innerHTML = `<div class="panel">${rows.length ? `<table class="list"><thead><tr><th>Number</th><th>Supplier</th><th>Work order</th><th>Date</th><th class="r">Net</th><th>Lines</th><th>Status</th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="click" data-id="${r.id}"><td><b>${esc(r.number)}</b></td><td>${esc(r.supplier)}</td><td>${r.wo_number ? esc(r.wo_number) : ''}</td><td>${fmt.date(r.order_date)}</td><td class="r">${fmt.money(r.net)}</td><td>${r.line_count}</td><td><span class="badge ${r.status === 'received' ? 'accepted' : ''}">${esc(r.status)}</span></td></tr>`).join('')}
        </tbody></table>` : '<div class="empty">No purchase orders yet.</div>'}</div>`;
      $$('tr.click', body).forEach((tr) => (tr.onclick = () => editPO(Number(tr.dataset.id), () => views.orders())));
    },
    invoices: async () => {
      const r = await api.get('/api/supplier-invoices');
      body.innerHTML = `<div class="panel"><div class="flex" style="justify-content:space-between;margin-bottom:8px"><p class="small muted" style="margin:0">Purchase invoices feed the accounts-payable ledger and payment batches.</p><button class="btn sm" id="siNew">+ Supplier invoice</button></div>
        ${r.length ? `<table class="list"><thead><tr><th>Supplier</th><th>Invoice no.</th><th>Date</th><th>Due</th><th>Country</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>
        ${r.map((s) => `<tr class="click" data-id="${s.id}"><td><b>${esc(s.supplier)}</b></td><td>${esc(s.invoice_number || '')}</td><td>${fmt.date(s.invoice_date)}</td><td>${fmt.date(s.due_date)}</td><td>${esc(s.supplier_country || '')}</td><td class="r">${fmt.money(s.gross_amount)}</td><td><span class="badge ${s.status === 'paid' ? 'accepted' : s.status === 'in_payment' ? '' : 'rejected'}">${esc(s.status)}</span></td></tr>`).join('')}
        </tbody></table>` : '<div class="empty">No supplier invoices yet.</div>'}</div>`;
      $('#siNew').onclick = () => editSupplierInvoice(null, () => views.invoices());
      $$('tr.click', body).forEach((tr) => (tr.onclick = () => editSupplierInvoice(Number(tr.dataset.id), () => views.invoices())));
    }
  };
  tabs(tb, [['orders', 'Purchase orders'], ['invoices', 'Supplier invoices (AP)']], 'orders', (k) => views[k]());
  views.orders();
});

async function editPO(id, after) {
  const items = await itemsList();
  const workorders = await api.get('/api/workorders').catch(() => []);
  const po = id ? await api.get('/api/purchase-orders/' + id) : { lines: [{}], status: 'draft' };
  const dlId = 'poItems';
  const rows = (po.lines || []).map((l) => ({ ...l, desc_item: l.item_id ? ((items.find((x) => x.id === l.item_id)?.code || '') + ' — ' + l.description).replace(/^ — /, '') : l.description }));
  const woOpts = [['', '—'], ...workorders.map((x) => [x.id, x.number + ' — ' + (x.title || '')])];
  modal({ title: id ? 'Purchase order ' + po.number : 'New purchase order', wide: true,
    body: `${itemDatalist(items, dlId)}<form id="poF">${formHtml([
        { name: 'supplier', label: 'Supplier *', required: true, value: po.supplier },
        { name: 'supplier_email', label: 'Supplier email', value: po.supplier_email },
        { name: 'workorder_id', label: 'Linked work order (whole order)', type: 'select', value: po.workorder_id, options: woOpts },
        { name: 'order_date', label: 'Order date', type: 'date', value: po.order_date || todayIso() },
        { name: 'expected_date', label: 'Expected delivery', type: 'date', value: po.expected_date },
        { name: 'reference', label: 'Reference', value: po.reference },
        { name: 'notes', label: 'Notes', type: 'textarea', value: po.notes, wide: true }])}</form>
      <h3>Lines <span class="small muted">— set a work order per line to trace parts to the job</span></h3><div id="poLines"></div>
      ${id ? `<div class="flex" style="margin-top:10px;gap:8px"><button type="button" class="btn" id="poRecv">📥 Receive all into stock</button><span class="small muted">Status: ${esc(po.status)}</span></div>` : ''}`,
    buttons: [{ label: 'Close' },
      ...(id ? [{ label: 'Delete', cls: 'danger', onClick: async (close) => { if (!await confirmBox('Delete this purchase order?', 'Delete', 'danger')) return; await api.del('/api/purchase-orders/' + id); close(); toast('Deleted', 'ok'); after?.(); } }] : []),
      { label: 'Save', cls: 'primary', onClick: async (close, bg) => {
        const d = readForm($('#poF', bg));
        d.lines = getRows().map((r) => ({ item_id: r.item_id || null, description: r.description || r.desc_item, qty: r.qty, unit: r.unit, unit_cost: r.unit_cost, vat_rate: r.vat_rate, workorder_id: r.workorder_id || null }));
        try { if (id) await api.put('/api/purchase-orders/' + id, d); else await api.post('/api/purchase-orders', d); close(); toast('Saved', 'ok'); after?.(); } catch (e) { toast(e.message, 'error'); }
      } }],
    onOpen: (bg) => {
      const cols = [{ key: 'desc_item', label: 'Item / description', width: '34%' }, { key: 'qty', label: 'Qty', type: 'number', width: '70px' }, { key: 'unit', label: 'Unit', width: '60px' }, { key: 'unit_cost', label: 'Unit cost €', type: 'number', width: '100px' }, { key: 'vat_rate', label: 'VAT%', type: 'number', width: '60px' }, { key: 'workorder_id', label: 'Work order', type: 'select', width: '150px', options: woOpts }];
      window._poGetRows = makeLineEditor($('#poLines', bg), cols, rows, items, dlId);
      if ($('#poRecv', bg)) $('#poRecv', bg).onclick = async () => { if (!await confirmBox('Receive all outstanding quantities into stock?', 'Receive')) return; try { await api.post('/api/purchase-orders/' + id + '/receive', {}); toast('Received into stock', 'ok'); bg.querySelector('[data-x]').click(); after?.(); } catch (e) { toast(e.message, 'error'); } };
    } });
  function getRows() { return window._poGetRows(); }
}

async function editSupplierInvoice(id, after) {
  const pos = await api.get('/api/purchase-orders').catch(() => []);
  const si = id ? (await api.get('/api/supplier-invoices')).find((x) => x.id === id) || {} : {};
  const gl = await api.get('/api/gl-accounts').catch(() => []);
  modal({ title: id ? 'Supplier invoice' : 'New supplier invoice', wide: true,
    body: `<form id="siF">${formHtml([
      { name: 'supplier', label: 'Supplier *', required: true, value: si.supplier },
      { name: 'po_id', label: 'Purchase order', type: 'select', value: si.po_id, options: [['', '—'], ...pos.map((p) => [p.id, p.number + ' — ' + p.supplier])] },
      { name: 'invoice_number', label: 'Invoice number', value: si.invoice_number },
      { name: 'invoice_date', label: 'Invoice date', type: 'date', value: si.invoice_date || todayIso() },
      { name: 'due_date', label: 'Due date', type: 'date', value: si.due_date },
      { name: 'net_amount', label: 'Net amount €', type: 'number', value: si.net_amount },
      { name: 'vat_amount', label: 'VAT amount €', type: 'number', value: si.vat_amount },
      { name: 'gross_amount', label: 'Gross amount € *', type: 'number', value: si.gross_amount },
      { name: 'supplier_country', label: 'Supplier country', value: si.supplier_country || 'NL' },
      { name: 'supplier_iban', label: 'Supplier IBAN (for payment)', value: si.supplier_iban },
      { name: 'supplier_bic', label: 'Supplier BIC', value: si.supplier_bic },
      { name: 'gl_account', label: 'Ledger account', type: 'select', value: si.gl_account, options: [['', '—'], ...gl.filter((g) => g.type === 'cost').map((g) => [g.code, g.code + ' ' + g.name])] },
      { name: 'description', label: 'Description', type: 'textarea', value: si.description, wide: true }])}</form>`,
    buttons: [{ label: 'Close' },
      ...(id && si.status !== 'paid' ? [{ label: 'Mark paid', onClick: async (close) => { await api.post('/api/supplier-invoices/' + id + '/pay', {}); close(); toast('Marked paid', 'ok'); after?.(); } }] : []),
      ...(id ? [{ label: 'Delete', cls: 'danger', onClick: async (close) => { if (!await confirmBox('Delete this supplier invoice?', 'Delete', 'danger')) return; await api.del('/api/supplier-invoices/' + id); close(); toast('Deleted', 'ok'); after?.(); } }] : []),
      { label: 'Save', cls: 'primary', onClick: async (close, bg) => { const d = readForm($('#siF', bg)); try { if (id) await api.put('/api/supplier-invoices/' + id, d); else await api.post('/api/supplier-invoices', d); close(); toast('Saved', 'ok'); after?.(); } catch (e) { toast(e.message, 'error'); } } }] });
}

// ---------- work order: calculation compare + purchases trace ----------
async function drawWoCost(host, w) {
  host.innerHTML = '<div class="empty">Loading…</div>';
  const [cal, pur] = await Promise.all([
    api.get(`/api/workorders/${w.id}/calculation`).catch(() => ({ calculations: [], compare: null, actuals: null })),
    api.get(`/api/workorders/${w.id}/purchases`).catch(() => ({ order_lines: [], supplier_invoices: [] }))
  ]);
  const cm = cal.compare;
  host.innerHTML = `<div class="panel"><div class="flex" style="justify-content:space-between"><h2>Calculation vs actual</h2>${can('quotes.edit') ? (cal.calc_id ? `<a class="btn sm" href="#/calculations/${cal.calc_id}">Open calculation</a>` : `<a class="btn sm primary" href="#/calculations/new">+ New calculation</a>`) : ''}</div>
    ${cm ? `<div class="kpis"><div class="kpi"><div class="v">${fmt.money(cm.budget)}</div><div class="l">Budget</div></div>
      <div class="kpi"><div class="v">${fmt.money(cm.actual_sell)}</div><div class="l">Actual (booked)</div></div>
      <div class="kpi"><div class="v">${fmt.num(cm.actual_hours)}<span class="small muted"> / ${fmt.num(cm.est_hours)}h</span></div><div class="l">Hours actual / est.</div></div>
      <div class="kpi"><div class="v ${cm.overrun ? 'neg' : 'pos'}">${fmt.money(cm.sell_over)}</div><div class="l">Over budget (${cm.over_pct}%)</div></div></div>
      ${cm.overrun ? '<p class="small neg" style="margin-top:8px">⚠ This job has gone over the calculated/agreed amount.</p>' : '<p class="small pos" style="margin-top:8px">Within budget.</p>'}`
    : cal.actuals ? `<p class="small muted">No calculation linked. Booked so far: labour ${fmt.money(cal.actuals.labour_sell)}, materials ${fmt.money(cal.actuals.material_sell)} (${fmt.num(cal.actuals.hours)}h).</p>` : '<div class="empty">No cost data</div>'}</div>
    <div class="panel"><h2>Ordered parts (traceable to this job)</h2>${pur.order_lines.length ? `<table class="list"><thead><tr><th>PO</th><th>Supplier</th><th>Item</th><th class="r">Qty</th><th class="r">Received</th><th>Status</th></tr></thead><tbody>
      ${pur.order_lines.map((l) => `<tr><td><b>${esc(l.po_number)}</b></td><td>${esc(l.supplier)}</td><td>${esc(l.description || '')}</td><td class="r">${fmt.num(l.qty)}</td><td class="r">${fmt.num(l.qty_received)}</td><td><span class="badge ${l.po_status === 'received' ? 'accepted' : ''}">${esc(l.po_status)}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No parts ordered for this work order</div>'}
      ${can('purchasing') ? `<div style="margin-top:8px"><a class="btn sm" href="#/purchasing">Open purchasing</a></div>` : ''}
      ${pur.supplier_invoices && pur.supplier_invoices.length ? `<h3 style="margin-top:12px">Supplier invoices</h3><table class="list"><tbody>${pur.supplier_invoices.map((s) => `<tr><td>${esc(s.supplier)}</td><td>${esc(s.invoice_number || '')}</td><td class="r">${fmt.money(s.gross_amount)}</td><td><span class="badge">${esc(s.status)}</span></td></tr>`).join('')}</tbody></table>` : ''}</div>`;
}

// =================================================================== BOOKKEEPING
route(/^#\/bookkeeping$/, async () => {
  const el = page('Bookkeeping');
  el.innerHTML = '<p class="small muted" style="margin-bottom:10px">⚠ VAT and revenue figures are worksheets generated from the invoices in FieldPlan. Check them against your bookkeeping before filing a VAT return or annual accounts.</p>';
  const tb = document.createElement('div'); tb.className = 'tabs'; el.appendChild(tb);
  const body = document.createElement('div'); el.appendChild(body);
  const views = {
    revenue: bkRevenue, vat: bkVatReturn, vpb: bkVpbReturn, journal: bkJournal, receivables: bkReceivables, payables: bkPayables, reconcile: bkReconcile, batch: bkPaymentBatch, accounts: bkAccounts, vatcodes: bkVatCodes, close: yearCloseView
  };
  tabs(tb, [['revenue', 'Revenue'], ['vat', 'VAT return'], ['vpb', 'Corporation tax'], ['journal', 'Journal'], ['receivables', 'Debtors'], ['payables', 'Creditors'], ['reconcile', 'Reconciliation'], ['batch', 'Payment batch'], ['accounts', 'GL accounts'], ['vatcodes', 'VAT codes'], ['close', 'Year-end close']], 'revenue', (k) => views[k](body));
  bkRevenue(body);
});

function yearSelect(id, extra = '') { const y = new Date().getFullYear(); let o = ''; for (let i = y; i >= y - 8; i--) o += `<option value="${i}">${i}</option>`; return `<select id="${id}" class="notr" style="width:auto">${o}</select>${extra}`; }

async function bkRevenue(body) {
  body.innerHTML = `<div class="panel"><div class="flex" style="gap:10px;margin-bottom:10px"><label class="small">Group by <select id="rvGrp" class="notr" style="width:auto"><option value="month">Month</option><option value="year">Year</option></select></label></div><div id="rvOut"><div class="empty">Loading…</div></div></div>
    <div class="panel"><h2>Annual overview</h2><div id="rvAnnual"><div class="empty">Loading…</div></div></div>`;
  const load = async () => {
    const r = await api.get('/api/bookkeeping/revenue?group=' + $('#rvGrp').value);
    const max = Math.max(1, ...r.rows.map((x) => x.net));
    $('#rvOut').innerHTML = `<div class="small muted" style="margin-bottom:6px">Total net ${fmt.money(r.total_net)} · gross ${fmt.money(r.total_gross)}${r.earliest ? ' · since ' + fmt.date(r.earliest) : ''}</div>
      ${revenueGraph(r.rows.map((x) => [x.period, x.net]))}
      <table class="list" style="margin-top:12px"><thead><tr><th>Period</th><th class="r">Net</th><th class="r">VAT</th><th class="r">Gross</th></tr></thead><tbody>${r.rows.map((x) => `<tr><td>${esc(x.period)}</td><td class="r">${fmt.money(x.net)}</td><td class="r">${fmt.money(x.vat)}</td><td class="r">${fmt.money(x.gross)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No invoices yet</td></tr>'}</tbody></table>`;
  };
  $('#rvGrp').onchange = load; load();
  const a = await api.get('/api/bookkeeping/annual');
  $('#rvAnnual').innerHTML = a.rows.length ? `${revenueGraph(a.rows.map((x) => [x.year, x.revenue]))}<table class="list" style="margin-top:12px"><thead><tr><th>Year</th><th class="r">Revenue</th><th class="r">Purchase cost</th><th class="r">Gross margin</th></tr></thead><tbody>${a.rows.map((x) => `<tr><td><b>${esc(x.year)}</b></td><td class="r">${fmt.money(x.revenue)}</td><td class="r">${fmt.money(x.cost)}</td><td class="r ${x.margin < 0 ? 'neg' : ''}">${fmt.money(x.margin)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No data yet</div>';
}

// simple inline SVG bar graph
function revenueGraph(pairs) {
  if (!pairs.length) return '';
  const w = Math.max(320, pairs.length * 46), h = 160, pad = 24, max = Math.max(1, ...pairs.map((p) => p[1]));
  const bw = (w - pad * 2) / pairs.length;
  const everyN = Math.ceil(pairs.length / 12);
  let bars = '';
  pairs.forEach((p, i) => {
    const bh = Math.max(0, (p[1] / max) * (h - pad * 2));
    const x = pad + i * bw + bw * 0.15, y = h - pad - bh;
    bars += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="var(--accent,#1f4e8c)"><title>' + esc(p[0]) + ': ' + fmt.money(p[1]) + '</title></rect>';
    if (i % everyN === 0) bars += '<text x="' + (x + bw * 0.35).toFixed(1) + '" y="' + (h - 8) + '" font-size="9" text-anchor="middle" fill="var(--muted,#789)">' + esc(String(p[0]).slice(-5)) + '</text>';
  });
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="max-width:100%;height:160px;overflow:visible"><line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="var(--line,#ccc)"/>' + bars + '</svg>';
}

const VAT_RUBRIEKEN = ['1a', '1b', '1c', '1d', '1e', '2a', '3a', '3b', '3c', '4a', '4b', '5a', '5b', '5c'];
async function bkVatReturn(body) {
  body.innerHTML = `<div class="panel"><div class="flex" style="gap:10px;margin-bottom:10px;align-items:center">${tr('Period')}: ${yearSelect('vrYear')} <select id="vrQ" class="notr" style="width:auto"><option value="">${tr('Whole year')}</option><option value="1">Q1</option><option value="2">Q2</option><option value="3">Q3</option><option value="4">Q4</option></select></div><div id="vrOut"><div class="empty">Loading…</div></div></div>`;
  const periodQs = () => `year=${$('#vrYear').value}${$('#vrQ').value ? '&quarter=' + $('#vrQ').value : ''}`;
  const load = async () => {
    const r = await api.get(`/api/bookkeeping/vat-return?${periodQs()}`);
    const rb = r.rubrieken;
    const row = (k) => `<tr${k === '5a' || k === '5c' ? ' style="border-top:2px solid var(--line,#ccc)"' : ''}><td><b>${k}</b></td><td>${esc(rb[k].label)}</td><td class="r">${rb[k].net != null ? fmt.money(rb[k].net) : ''}</td><td class="r"><b>${rb[k].vat != null ? fmt.money(rb[k].vat) : ''}</b></td></tr>`;
    const missLabel = { company_vat: tr('VAT number'), company_name: tr('Company name'), company_rsin: 'RSIN', company_coc: tr('CoC number') };
    const miss = (r.missing_fields || []);
    const qs = periodQs();
    $('#vrOut').innerHTML = `${miss.length ? `<div style="margin-bottom:10px;padding:10px 12px;border:1px solid var(--warn);border-left:5px solid var(--warn);border-radius:6px;background:rgba(217,138,28,.08)">⚠ ${tr('Before you can file, add these company details in Settings')}: <b>${miss.map((m) => esc(missLabel[m] || m)).join(', ')}</b></div>` : ''}
      <table class="list"><thead><tr><th>${tr('Rubriek')}</th><th>${tr('Description')}</th><th class="r">${tr('Amount (excl.)')}</th><th class="r">${tr('VAT')}</th></tr></thead><tbody>${VAT_RUBRIEKEN.map(row).join('')}</tbody></table>
      <p class="small ${rb['5c'].vat >= 0 ? '' : 'pos'}" style="margin-top:8px">${rb['5c'].vat >= 0 ? tr('To pay') : tr('To receive')}: <b>${fmt.money(Math.abs(rb['5c'].vat))}</b></p>
      <div class="flex" style="gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn primary" id="vrFile">${tr('File VAT return')}</button>
        <a class="btn sm" href="/api/bookkeeping/vat-return.xbrl?${qs}" download>${tr('Download')} XBRL</a>
        <a class="btn sm" href="/api/bookkeeping/vat-return.xml?${qs}" download>${tr('Download')} XML</a>
        <a class="btn sm" href="/api/bookkeeping/icp.xml?${qs}" download>ICP (EU)</a>
        <a class="btn sm" href="/api/bookkeeping/auditfile.xaf?${qs}" download>${tr('Audit file')} (XAF)</a>
      </div>
      <p class="small muted" style="margin-top:8px">${esc(r.note || '')}</p>`;
    $('#vrFile').onclick = fileReturn;
  };
  const fileReturn = async () => {
    try {
      const res = await api.post('/api/bookkeeping/vat-return/file', { year: $('#vrYear').value, quarter: $('#vrQ').value || undefined });
      if (res.submitted) { toast(tr('VAT return filed with the Tax Office'), 'ok'); load(); return; }
      modal({ title: tr('File VAT return'), body: `<p>${esc(res.instructions || tr('This VAT return has been prepared. Submit the file below to the Tax Office (Belastingdienst) through Mijn Belastingdienst Zakelijk or your fiscal intermediary.'))}</p>
        <p class="small">${tr('Amount to pay')}: <b>${fmt.money(Math.abs(res.to_pay || 0))}</b></p>`, buttons: [{ label: tr('Close') }, { label: tr('Download') + ' XBRL', cls: 'primary', onClick: (close) => { downloadText(res.xbrl, res.filename || 'vat-return.xbrl'); close(); } }] });
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#vrYear').onchange = load; $('#vrQ').onchange = load; load();
}

async function bkVpbReturn(body) {
  body.innerHTML = `<div class="panel"><div class="flex" style="gap:10px;margin-bottom:10px;align-items:center">${tr('Year')}: ${yearSelect('vpYear')}</div><div id="vpOut"><div class="empty">Loading…</div></div></div>`;
  let adj = [];
  const load = async () => {
    const year = $('#vpYear').value;
    const r = await api.get('/api/bookkeeping/vpb-return?year=' + year);
    adj = (r.vpb.adjustments || []).map((a) => ({ label: a.label, amount: a.amount }));
    const v = r.vpb, b = r.breakdown, miss = r.missing_fields || [];
    const fmtPct = (x) => (x * 100).toFixed(1).replace(/\.0$/, '') + '%';
    $('#vpOut').innerHTML = `
      ${!r.liable ? `<div style="margin-bottom:10px;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--panel)">ℹ ${tr('This company is not marked as liable for corporation tax (it may be a sole proprietorship or partnership that files income tax instead). You can still prepare a return; change this in Settings → Tax filing.')}</div>` : ''}
      ${miss.length ? `<div style="margin-bottom:10px;padding:10px 12px;border:1px solid var(--warn);border-left:5px solid var(--warn);border-radius:6px;background:rgba(217,138,28,.08)">⚠ ${tr('Before you can file, add these company details in Settings')}: <b>${miss.map((m) => esc(m === 'company_rsin' ? 'RSIN' : m === 'company_name' ? tr('Company name') : m)).join(', ')}</b></div>` : ''}
      <div class="panel" style="background:var(--panel)"><h3>${tr('Result from your bookkeeping')} (${esc(year)})</h3>
        <table class="list"><tbody>
          <tr><td>${tr('Revenue (invoices)')}</td><td class="r">${fmt.money(b.revenue)}</td></tr>
          <tr><td>${tr('Costs (purchase/cost invoices)')}</td><td class="r">− ${fmt.money(b.cost)}</td></tr>
          <tr style="border-top:1px solid var(--line)"><td><b>${tr('Result before tax')}</b></td><td class="r"><b>${fmt.money(b.result)}</b></td></tr>
        </tbody></table>
        <label class="small" style="display:block;margin-top:8px">${tr('Override result before tax (optional — use your accountant\'s figure incl. wages, depreciation, etc.)')}<br><input type="number" step="1" id="vpOverride" class="notr" style="width:200px" value="${r.result_override != null ? r.result_override : ''}" placeholder="${b.result}"></label>
      </div>
      <div class="panel" style="background:var(--panel)"><h3>${tr('Fiscal corrections')}</h3>
        <p class="small muted">${tr('Add amounts that raise taxable profit (e.g. non-deductible costs) as positive, and deductions (e.g. investment deduction) as negative.')}</p>
        <table class="list" id="vpAdj"><tbody></tbody></table>
        <button class="btn sm" id="vpAddAdj" type="button">+ ${tr('Add correction')}</button>
        <label class="small" style="display:block;margin-top:10px">${tr('Losses to carry forward from earlier years (opening balance)')}<br><input type="number" step="1" id="vpLoss" class="notr" style="width:200px" value="${v.openingLoss || 0}"></label>
        <label class="small" style="display:block;margin-top:8px">${tr('Notes')}<br><textarea id="vpNotes" class="notr" style="width:100%;max-width:520px;height:48px">${esc(r.notes || '')}</textarea></label>
        <div style="margin-top:10px"><button class="btn primary" id="vpSave" type="button">${tr('Recalculate & save')}</button></div>
      </div>
      <div class="panel"><h3>${tr('Corporation tax calculation')} ${v.assumed ? `<span class="small muted">(${tr('rates assumed from')} ${v.assumed})</span>` : ''}</h3>
        <table class="list"><tbody>
          <tr><td>${tr('Result before tax')}</td><td class="r">${fmt.money(v.commercialResult)}</td></tr>
          <tr><td>${tr('Fiscal corrections')}</td><td class="r">${fmt.money(v.adjustmentsTotal)}</td></tr>
          <tr style="border-top:1px solid var(--line)"><td><b>${tr('Taxable profit')}</b></td><td class="r"><b>${fmt.money(v.fiscalProfit)}</b></td></tr>
          <tr><td>${tr('Losses set off')}</td><td class="r">− ${fmt.money(v.lossUsed)}</td></tr>
          <tr style="border-top:1px solid var(--line)"><td><b>${tr('Taxable amount')}</b></td><td class="r"><b>${fmt.money(v.taxableAmount)}</b></td></tr>
          <tr><td>${fmt.money(v.taxableLow)} × ${fmtPct(v.lowRate)} (${tr('up to')} ${fmt.money(v.bracketLimit)})</td><td class="r">${fmt.money(v.taxLow)}</td></tr>
          ${v.taxableHigh ? `<tr><td>${fmt.money(v.taxableHigh)} × ${fmtPct(v.highRate)}</td><td class="r">${fmt.money(v.taxHigh)}</td></tr>` : ''}
          <tr style="border-top:2px solid var(--line,#ccc)"><td><b>${tr('Corporation tax due')}</b></td><td class="r"><b>${fmt.money(v.taxDue)}</b></td></tr>
          ${v.closingLoss ? `<tr><td class="small muted">${tr('Losses remaining to carry forward')}</td><td class="r small muted">${fmt.money(v.closingLoss)}</td></tr>` : ''}
        </tbody></table>
        <div class="flex" style="gap:8px;margin-top:12px;flex-wrap:wrap">
          <button class="btn primary" id="vpFile" type="button">${tr('File corporation tax return')}</button>
          <a class="btn sm" href="/api/bookkeeping/vpb-return.xbrl?year=${esc(year)}" download>${tr('Download')} XBRL</a>
          <a class="btn sm" href="/api/bookkeeping/vpb-return.xml?year=${esc(year)}" download>${tr('Download')} XML</a>
        </div>
        <p class="small muted" style="margin-top:8px">${esc(r.note || '')}</p>
      </div>`;
    renderAdj();
    $('#vpAddAdj').onclick = () => { adj.push({ label: '', amount: 0 }); renderAdj(); };
    $('#vpSave').onclick = save;
    $('#vpFile').onclick = fileReturn;
  };
  const renderAdj = () => {
    const tb = $('#vpAdj tbody', body); if (!tb) return;
    tb.innerHTML = adj.map((a, i) => `<tr><td><input class="notr vpAdjL" data-i="${i}" style="width:100%" value="${esc(a.label)}" placeholder="${tr('Description')}"></td><td style="width:140px"><input type="number" step="1" class="notr vpAdjA" data-i="${i}" style="width:120px" value="${a.amount}"></td><td class="r" style="width:30px"><button class="btn sm vpAdjX" data-i="${i}" type="button">✕</button></td></tr>`).join('') || `<tr><td colspan="3" class="small muted">${tr('No corrections')}</td></tr>`;
    $$('.vpAdjL', body).forEach((e) => (e.oninput = () => { adj[Number(e.dataset.i)].label = e.value; }));
    $$('.vpAdjA', body).forEach((e) => (e.oninput = () => { adj[Number(e.dataset.i)].amount = Number(e.value) || 0; }));
    $$('.vpAdjX', body).forEach((e) => (e.onclick = () => { adj.splice(Number(e.dataset.i), 1); renderAdj(); }));
  };
  const save = async () => {
    try {
      await api.put('/api/bookkeeping/vpb-return?year=' + $('#vpYear').value, { opening_loss: Number($('#vpLoss').value) || 0, result_override: $('#vpOverride').value === '' ? '' : Number($('#vpOverride').value), adjustments: adj.filter((a) => a.label || a.amount), notes: $('#vpNotes').value });
      toast(tr('Saved'), 'ok'); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const fileReturn = async () => {
    try {
      const res = await api.post('/api/bookkeeping/vpb-return/file', { year: $('#vpYear').value });
      if (res.submitted) { toast(tr('Corporation tax return filed with the Tax Office'), 'ok'); load(); return; }
      modal({ title: tr('File corporation tax return'), body: `<p>${esc(res.instructions || '')}</p><p class="small">${tr('Amount to pay')}: <b>${fmt.money(Math.abs(res.to_pay || 0))}</b></p>`, buttons: [{ label: tr('Close') }, { label: tr('Download') + ' XBRL', cls: 'primary', onClick: (close) => { downloadText(res.xbrl, res.filename || 'vpb-aangifte.xbrl'); close(); } }] });
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#vpYear').onchange = load; load();
}

async function bkJournal(body) {
  body.innerHTML = `<div class="panel"><div class="flex" style="gap:10px;margin-bottom:10px">Period: ${yearSelect('jrYear')} <select id="jrQ" class="notr" style="width:auto"><option value="">Whole year</option><option value="1">Q1</option><option value="2">Q2</option><option value="3">Q3</option><option value="4">Q4</option></select></div><div id="jrOut"><div class="empty">Loading…</div></div></div>`;
  const load = async () => {
    const r = await api.get(`/api/bookkeeping/journal?year=${$('#jrYear').value}${$('#jrQ').value ? '&quarter=' + $('#jrQ').value : ''}`);
    $('#jrOut').innerHTML = r.entries.length ? `<table class="list"><thead><tr><th>Date</th><th>Doc</th><th>Relation</th><th>Account</th><th></th><th class="r">Debit</th><th class="r">Credit</th></tr></thead><tbody>
      ${r.entries.map((e) => e.lines.map((l, i) => `<tr><td>${i === 0 ? fmt.date(e.date) : ''}</td><td>${i === 0 ? esc(e.doc) : ''}</td><td>${i === 0 ? esc(e.relation || '') : ''}</td><td>${esc(l.account)}</td><td class="small">${esc(l.name)}</td><td class="r">${l.debit ? fmt.money(l.debit) : ''}</td><td class="r">${l.credit ? fmt.money(l.credit) : ''}</td></tr>`).join('')).join('')}
      <tr><td colspan="5" class="r"><b>Total</b></td><td class="r"><b>${fmt.money(r.total_debit)}</b></td><td class="r"><b>${fmt.money(r.total_credit)}</b></td></tr></tbody></table>` : '<div class="empty">No postings in this period</div>';
  };
  $('#jrYear').onchange = load; $('#jrQ').onchange = load; load();
}

async function bkReceivables(body) {
  const r = await api.get('/api/bookkeeping/receivables');
  body.innerHTML = `<div class="panel"><h2>Accounts receivable (debiteuren) — ${fmt.money(r.total)}</h2>${r.rows.length ? `<table class="list"><thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Due</th><th class="r">Outstanding</th></tr></thead><tbody>
    ${r.rows.map((x) => `<tr class="click" onclick="location.hash='#/invoices/${x.id}'"><td><b>${esc(x.number)}</b></td><td>${esc(x.customer_name || '')}</td><td>${fmt.date(x.invoice_date)}</td><td class="${x.due_date < todayIso() ? 'neg' : ''}">${fmt.date(x.due_date)}</td><td class="r">${fmt.money(x.outstanding)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing outstanding</div>'}</div>`;
}

async function bkPayables(body) {
  const r = await api.get('/api/bookkeeping/payables');
  body.innerHTML = `<div class="panel"><h2>Accounts payable (crediteuren) — ${fmt.money(r.total)}</h2>${r.rows.length ? `<table class="list"><thead><tr><th>Supplier</th><th>Invoice</th><th>Date</th><th>Due</th><th>Country</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>
    ${r.rows.map((x) => `<tr class="click" data-id="${x.id}"><td><b>${esc(x.supplier)}</b></td><td>${esc(x.invoice_number || '')}</td><td>${fmt.date(x.invoice_date)}</td><td class="${x.due_date < todayIso() ? 'neg' : ''}">${fmt.date(x.due_date)}</td><td>${esc(x.supplier_country || '')}</td><td class="r">${fmt.money(x.gross_amount)}</td><td><span class="badge ${x.status === 'in_payment' ? '' : 'rejected'}">${esc(x.status)}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing to pay</div>'}</div>`;
  $$('tr.click', body).forEach((tr) => (tr.onclick = () => editSupplierInvoice(Number(tr.dataset.id), () => bkPayables(body))));
}

async function bkReconcile(body) {
  const r = await api.get('/api/bookkeeping/reconciliation');
  body.innerHTML = `<div class="panel"><h2>Reconciliation — receivable vs payable</h2>
    <div class="kpis"><div class="kpi"><div class="v">${fmt.money(r.receivable)}</div><div class="l">To receive (debtors)${r.overdue_receivable ? ` · ${r.overdue_receivable} overdue` : ''}</div></div>
      <div class="kpi"><div class="v">${fmt.money(r.payable)}</div><div class="l">To pay (creditors)${r.overdue_payable ? ` · ${r.overdue_payable} overdue` : ''}</div></div>
      <div class="kpi"><div class="v ${r.net_position < 0 ? 'neg' : 'pos'}">${fmt.money(r.net_position)}</div><div class="l">Net position</div></div>
      <div class="kpi"><div class="v">${fmt.money(r.in_payment)}</div><div class="l">Payment on its way (${r.in_payment_count})</div></div></div>
    <p class="small muted" style="margin-top:10px">A positive net position means more money is coming in than going out. "Payment on its way" are purchase invoices already put in a payment batch but not yet confirmed paid.</p></div>`;
}

async function bkPaymentBatch(body) {
  const r = await api.get('/api/bookkeeping/payables');
  const payable = r.rows.filter((x) => x.status === 'open');
  body.innerHTML = `<div class="panel"><h2>Pay suppliers — SEPA batch</h2><p class="small muted">Select purchase invoices to pay (including Germany, Poland and other SEPA countries). A bank file (pain.001) is generated to upload to your bank.</p>
    <label class="small">Execution date <input type="date" id="pbDate" value="${todayIso()}" class="notr" style="width:auto"></label>
    ${payable.length ? `<table class="list" style="margin-top:8px"><thead><tr><th><input type="checkbox" id="pbAll"></th><th>Supplier</th><th>Invoice</th><th>Country</th><th>IBAN</th><th class="r">Amount</th></tr></thead><tbody>
      ${payable.map((x) => `<tr><td><input type="checkbox" class="pbChk" value="${x.id}" data-amt="${x.gross_amount}" ${x.supplier_iban ? '' : 'disabled title="no IBAN"'}></td><td>${esc(x.supplier)}</td><td>${esc(x.invoice_number || '')}</td><td>${esc(x.supplier_country || '')}</td><td class="small">${esc(x.supplier_iban || '—')}</td><td class="r">${fmt.money(x.gross_amount)}</td></tr>`).join('')}</tbody></table>
      <div class="flex" style="margin-top:10px;gap:8px;align-items:center"><b id="pbTot">€ 0,00</b><button class="btn" id="pbGen">⬇ Generate bank file</button><button class="btn primary" id="pbGenMark">⬇ Generate &amp; mark "payment on its way"</button></div>` : '<div class="empty">No open supplier invoices to pay</div>'}</div>`;
  const sel = () => $$('.pbChk:checked', body);
  const upd = () => { const t = sel().reduce((a, c) => a + Number(c.dataset.amt || 0), 0); $('#pbTot') && ($('#pbTot').textContent = fmt.money(t)); };
  if ($('#pbAll')) $('#pbAll').onchange = (e) => { $$('.pbChk:not([disabled])', body).forEach((c) => (c.checked = e.target.checked)); upd(); };
  $$('.pbChk', body).forEach((c) => (c.onchange = upd));
  const gen = async (confirm) => {
    const ids = sel().map((c) => Number(c.value)); if (!ids.length) return toast('Select at least one invoice', 'error');
    try { const res = await api.post('/api/bookkeeping/payment-batch', { invoice_ids: ids, execution_date: $('#pbDate').value, confirm }); downloadText(res.pain001, `payment-batch-${res.batch_ref}.xml`); toast(`Batch of ${res.count} · ${fmt.money(res.total)}`, 'ok'); if (confirm) bkPaymentBatch(body); } catch (e) { toast(e.message, 'error'); }
  };
  if ($('#pbGen')) $('#pbGen').onclick = () => gen(false);
  if ($('#pbGenMark')) $('#pbGenMark').onclick = () => gen(true);
}
function downloadText(text, name) { const b = new Blob([text], { type: 'application/xml' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

const GL_ROLES = [['', '— none —'], ['debtors', 'Debtors (receivables)'], ['creditors', 'Creditors (payables)'], ['vat_out_high', 'VAT payable — high'], ['vat_out_low', 'VAT payable — low'], ['vat_out_other', 'VAT payable — other'], ['vat_reverse', 'VAT reverse-charged'], ['vat_in', 'Input VAT (voorbelasting)'], ['vat_suspense', 'VAT suspense (saldo)'], ['rev_high', 'Revenue — high rate'], ['rev_low', 'Revenue — low rate'], ['rev_zero', 'Revenue — 0% / exempt'], ['rev_reverse', 'Revenue — reverse charge'], ['rev_export', 'Revenue — export'], ['rev_eu', 'Revenue — within EU'], ['cost', 'Costs / purchases']];
const GL_ROLE_LABEL = Object.fromEntries(GL_ROLES.map((r) => r));
async function bkAccounts(body) {
  const rows = await api.get('/api/gl-accounts?all=1');
  body.innerHTML = `<div class="panel"><div class="flex" style="justify-content:space-between"><h2>General ledger accounts</h2><button class="btn sm" id="glNew">+ Account</button></div>
    <p class="small muted">${tr('You can change any account number to the one your bookkeeper uses — always, even for the VAT, debtor and revenue accounts. FieldPlan follows each account by its role, so the journal and VAT return keep working after you renumber.')}</p>
    <table class="list"><thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Role</th><th>VAT</th><th></th></tr></thead><tbody>
    ${rows.map((g) => `<tr><td><b>${esc(g.code)}</b></td><td>${esc(g.name)}</td><td>${esc(g.type)}</td><td class="small muted">${esc(GL_ROLE_LABEL[g.role || ''] || g.role || '')}</td><td>${esc(g.vat_code || '')}</td><td class="r"><button class="btn sm" data-edit="${g.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`;
  const edit = (g) => modal({ title: g ? 'Edit account' : 'New account', body: `<form id="glF">${formHtml([{ name: 'code', label: 'Account number *', required: true, value: g?.code }, { name: 'name', label: 'Name *', required: true, value: g?.name }, { name: 'type', label: 'Type', type: 'select', value: g?.type, options: [['revenue', 'Revenue'], ['cost', 'Cost'], ['asset', 'Asset'], ['liability', 'Liability'], ['vat', 'VAT'], ['other', 'Other']] }, { name: 'role', label: 'Role (how FieldPlan uses it)', type: 'select', value: g?.role || '', options: GL_ROLES }, { name: 'vat_code', label: 'Default VAT rate', value: g?.vat_code }])}<p class="small muted">${tr('Changing the account number is always allowed.')}</p></form>`, buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, bg) => { const d = readForm($('#glF', bg)); try { if (g) await api.put('/api/gl-accounts/' + g.id, d); else await api.post('/api/gl-accounts', d); close(); toast('Saved', 'ok'); bkAccounts(body); } catch (e) { toast(e.message, 'error'); } } }] });
  $('#glNew').onclick = () => edit(null);
  $$('[data-edit]', body).forEach((b) => (b.onclick = () => edit(rows.find((x) => x.id === Number(b.dataset.edit)))));
}

// ---------- close off the booking year (used in Finance → Year-end close and the Sales & finance menu) ----------
async function yearCloseView(host) {
  const isAdmin = ME.role === 'admin';
  const r = await api.get('/api/year-closes');
  const start = Math.min(r.earliest_invoice_year || r.current_year, r.current_year - 1);
  const years = []; for (let y = r.current_year; y >= start; y--) years.push(y);
  host.innerHTML = `<div class="panel"><h2>Close off the booking year</h2>
    <p class="small muted">Closing a year locks every invoice and payment dated in that year — they can no longer be created, changed or deleted — so the figures you filed stay fixed. ${isAdmin ? 'An administrator can reopen a year if a correction is needed.' : 'Only an administrator can close or reopen a year.'}</p>
    <table class="list"><thead><tr><th>Year</th><th>Status</th><th>Closed</th><th></th></tr></thead><tbody>
    ${years.map((y) => { const c = r.rows.find((x) => x.year === y); return `<tr><td><b>${y}</b></td><td>${c ? '<span class="badge rejected">🔒 Closed</span>' : '<span class="badge accepted">Open</span>'}</td><td class="small muted">${c ? esc(fmt.dt(c.closed_at)) + (c.closed_by_name ? ' · ' + esc(c.closed_by_name) : '') : ''}</td><td class="r">${isAdmin ? (c ? `<button class="btn sm" data-reopen="${y}">Reopen</button>` : `<button class="btn sm danger" data-close="${y}">Close ${y}</button>`) : ''}</td></tr>`; }).join('')}
    </tbody></table></div>`;
  $$('[data-close]', host).forEach((b) => (b.onclick = async () => { const y = b.dataset.close; if (!await confirmBox(`Close the ${y} booking year? Invoices and payments dated in ${y} will be locked.`, 'Close year', 'danger')) return; try { await api.post('/api/year-closes', { year: Number(y) }); toast(`${y} closed`, 'ok'); yearCloseView(host); } catch (e) { fail(e); } }));
  $$('[data-reopen]', host).forEach((b) => (b.onclick = async () => { const y = b.dataset.reopen; if (!await confirmBox(`Reopen the ${y} booking year? Changes to ${y} become possible again.`, 'Reopen')) return; try { await api.del('/api/year-closes/' + y); toast(`${y} reopened`, 'ok'); yearCloseView(host); } catch (e) { fail(e); } }));
}
route(/^#\/year-close$/, async () => { const el = page('Year-end close', '', '<a href="#/bookkeeping">Finance</a>'); const host = document.createElement('div'); el.appendChild(host); yearCloseView(host); });

async function bkVatCodes(body) {
  const rows = await api.get('/api/vat-codes');
  body.innerHTML = `<div class="panel"><div class="flex" style="justify-content:space-between"><h2>VAT codes</h2><button class="btn sm" id="vcNew">+ Code</button></div>
    <table class="list"><thead><tr><th>Code</th><th>Name</th><th class="r">Rate</th><th>Applies to</th><th>Rubriek</th><th></th></tr></thead><tbody>
    ${rows.map((v) => `<tr><td><b>${esc(v.code)}</b></td><td>${esc(v.name)}</td><td class="r">${fmt.num(v.rate)}%</td><td>${esc(v.kind)}</td><td>${esc(v.rubriek || '')}</td><td class="r"><button class="btn sm" data-edit="${v.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`;
  const edit = (v) => modal({ title: v ? 'Edit VAT code' : 'New VAT code', body: `<form id="vcF">${formHtml([{ name: 'code', label: 'Code *', required: true, value: v?.code }, { name: 'name', label: 'Name *', required: true, value: v?.name }, { name: 'rate', label: 'Rate %', type: 'number', value: v?.rate }, { name: 'kind', label: 'Applies to', type: 'select', value: v?.kind, options: [['both', 'Sales & purchases'], ['sale', 'Sales'], ['purchase', 'Purchases']] }, { name: 'rubriek', label: 'VAT return rubriek', value: v?.rubriek }])}</form>`, buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, bg) => { const d = readForm($('#vcF', bg)); try { if (v) await api.put('/api/vat-codes/' + v.id, d); else await api.post('/api/vat-codes', d); close(); toast('Saved', 'ok'); bkVatCodes(body); } catch (e) { toast(e.message, 'error'); } } }] });
  $('#vcNew').onclick = () => edit(null);
  $$('[data-edit]', body).forEach((b) => (b.onclick = () => edit(rows.find((x) => x.id === Number(b.dataset.edit)))));
}
