/* FieldPlan — office screens: dashboard, customers, objects, items, users, settings */
'use strict';
const isOfficeRole = (r = ME.role) => ['admin', 'planner', 'administration'].includes(r);
const canFinance = () => can('invoices.edit');
const canPlan = () => can('planning.edit');

// ---------- dashboard ----------
route(/^#\/dashboard$/, async () => {
  const el = page('Dashboard', `<a class="btn primary" data-perm="workorders.edit" href="#/workorders/new">+ New work order</a>${canPlan() ? '<a class="btn" href="#/planning">Planning board</a>' : ''}`);
  const d = await api.get('/api/dashboard');
  el.innerHTML = `<div class="grid4" style="margin-bottom:14px">
    <div class="kpi" onclick="go('#/workorders?status=new')"><div class="l">New work orders</div><div class="v">${d.wo.new}</div><div class="small muted">${d.unplanned} not yet planned</div></div>
    <div class="kpi" onclick="go('#/workorders?status=planned,in_progress')"><div class="l">Planned / in progress</div><div class="v">${d.wo.planned} / ${d.wo.in_progress}</div></div>
    <div class="kpi" onclick="go('#/workorders?status=completed')"><div class="l">Completed, to invoice</div><div class="v">${d.toInvoice.length}</div></div>
    <div class="kpi" onclick="go('#/planning')"><div class="l">Planned this year</div><div class="v">${d.plannedThisYear ?? 0}</div><div class="small muted">work orders scheduled in ${new Date().getFullYear()}</div></div>
    ${d.finance ? `<div class="kpi" onclick="go('#/invoices')"><div class="l">Open invoices</div><div class="v">${fmt.money(d.openInvoices.amount)}</div><div class="small muted">${d.openInvoices.count} invoices · ${d.overdue.length} overdue · ${d.unmatched} unmatched payments</div></div>` : ''}</div>
  ${dashWaiting(d.longestWaiting)}${dashLowStock(d.lowStock)}
  <div class="grid2"><div class="panel"><div class="panel-head"><h2>Today in the field</h2></div>
    ${d.todayAppointments.length ? `<table class="list"><tbody>${d.todayAppointments.map((a) => `<tr class="click" onclick="${a.workorder_id ? `go('#/workorders/${a.workorder_id}')` : ''}"><td>${avatar(a.user_name, a.user_color)}</td><td>${esc(a.user_name)}</td><td class="nowrap">${fmt.time(a.start)}–${fmt.time(a.end)}</td><td>${esc(a.wo_number || '')} ${esc(a.title)}<div class="muted small">${esc(a.object_city || '')}</div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing planned today</div>'}</div>
  <div class="panel" data-perm="invoices.view workorders.view"><div class="panel-head"><h2>Ready to invoice</h2></div>
    ${d.toInvoice.length ? `<table class="list"><tbody>${d.toInvoice.map((w) => `<tr class="click" onclick="go('#/workorders/${w.id}')"><td>${esc(w.number)}</td><td>${esc(w.title)}<div class="muted small">${esc(w.customer_name)}</div></td><td class="muted">${fmt.date(w.completed_at)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing to invoice</div>'}</div>
  <div class="panel"><div class="panel-head"><h2>Maintenance due (60 days)</h2></div>
    ${d.maintenanceDue.length ? `<table class="list"><tbody>${d.maintenanceDue.map((o) => `<tr class="click" onclick="go('#/objects/${o.id}')"><td>${esc(o.code)}</td><td>${esc(o.name)}<div class="muted small">${esc(o.city)}</div></td><td>${fmt.date(o.next_maintenance)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No maintenance due</div>'}</div>
  <div class="panel ${d.finance ? '' : 'hidden'}"><div class="panel-head"><h2>Overdue invoices</h2></div>
    ${d.overdue.length ? `<table class="list"><tbody>${d.overdue.map((i) => `<tr class="click" onclick="go('#/invoices/${i.id}')"><td>${esc(i.number)}</td><td>${esc(i.customer_name)}</td><td>${fmt.date(i.due_date)}</td><td class="r">${fmt.money(i.open_amount)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No overdue invoices</div>'}</div></div>`;
});

// Longest waiting active work order (new / planned / in progress), oldest first
const waitDays = (s) => Math.max(0, Math.floor((Date.now() - new Date(String(s).replace(' ', 'T') + 'Z').getTime()) / 864e5));
function dashWaiting(list) {
  if (!list || !list.length) return '';
  const [top, ...rest] = list;
  const row = (w) => `<tr class="click" onclick="go('#/workorders/${w.id}')"><td class="nowrap"><b>${waitDays(w.created_at)}</b> <span class="small muted">days</span></td><td>${esc(w.number)}</td><td>${esc(w.title)}<div class="small muted">${esc(w.customer_name || '')}${w.object_city ? ' · ' + esc(w.object_city) : ''}</div></td><td>${badge(w.status)}</td><td class="small">${w.next_visit ? fmt.dt(w.next_visit.replace('T', ' ')) : '<span class="muted">not planned</span>'}</td></tr>`;
  return `<div class="panel waiting-panel"><div class="panel-head"><h2>⏳ Longest waiting</h2><div class="actions"><a class="btn sm" href="#/workorders?status=new,planned,in_progress">All active work orders</a></div></div>
    <div class="waiting-top click" onclick="go('#/workorders/${top.id}')"><div class="waiting-days">${waitDays(top.created_at)}<small>days waiting</small></div>
      <div class="grow"><div><b>${esc(top.number)} — ${esc(top.title)}</b> ${badge(top.status)}${top.priority === 'urgent' || top.priority === 'high' ? ` <span class="badge rejected">${esc(top.priority === 'urgent' ? 'Urgent' : 'High')}</span>` : ''}</div>
      <div class="small muted">${esc(top.customer_name || '')}${top.object_city ? ' · ' + esc(top.object_city) : ''} · <span>created</span> ${fmt.date(top.created_at.slice(0, 10))}</div>
      <div class="small">${top.next_visit ? `<span>Next visit:</span> <b>${fmt.dt(top.next_visit.replace('T', ' '))}</b>` : '<b style="color:var(--bad)">Not planned yet</b>'}${top.mechanics ? ` · ${esc(top.mechanics)}` : ''}</div></div></div>
    ${rest.length ? `<table class="list" style="margin-top:8px"><tbody>${rest.map(row).join('')}</tbody></table>` : ''}</div>`;
}
function dashLowStock(list) {
  if (!list || !list.length) return '';
  return `<div class="panel lowstock-panel"><div class="panel-head"><h2>📦 <span>Low stock (${list.length})</span></h2><div class="actions"><a class="btn sm" href="#/inventory">Inventory</a></div></div>
    <div class="flex wrap">${list.slice(0, 8).map((i) => `<a class="stock-chip" href="#/inventory?item=${i.id}"><b>${esc(i.name)}</b> <span class="${i.stock <= 0 ? 'out' : ''}">${fmt.num(i.stock)} ${esc(i.unit || '')}</span> <span class="small muted">/ min ${fmt.num(i.min_stock)}</span></a>`).join('')}${list.length > 8 ? `<a class="stock-chip" href="#/inventory">+${list.length - 8}</a>` : ''}</div></div>`;
}

// ---------- customers ----------
const CUSTOMER_FIELDS = [
  { name: 'name', label: 'Name *', required: true }, { name: 'number', label: 'Customer number', placeholder: 'automatic' }, { name: 'contact', label: 'Contact person' },
  { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'address', label: 'Address' },
  { name: 'zip', label: 'Postal code' }, { name: 'city', label: 'City' }, { name: 'country', label: 'Country' },
  { name: 'vat_number', label: 'VAT number' }, { name: 'coc_number', label: 'CoC number' }, { name: 'payment_days', label: 'Payment term (days)', type: 'number' },
  { name: 'iban', label: 'IBAN' }, { name: 'bic', label: 'BIC' }, { name: 'mandate_id', label: 'SEPA mandate ID (direct debit)' }, { name: 'mandate_date', label: 'Mandate signed on', type: 'date' },
  { name: 'notes', label: 'Notes', type: 'textarea', wide: true }];

route(/^#\/customers$/, async () => {
  const el = page('Customers', '<a class="btn" data-perm="import" href="#/import?entity=customers">📥 Import customers</a><button class="btn primary" id="newC" data-perm="customers.edit">+ New customer</button>');
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="Search…" style="max-width:320px"></div><div class="panel flush"><table class="list"><thead><tr><th>No.</th><th>Name</th><th>Contact</th><th>City</th><th>Phone</th><th>Email</th><th class="r">Objects</th><th>Last change</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const load = async () => {
    const rows = await api.get('/api/customers?q=' + encodeURIComponent($('#q').value));
    $('#tb').innerHTML = rows.map((c) => `<tr class="click" onclick="go('#/customers/${c.id}')"><td>${esc(c.number)}</td><td><b>${esc(c.name)}</b>${c.on_hold ? ' <span class="badge hold">⛔ on hold</span>' : ''}</td><td>${esc(c.contact)}</td><td>${esc(c.city)}</td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td class="r">${c.object_count}</td>${lastCell(c)}</tr>`).join('') || '<tr><td colspan="8" class="empty">No customers</td></tr>';
  };
  $('#q').oninput = debounce(load); $('#newC').onclick = () => editCustomer(); load();
});
function editCustomer(c = {}, opts = {}) {
  modal({ title: c.id ? 'Edit customer' : 'New customer', wide: true, body: `<form>${formHtml(CUSTOMER_FIELDS, c)}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, m) => {
      const d = readForm($('form', m));
      if (c.id) await api.put('/api/customers/' + c.id, d); else { const r = await api.post('/api/customers', d); c.id = r.id; }
      invalidate('customers'); close(); toast('Saved', 'ok');
      if (opts.onSaved) return opts.onSaved(c.id, d);
      location.hash === '#/customers/' + c.id ? router() : go('#/customers/' + c.id);
    } }] });
}
// Standalone "new customer" page — used when the form is opened in its own pop-out window from a work order or
// quotation ("the customer is not in the list"). On save it reports the new customer back and the window closes.
route(/^#\/customers\/new(?:\?(.*))?$/, async () => {
  if (!can('customers.edit')) return go('#/customers');
  const el = page('New customer', '', IS_RETURN_POPOUT ? '' : '<a href="#/customers">Customers</a> / new');
  el.innerHTML = `<form class="panel" id="cf">${formHtml(CUSTOMER_FIELDS, {})}
    <div class="flex" style="margin-top:14px"><button class="btn primary">Save customer</button><button type="button" class="btn" id="cCancel">Cancel</button></div></form>`;
  $('#cCancel').onclick = () => { if (IS_RETURN_POPOUT) { try { window.close(); } catch {} } else go('#/customers'); };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = readForm($('#cf'));
      const r = await api.post('/api/customers', d);
      invalidate('customers'); toast('Customer created', 'ok');
      if (IS_RETURN_POPOUT) postCreated({ entity: 'customer', id: r.id, name: d.name });
      else go('#/customers/' + r.id);
    } catch (er) { fail(er); }
  };
});
route(/^#\/customers\/(\d+)$/, async (id) => {
  const c = await api.get('/api/customers/' + id);
  const el = page(esc(c.name), `<button class="btn" id="edit" data-perm="customers.edit">Edit</button><button class="btn" id="newObj" data-perm="objects.edit">+ Object</button><a class="btn" data-perm="workorders.edit" href="#/workorders/new?customer=${c.id}">+ Work order</a><a class="btn" data-perm="quotes.edit" href="#/quotes/new?customer=${c.id}">+ Quotation</a>${can('delete') && can('customers.edit') ? '<button class="btn danger" id="del">Delete</button>' : ''}`, `<a href="#/customers">Customers</a> / ${esc(c.number)}`);
  el.innerHTML = `${holdBanner(c, c.name)}<div class="tabs" id="t"></div><div id="tc"></div>`;
  $('.page-head .actions').insertAdjacentHTML('afterbegin', can('customers.hold') ? `<button class="btn ${c.on_hold ? 'ok' : 'danger'}" id="holdBtn">${c.on_hold ? '✓ Release hold' : '⛔ Payment hold'}</button>` : '');
  if ($('#holdBtn')) $('#holdBtn').onclick = () => holdDialog(c, router);
  const show = (k) => {
    const tc = $('#tc');
    if (k === 'info') tc.innerHTML = `<div class="grid2"><div class="panel"><div class="kv">${CUSTOMER_FIELDS.filter((f) => c[f.name]).map((f) => `<div>${esc(f.label.replace(' *', ''))}</div><div>${nl2br(c[f.name])}</div>`).join('')}</div></div>
      <div class="panel"><h2>Locations / objects</h2>${c.objects.length ? `<table class="list"><tbody>${c.objects.map((o) => `<tr class="click" onclick="go('#/objects/${o.id}')"><td>${esc(o.code)}</td><td><b>${esc(o.name)}</b><div class="small muted">${esc(o.address)}, ${esc(o.city)}</div></td><td>${esc(o.object_type)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No objects</div>'}</div></div>`;
    if (k === 'docs') tc.innerHTML = `<div class="grid3">
      <div class="panel"><h2>Work orders</h2>${c.workorders.map((w) => `<div><a href="#/workorders/${w.id}">${esc(w.number)}</a> ${esc(w.title)} ${badge(w.status)}</div>`).join('') || '<div class="muted">None</div>'}</div>
      <div class="panel"><h2>Quotations</h2>${c.quotes.map((q) => `<div><a href="#/quotes/${q.id}">${esc(q.number)}</a> ${esc(q.subject)} ${badge(q.status)}</div>`).join('') || '<div class="muted">None</div>'}</div>
      <div class="panel"><h2>Invoices</h2>${c.invoices.map((q) => `<div><a href="#/invoices/${q.id}">${esc(q.number)}</a> ${esc(q.subject)} ${badge(q.status)}</div>`).join('') || '<div class="muted">None</div>'}</div></div>`;
    if (k === 'att') { tc.innerHTML = '<div class="panel" id="ap"></div>'; attachmentsPanel($('#ap'), 'customer', c.id); }
  };
  tabs($('#t'), [['info', 'General'], ['docs', 'Documents', c.workorders.length + c.quotes.length + c.invoices.length], ['att', 'Attachments']], 'info', show);
  show('info');
  $('#edit').onclick = () => editCustomer(c);
  $('#newObj').onclick = () => editObject({ customer_id: c.id, address: c.address, zip: c.zip, city: c.city, contact_name: c.contact, contact_phone: c.phone });
  if ($('#del')) $('#del').onclick = async () => { if (await confirmBox('Delete this customer?', 'Delete', 'danger')) { await api.del('/api/customers/' + c.id); go('#/customers'); } };
});

// ---------- objects (locations) ----------
async function objectFields(o) {
  const customers = await cached('customers', '/api/customers');
  const custom = parseJson(o.custom_json);
  return [
    { name: 'name', label: 'Object name *', required: true }, { name: 'code', label: 'Object code', placeholder: 'automatic' },
    { name: 'customer_id', label: 'Customer', type: 'select', options: customers.map((c) => [c.id, c.name]) },
    { name: 'object_type', label: 'Type', type: 'select', options: list(SETTINGS.object_types) },
    { name: 'building_class', label: 'Building classification', type: 'select', value: o.building_class, options: [['', '—'], ['office', 'Office building'], ['housing', 'Housing building (apartments)'], ['care', 'Care home'], ['school', 'School']] },
    '<div class="wide"><h3 style="margin-top:6px">Location</h3></div>',
    { name: 'address', label: 'Address' }, { name: 'zip', label: 'Postal code' }, { name: 'city', label: 'City' },
    { name: 'contact_name', label: 'On-site contact' }, { name: 'contact_phone', label: 'Contact phone', type: 'tel' }, { name: 'contact_email', label: 'Contact email', type: 'email' },
    { name: 'access_info', label: 'Access information (keys, codes, parking…)', type: 'textarea', wide: true },
    '<div class="wide"><h3 style="margin-top:6px">Installation</h3></div>',
    { name: 'brand', label: 'Brand' }, { name: 'model', label: 'Model' }, { name: 'serial_number', label: 'Serial number' },
    { name: 'install_date', label: 'Installation date', type: 'date' }, { name: 'warranty_until', label: 'Warranty until', type: 'date' },
    { name: 'maintenance_interval', label: 'Maintenance interval' }, { name: 'next_maintenance', label: 'Next maintenance', type: 'date' },
    ...(list(SETTINGS.object_custom_fields).length ? ['<div class="wide"><h3 style="margin-top:6px">Extra fields</h3></div>'] : []),
    ...list(SETTINGS.object_custom_fields).map((f) => ({ name: 'custom:' + f, label: f, value: custom[f] ?? '' })),
    ...Object.keys(custom).filter((k) => !list(SETTINGS.object_custom_fields).includes(k)).map((f) => ({ name: 'custom:' + f, label: f, value: custom[f] })),
    { name: 'notes', label: 'Notes', type: 'textarea', wide: true }];
}
async function editObject(o = {}, opts = {}) {
  modal({ title: o.id ? 'Edit object' : 'New object / location', wide: true, body: `<form>${formHtml(await objectFields(o), o)}</form><button class="btn sm" id="addCf">+ Extra field for this object</button>`,
    onOpen: (m) => { $('#addCf', m).onclick = () => { const n = prompt('Field name'); if (n) $('.form-grid', m).insertAdjacentHTML('beforeend', field({ name: 'custom:' + n, label: n })); }; },
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, m) => {
      const d = readForm($('form', m)); d.customer_id = d.customer_id || null;
      if (o.id) await api.put('/api/objects/' + o.id, d); else o.id = (await api.post('/api/objects', d)).id;
      invalidate('objects'); close(); toast('Saved', 'ok');
      if (opts.onSaved) return opts.onSaved(o.id, d);
      location.hash === '#/objects/' + o.id ? router() : go('#/objects/' + o.id);
    } }] });
}
// Standalone "new location/object" page — used when opened in its own pop-out window from a work order or
// quotation ("the location is not in the list"). ?customer=<id> pre-links it; on save it reports back and closes.
route(/^#\/objects\/new(?:\?(.*))?$/, async (query) => {
  if (!can('objects.edit')) return go('#/objects');
  const o = { customer_id: qs(query).customer || '' };
  const el = page('New location', '', IS_RETURN_POPOUT ? '' : '<a href="#/objects">Objects / locations</a> / new');
  el.innerHTML = `<form class="panel" id="of">${formHtml(await objectFields(o), o)}<button type="button" class="btn sm" id="oAddCf">+ Extra field for this location</button>
    <div class="flex" style="margin-top:14px"><button class="btn primary">Save location</button><button type="button" class="btn" id="oCancel">Cancel</button></div></form>`;
  $('#oAddCf').onclick = () => { const n = prompt('Field name'); if (n) $('.form-grid', el).insertAdjacentHTML('beforeend', field({ name: 'custom:' + n, label: n })); };
  $('#oCancel').onclick = () => { if (IS_RETURN_POPOUT) { try { window.close(); } catch {} } else go('#/objects'); };
  $('#of').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = readForm($('#of')); d.customer_id = d.customer_id || null;
      const r = await api.post('/api/objects', d);
      invalidate('objects'); toast('Location created', 'ok');
      if (IS_RETURN_POPOUT) postCreated({ entity: 'object', id: r.id, name: d.name, customer_id: d.customer_id });
      else go('#/objects/' + r.id);
    } catch (er) { fail(er); }
  };
});
route(/^#\/objects$/, async () => {
  const el = page('Objects / locations', '<a class="btn" data-perm="import" href="#/import?entity=objects">📥 Import objects</a><button class="btn primary" id="newO" data-perm="objects.edit">+ New object</button>');
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="Search name, address, serial number, customer…" style="max-width:360px"></div><div class="panel flush"><table class="list"><thead><tr><th>Code</th><th>Object</th><th>Type</th><th>Address</th><th>Customer</th><th>Brand / model</th><th>Next maintenance</th><th class="r">Work orders</th><th>Last change</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const load = async () => {
    const rows = await api.get('/api/objects?q=' + encodeURIComponent($('#q').value));
    $('#tb').innerHTML = rows.map((o) => `<tr class="click" onclick="go('#/objects/${o.id}')"><td>${esc(o.code)}</td><td><b>${esc(o.name)}</b></td><td>${esc(o.object_type)}</td><td>${esc(o.address)}<div class="small muted">${esc(o.zip)} ${esc(o.city)}</div></td><td>${esc(o.customer_name)}</td><td>${esc(o.brand)} ${esc(o.model)}</td><td>${fmt.date(o.next_maintenance)}</td><td class="r">${o.wo_count}</td>${lastCell(o)}</tr>`).join('') || '<tr><td colspan="9" class="empty">No objects</td></tr>';
  };
  $('#q').oninput = debounce(load); $('#newO').onclick = () => editObject(); load();
});
function historyHtml(hist, { office = true } = {}) {
  if (!hist.length) return '<div class="empty">No history for this location yet</div>';
  return hist.map((w) => `<div class="hist-item"><div class="flex wrap"><b>${office ? `<a href="#/workorders/${w.id}">${esc(w.number)}</a>` : esc(w.number)}</b> ${esc(w.title)} ${badge(w.status)} <span class="muted small">${esc(w.order_type)} · ${fmt.date(w.completed_at || w.created_at)}</span></div>
    ${w.description ? `<div class="muted small" style="margin:3px 0">${nl2br(w.description)}</div>` : ''}
    ${w.entries.map((e) => `<div class="entry" style="border:1px solid var(--line);border-radius:6px;margin:6px 0"><div class="eh"><b>${esc(e.user_name)}</b> · ${fmt.date(e.work_date)} · ${fmt.num(e.hours)} h</div><div class="txt">${nl2br(e.admin_text || e.work_text)}</div>${e.internal_text ? `<div class="internal"><span class="lbl">🔒 Internal note</span>${nl2br(e.internal_text)}</div>` : ''}</div>`).join('')}
    ${w.materials.length ? `<div class="small"><b>Materials:</b> ${w.materials.map((m) => `${fmt.num(m.qty)} ${esc(m.unit || '')} ${esc(m.description)}`).join(', ')}</div>` : ''}
    ${w.photos.length ? `<div class="photo-grid" style="margin-top:6px">${w.photos.map((p) => `<div class="ph" style="background-image:url('/files/${p.id}')" onclick="viewFile({id:${p.id},mime:'image/jpeg'})"></div>`).join('')}</div>` : ''}
    ${w.signed_name ? `<div class="small muted">✍ Signed by ${esc(w.signed_name)} on ${fmt.dt(w.signed_at)}</div>` : ''}</div>`).join('');
}
route(/^#\/objects\/(\d+)$/, async (id) => {
  const o = await api.get('/api/objects/' + id);
  const el = page(`📍 ${esc(o.name)}`, `<button class="btn" id="edit" data-perm="objects.edit">Edit</button><a class="btn primary" data-perm="workorders.edit" href="#/workorders/new?object=${o.id}">+ Work order</a><a class="btn" data-perm="quotes.edit" href="#/quotes/new?object=${o.id}">+ Quotation</a>${can('delete') && can('objects.edit') ? '<button class="btn danger" id="del">Delete</button>' : ''}`, `<a href="#/objects">Objects</a> / ${esc(o.code)}`);
  el.innerHTML = `<div class="tabs" id="t"></div><div id="tc"></div>`;
  const custom = parseJson(o.custom_json);
  const show = async (k) => {
    const tc = $('#tc');
    if (k === 'info') {
      const kv = (pairs) => pairs.filter(([, v]) => v).map(([l, v]) => `<div>${esc(l)}</div><div>${nl2br(v)}</div>`).join('');
      tc.innerHTML = `<div class="grid2"><div><div class="panel"><h2>Location</h2><div class="kv">${kv([['Customer', o.customer_name], ['Type', o.object_type], ['Building type', buildingClassLabel(o.building_class)], ['Address', `${o.address || ''}\n${o.zip || ''} ${o.city || ''}`], ['Contact', o.contact_name], ['Phone', o.contact_phone], ['Email', o.contact_email]])}</div>
        ${o.address ? `<p><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address} ${o.zip} ${o.city}`)}">Open in maps ↗</a></p>` : ''}</div>
        ${o.access_info ? `<div class="panel"><h2>Access information</h2>${nl2br(o.access_info)}</div>` : ''}</div>
        <div><div class="panel"><h2>Installation</h2><div class="kv">${kv([['Brand', o.brand], ['Model', o.model], ['Serial number', o.serial_number], ['Installed', fmt.date(o.install_date)], ['Warranty until', fmt.date(o.warranty_until)], ['Maintenance', o.maintenance_interval], ['Next maintenance', fmt.date(o.next_maintenance)], ...Object.entries(custom)])}</div></div>
        ${o.notes ? `<div class="panel"><h2>Notes</h2>${nl2br(o.notes)}</div>` : ''}</div></div>`;
    }
    if (k === 'hist') { tc.innerHTML = '<div class="panel" id="hp">Loading…</div>'; $('#hp').innerHTML = historyHtml(await api.get(`/api/objects/${o.id}/history`)); }
    if (k === 'att') {
      tc.innerHTML = `${can('objects.edit') || can('measurements.edit') ? '<div style="margin-bottom:10px"><button class="btn primary" id="olBtn">🏢 Building outline from a screenshot</button></div>' : ''}<div class="panel" id="ap"></div>`;
      attachmentsPanel($('#ap'), 'object', o.id);
      if ($('#olBtn')) $('#olBtn').onclick = () => buildingOutlineTool({ title: `Building outline — ${o.name}`, onSave: async (blob) => {
        const file = new File([blob], `building-outline-${Date.now()}.png`, { type: 'image/png' });
        await uploadFiles('object', o.id, [file], 'photo'); toast('Saved to this location', 'ok'); show('att');
      } });
    }
    if (k === 'vault') {
      const load = async () => {
        const list = await api.get('/api/vault?object_id=' + o.id);
        tc.innerHTML = `${can('vault.edit') ? '<button class="btn primary" id="vadd" style="margin-bottom:10px">+ Password / code for this location</button>' : ''}<div class="vault-grid" id="vl">${list.map(vaultCard).join('') || '<div class="empty">No codes or passwords stored for this location</div>'}</div>`;
        bindVaultCards($('#vl'), list, { onEdit: (e) => vaultEditor(e, load), onLog: vaultLog });
        if ($('#vadd')) $('#vadd').onclick = () => vaultEditor({ object_id: o.id, customer_id: o.customer_id, visibility: 'mechanics' }, load);
      };
      load();
    }
    if (k === 'meas') {
      tc.innerHTML = '<div id="mp"></div>';
      const reload = async () => measurementsPanel($('#mp'), { list: await api.get(`/api/objects/${o.id}/measurements`), objectId: o.id, canAdd: can('measurements.edit'), canEditFn: () => can('measurements.edit'), reload });
      reload();
    }
    if (k === 'occupants') { tc.innerHTML = '<div id="ocp"></div>'; objectContactsPanel($('#ocp'), o.id); }
  };
  const housing = o.building_class === 'housing';
  tabs($('#t'), [['info', 'General'], ...(housing ? [['occupants', 'Occupants / units']] : []), ['meas', 'Data sheets & measurements'], ...(can('vault.view') ? [['vault', 'Codes & passwords']] : []), ['hist', 'History'], ['att', 'Attachments & drawings']], 'info', show);
  show('info');
  $('#edit').onclick = () => editObject(o);
  if ($('#del')) $('#del').onclick = async () => { if (await confirmBox('Delete this object?', 'Delete', 'danger')) { await api.del('/api/objects/' + o.id); go('#/objects'); } };
});

// ---------- item database ----------
route(/^#\/items$/, async () => {
  const el = page('Item database', `<button class="btn" id="reprice" data-perm="items.edit">% Update supplier prices</button><button class="btn" id="impTxt" data-perm="items.edit">Import list (.txt)</button><button class="btn" id="imp" data-perm="items.edit">Import CSV</button><button class="btn" id="exp">Export CSV</button><button class="btn primary" id="newI" data-perm="items.edit">+ New item</button>`);
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="Search code, name, EAN…" style="max-width:300px"><select id="cat" style="max-width:200px"><option value="">All categories</option>${list(SETTINGS.item_categories).map((c) => `<option>${esc(c)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="inact"> show inactive</label><span class="muted small grow r">Categories and extra fields can be customized under Settings.</span></div>
    <div class="panel flush"><table class="list"><thead><tr><th>★</th><th>Code</th><th>Name</th><th>Category</th><th>Unit</th><th class="r">Cost</th><th class="r">Sales price</th><th class="r">VAT</th><th class="r">Stock</th><th>Supplier</th><th>Last change</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  let rows = [];
  const draw = () => {
    const cat = $('#cat').value;
    $('#tb').innerHTML = rows.filter((i) => !cat || i.category === cat).map((i) => `<tr class="click" data-id="${i.id}" style="${i.active ? '' : 'opacity:.5'}"><td>${i.favorite ? '★' : ''}</td><td>${esc(i.code)}</td><td><b>${esc(i.name)}</b>${i.is_labour ? ' <span class="badge">labour</span>' : ''}</td><td>${esc(i.category)}</td><td>${esc(i.unit)}</td><td class="r">${i.cost !== undefined ? fmt.money(i.cost) : '—'}</td><td class="r">${i.price !== undefined ? fmt.money(i.price) : '—'}</td><td class="r">${fmt.num(i.vat_rate)}%</td><td class="r">${i.stock ?? ''}</td><td>${esc(i.supplier)}</td>${lastCell(i)}</tr>`).join('') || '<tr><td colspan="11" class="empty">No items</td></tr>';
    if (can('items.edit')) $$('#tb tr[data-id]').forEach((tr) => (tr.onclick = () => editItem(rows.find((i) => i.id == tr.dataset.id), load)));
  };
  const load = async () => { rows = await api.get(`/api/items?all=${$('#inact').checked ? 1 : 0}&q=` + encodeURIComponent($('#q').value)); draw(); };
  $('#q').oninput = debounce(load); $('#cat').onchange = draw; $('#inact').onchange = load;
  $('#newI').onclick = () => editItem({ vat_rate: Number(SETTINGS.default_vat), unit: 'pcs', active: 1 }, load);
  if ($('#reprice')) $('#reprice').onclick = () => supplierRepriceDialog(load);
  $('#impTxt').onclick = () => textImportDialog({ stock: false, reload: load });
  $('#imp').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,text/csv';
    inp.onchange = async () => {
      const text = await inp.files[0].text();
      const res = await fetch('/api/items/import', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text });
      const j = await res.json(); res.ok ? toast(`${j.imported} items imported/updated`, 'ok') : fail(new Error(j.error)); load();
    };
    modal({ title: 'Import items from CSV', body: `<p>Upload a CSV file (separator ; or ,) with a header row. Recognised columns:</p><p class="code">code;name;description;category;unit;price;cost;vat_rate;stock;supplier;ean</p><p class="muted">Existing items with the same code are updated.</p>`, buttons: [{ label: 'Cancel' }, { label: 'Choose file…', cls: 'primary', onClick: (c) => { c(); inp.click(); } }] });
  };
  $('#exp').onclick = () => {
    const cols = ['code', 'name', 'description', 'category', 'unit', 'price', 'cost', 'vat_rate', 'stock', 'supplier', 'ean'];
    const csv = [cols.join(';'), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(';'))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'items.csv'; a.click();
  };
  load();
});
function editItem(it, reload) {
  const custom = parseJson(it.custom_json);
  const defs = [{ name: 'name', label: 'Name *', required: true }, { name: 'code', label: 'Code' }, { name: 'category', label: 'Category', type: 'select', options: list(SETTINGS.item_categories) },
    { name: 'unit', label: 'Unit', type: 'select', empty: false, options: ['pcs', 'hour', 'm', 'm²', 'kg', 'l', 'set', 'box', 'roll', 'day'] },
    { name: 'cost', label: 'Cost price', type: 'number' }, { name: 'price', label: 'Sales price excl. VAT', type: 'number' }, { name: 'vat_rate', label: 'VAT %', type: 'select', empty: false, options: [['21', '21%'], ['9', '9%'], ['0', '0%']] },
    { name: 'stock', label: 'Stock', type: 'number' }, { name: 'supplier', label: 'Supplier' }, { name: 'ean', label: 'EAN / barcode' },
    ...list(SETTINGS.item_custom_fields).map((f) => ({ name: 'custom:' + f, label: f, value: custom[f] ?? '' })),
    { name: 'description', label: 'Description (shown on quotations)', type: 'textarea', wide: true },
    { name: 'favorite', label: 'Favourite (shown first to mechanics)', type: 'checkbox' }, { name: 'is_labour', label: 'Labour / hourly item', type: 'checkbox' }, { name: 'active', label: 'Active', type: 'checkbox' }];
  modal({ title: it.id ? 'Edit item' : 'New item', wide: true, body: `<form>${formHtml(defs, it)}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, m) => {
      const d = readForm($('form', m)); d.vat_rate = Number(d.vat_rate);
      if (it.id) await api.put('/api/items/' + it.id, d); else await api.post('/api/items', d);
      close(); toast('Saved', 'ok'); reload();
    } }] });
}

// ---------- users & permissions (system administrator only) ----------
const ROLE_LABEL = { admin: 'System administrator', office: 'Allround office worker', planner: 'Planner', administration: 'Administration / finance', calculator: 'Calculator', viewer: 'Viewer (read-only)', mechanic: 'Mechanic' };
route(/^#\/users$/, async () => {
  if (ME.role !== 'admin') throw new Error('Only the system administrator can manage profiles');
  const el = page('Users & permissions', '<label class="small flex" style="gap:5px"><input type="checkbox" id="showFormer"> Show former employees</label> <button class="btn primary" id="newU">+ New profile</button>');
  const catalog = await api.get('/api/permissions');
  const load = async () => {
    const former = $('#showFormer')?.checked;
    const users = await api.get('/api/users' + (former ? '?former=1' : ''));
    el.innerHTML = `<div class="panel flush"><table class="list"><thead><tr><th></th><th>Name</th><th>Username</th><th>Role</th><th>Access</th><th>Sign-in valid for</th><th>Signed in</th><th>Status</th></tr></thead><tbody>
      ${users.map((u) => {
        const ov = parseJson(u.permissions); const n = Object.keys(ov).length;
        const days = u.session_days || (u.role === 'mechanic' ? SETTINGS.session_days_mechanic : SETTINGS.session_days_office);
        return `<tr class="click ${u.hidden ? 'muted' : ''}" data-id="${u.id}"><td>${avatar(u.name, u.color)}</td><td><b>${esc(u.name)}</b>${u.hidden ? ' <span class="badge">former</span>' : ''}${!u.active && u.inactive_since ? `<div class="small muted">inactive since ${fmt.date(u.inactive_since)}</div>` : ''}</td><td>${esc(u.username)}</td><td>${esc(ROLE_LABEL[u.role])}</td>
        <td>${u.role === 'admin' ? '<span class="badge accepted">full</span>' : n ? `<span class="badge in_progress">custom (${n} change${n > 1 ? 's' : ''})</span>` : '<span class="badge">role default</span>'}</td>
        <td>${fmt.num(days)} day${Number(days) === 1 ? '' : 's'}${u.session_days ? ' <span class="muted small">(own)</span>' : ''}</td>
        <td>${u.active_sessions ? `${u.active_sessions} device${u.active_sessions > 1 ? 's' : ''} <span class="muted small">until ${fmt.dt(u.session_until)}</span>` : '<span class="muted">—</span>'}</td>
        <td class="nowrap" data-nosel><label class="switch" title="${u.id === ME.id ? 'You cannot deactivate your own account' : u.active ? 'Active — click to deactivate' : 'Deactivated — click to activate'}"><input type="checkbox" data-active="${u.id}" ${u.active ? 'checked' : ''} ${u.id === ME.id ? 'disabled' : ''}><span class="slider"></span></label> <span class="small ${u.active ? '' : 'muted'}">${u.active ? 'Active' : 'Deactivated'}</span></td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="muted small">Only the system administrator can create profiles and decide what each profile can see. Every role starts from sensible defaults; open a profile to switch individual permissions on or off.
      How long a sign-in stays valid is set per role under <a href="#/settings">Settings</a> (mechanics: ${esc(SETTINGS.session_days_mechanic)} days) and can be overridden per profile.</p>`;
    $$('tr[data-id]', el).forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-nosel]')) return; editUser(users.find((u) => u.id == tr.dataset.id), catalog, load); }));
    // status switch: deactivate without opening the profile (with a yes/no question)
    $$('[data-active]', el).forEach((cb) => (cb.onchange = async () => {
      const u = users.find((x) => x.id == cb.dataset.active);
      if (!cb.checked) {
        const yes = await yesNo('Are you sure you want to deactivate this user?', `${u.name} (${u.username}): can no longer sign in and is signed out on all devices. You can activate the account again at any time.`);
        if (!yes) { cb.checked = true; return; }
      }
      try { await api.put('/api/users/' + u.id, { active: cb.checked ? 1 : 0 }); toast(cb.checked ? `${u.name} is active again` : `${u.name} is deactivated`, 'ok'); } catch (e) { cb.checked = !cb.checked; fail(e); }
      load();
    }));
  };
  $('#newU').onclick = () => editUser({ role: 'mechanic', active: 1, color: '#2f6fb3', hourly_rate: Number(SETTINGS.default_hourly_rate), permissions: '{}' }, catalog, load);
  if ($('#showFormer')) $('#showFormer').onchange = load;
  load();
});

function editUser(u, catalog, reload) {
  const overrides = parseJson(u.permissions);
  const access = { all: !!u.all_companies, ids: new Set((u.company_ids || []).map(Number)) };
  const defs = [{ name: 'name', label: 'Full name *' }, { name: 'username', label: 'Username *' }, { name: 'role', label: 'Role', type: 'select', empty: false, options: Object.entries(ROLE_LABEL) },
    { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' }, { name: 'color', label: 'Agenda colour', type: 'color' },
    { name: 'hourly_rate', label: 'Hourly rate (invoicing)', type: 'number' },
    { name: 'session_days', label: 'Stay signed in for (days, empty = role default)', type: 'number', placeholder: 'role default' },
    { name: 'password', label: u.id ? 'New password (empty = keep)' : 'Password * (min. 6)', type: 'password', value: '' },
    { name: 'active', label: 'Active (can sign in)', type: 'checkbox' },
    ...(u.id ? [{ name: 'hidden', label: 'Hide as former employee (only the administrator still sees them)', type: 'checkbox', value: u.hidden, wide: true }] : [])];
  const groups = [...new Set(catalog.permissions.map((p) => p.group))];
  const permHtml = () => {
    const role = $('[name=role]', m.el)?.value || u.role;
    const def = new Set(catalog.defaults[role] || []);
    if (role === 'admin') return '<div class="internal">The system administrator always has full access. Permissions cannot be limited for this role.</div>';
    return `<div class="grid2">${groups.map((g) => `<div><h3>${esc(g)}</h3>${catalog.permissions.filter((p) => p.group === g).map((p) => {
      const on = p.key in overrides ? !!overrides[p.key] : def.has(p.key);
      const changed = p.key in overrides && !!overrides[p.key] !== def.has(p.key);
      return `<label class="check" style="display:flex;margin:5px 0"><input type="checkbox" data-pk="${p.key}" ${on ? 'checked' : ''}> ${esc(p.label)} ${changed ? '<span class="badge in_progress">changed</span>' : ''}</label>`;
    }).join('')}</div>`).join('')}</div>`;
  };
  const m = modal({ title: u.id ? `Profile: ${u.name}` : 'New profile', wide: true,
    body: `<form id="uf">${formHtml(defs, u)}</form>
      <div class="panel-head" style="margin-top:8px"><h2>What can this profile see and do?</h2><div class="actions"><button class="btn sm" id="permReset">Reset to role defaults</button></div></div>
      <div id="perms"></div>
      ${u.id ? `<div class="panel-head" style="margin-top:16px"><h2>Password</h2></div><p class="small">Forgotten password? Reset it: you get a temporary password to pass on, and ${esc(u.name)} must choose a new one at the next sign-in.
        <button class="btn sm" id="resetPw">🔑 Reset password</button></p>` : ''}
      <div id="coAccessWrap"></div>
      ${u.id ? `<div class="panel-head" style="margin-top:16px"><h2>Sign-in</h2></div><p class="small">${u.active_sessions ? `Signed in on ${u.active_sessions} device(s), valid until ${fmt.dt(u.session_until)}.` : 'Not signed in at the moment.'}
        <button class="btn sm danger" id="kick" ${u.active_sessions ? '' : 'disabled'}>Sign out on all devices</button></p>` : ''}`,
    onOpen: (el) => {
      const draw = () => {
        $('#perms', el).innerHTML = permHtml();
        $$('[data-pk]', el).forEach((cb) => (cb.onchange = () => {
          const def = new Set(catalog.defaults[$('[name=role]', el).value] || []);
          if (cb.checked === def.has(cb.dataset.pk)) delete overrides[cb.dataset.pk]; else overrides[cb.dataset.pk] = cb.checked;
          draw();
        }));
      };
      setTimeout(draw, 0);
      $('[name=role]', el).addEventListener('change', draw);
      $('#permReset', el).onclick = (e) => { e.preventDefault(); for (const k of Object.keys(overrides)) delete overrides[k]; draw(); };
      if ($('#resetPw', el)) $('#resetPw', el).onclick = async () => {
        if (!(await confirmBox(`Reset the password of ${u.name}? They are signed out on all devices.`, 'Reset password', 'danger'))) return;
        const r = await api.post(`/api/users/${u.id}/reset-password`, {});
        modal({ title: 'Temporary password', body: `<p>Give this temporary password to <b>${esc(u.name)}</b> (username <b>${esc(u.username)}</b>):</p><p style="font-size:26px;font-family:monospace;letter-spacing:2px;background:var(--panel-2);padding:10px;text-align:center;border-radius:6px">${esc(r.password)}</p><p class="small muted">At the next sign-in they must choose their own new password. This password is shown only once.</p>`, buttons: [{ label: 'Done', cls: 'primary' }] });
      };
      if ($('#kick', el)) $('#kick', el).onclick = async () => { await api.post(`/api/users/${u.id}/logout`); toast('Signed out on all devices', 'ok'); m.close(); reload(); };
      // Company access — only shown when more than one company exists
      (async () => {
        let st; try { st = await api.get('/api/companies'); } catch { st = null; }
        const wrap = $('#coAccessWrap', el); if (!wrap || !st || (st.companies || []).length < 2) return;
        const companies = st.companies;
        const drawAccess = () => {
          const isAdmin = ($('[name=role]', el)?.value || u.role) === 'admin';
          const allOn = isAdmin || access.all;
          wrap.innerHTML = `<div class="panel-head" style="margin-top:16px"><h2>${tr('Company access')}</h2></div>
            <p class="small muted">${tr('Choose which companies this profile may open. Data of other companies stays hidden.')}</p>
            ${isAdmin ? `<p class="small">${tr('Administrators always have access to every company.')}</p>` : `<label class="check" style="display:flex;margin:5px 0"><input type="checkbox" id="coAll" ${access.all ? 'checked' : ''}> <b>${tr('Access to all companies')}</b></label>`}
            <div class="grid2" id="coList" style="${allOn ? 'opacity:.5;pointer-events:none' : ''}">${companies.map((co) => `<label class="check" style="display:flex;margin:5px 0"><input type="checkbox" data-co="${co.id}" ${allOn || access.ids.has(co.id) ? 'checked' : ''} ${allOn ? 'disabled' : ''}> <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${esc(co.color || '#1f4e8c')};margin-right:6px"></span>${esc(co.name)}${co.is_main ? ' <span class="badge">' + tr('main') + '</span>' : ''}</label>`).join('')}</div>`;
          if ($('#coAll', el)) $('#coAll', el).onchange = (e) => { access.all = e.target.checked; drawAccess(); };
          $$('[data-co]', el).forEach((cb) => (cb.onchange = () => { const id = Number(cb.dataset.co); if (cb.checked) access.ids.add(id); else access.ids.delete(id); }));
        };
        drawAccess();
        $('[name=role]', el).addEventListener('change', drawAccess);
      })();
    },
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, el) => {
      const d = readForm($('#uf', el)); if (!d.password) delete d.password;
      d.session_days = d.session_days || null;
      d.permissions = JSON.stringify(d.role === 'admin' ? {} : overrides);
      // company access (sent only when the section was shown — i.e. more than one company exists)
      if ($('#coAccessWrap', el) && $('#coAccessWrap', el).innerHTML) { d.all_companies = (d.role === 'admin' || access.all) ? 1 : 0; d.company_ids = [...access.ids]; }
      if (u.id) await api.put('/api/users/' + u.id, d); else await api.post('/api/users', d);
      close(); toast('Profile saved', 'ok'); reload();
    } }] });
}

// ---------- settings ----------
const BACKUP_FREQ = [['15', 'Every 15 minutes (when something changed)'], ['60', 'Every hour'], ['240', 'Every 4 hours'], ['360', 'Every 6 hours'], ['720', 'Twice a day (every 12 hours)'], ['1440', 'Once every 24 hours (standard)'], ['10080', 'Once a week']];
const backupFreqLabel = (v) => (BACKUP_FREQ.find(([k]) => k === String(v || 1440)) || [0, `every ${v} minutes`])[1];
route(/^#\/settings$/, async () => {
  const s = await api.get('/api/settings');
  const el = page('Settings', '<button class="btn primary" id="save">Save settings</button>');
  const sec = (t, defs) => `<div class="panel"><h2>${t}</h2>${formHtml(defs, s)}</div>`;
  el.innerHTML = `<form id="sf">
    ${sec('Company details (used on quotations, invoices and work orders)', [['company_name', 'Company name'], ['company_address', 'Address'], ['company_zip', 'Postal code'], ['company_city', 'City'], ['company_phone', 'Phone'], ['company_email', 'Email'], ['company_website', 'Website'], ['company_vat', 'VAT number'], ['company_coc', 'CoC number'], ['company_rsin', 'RSIN (legal entity number)']].map(([n, l]) => ({ name: n, label: l })))}
    ${sec('Bank', [{ name: 'company_iban', label: 'IBAN' }, { name: 'company_bic', label: 'BIC' }, { name: 'sepa_creditor_id', label: 'SEPA creditor ID (direct debit)' }, { name: 'bank_match_tolerance', label: 'Payment match tolerance (€)', type: 'number' }])}
    ${sec('Tax filing (Belastingdienst)', [{ name: 'company_vpb_liable', label: 'This company pays corporation tax (vennootschapsbelasting) — e.g. a BV or NV', type: 'checkbox', value: SETTINGS.company_vpb_liable === '0' ? 0 : 1 }, { name: 'tax_digipoort_enabled', label: 'File returns electronically to the Tax Office (Digipoort/SBR)', type: 'checkbox', value: SETTINGS.tax_digipoort_enabled === '1' ? 1 : 0 }, { name: 'tax_digipoort_endpoint', label: 'Digipoort delivery endpoint (URL)', wide: true },
      '<div class="wide small muted">FieldPlan always computes your VAT return and ICP opgaaf exactly to the Dutch rubrieken, and can download them as XBRL, aangifte XML and an XAF 3.2 audit file to hand to your accountant or upload yourself via Mijn Belastingdienst Zakelijk. Direct electronic filing to the Belastingdienst over Digipoort/SBR additionally requires your own PKIoverheid services certificate (obtained from a government-approved certificate supplier) to be installed on the server by your administrator. Until that is in place, FieldPlan prepares the return file so you can file it — it never reports a return as filed unless it really was.</div>'])}
    ${sec('Numbering & terms', [{ name: 'workorder_prefix', label: 'Work order prefix' }, { name: 'quote_prefix', label: 'Quotation prefix' }, { name: 'invoice_prefix', label: 'Invoice prefix' }, { name: 'customer_prefix', label: 'Customer number prefix' }, { name: 'quote_valid_days', label: 'Quotation valid (days)', type: 'number' }, { name: 'payment_days', label: 'Default payment term (days)', type: 'number' }])}
    ${sec('Rates & planning', [{ name: 'default_hourly_rate', label: 'Default hourly rate', type: 'number' },
      { name: 'travel_mode', label: 'How is travel charged?', type: 'select', empty: false, value: SETTINGS.travel_mode || 'hours', options: [['hours', 'Per hour (travel time)'], ['item', 'As 1 flat charge per trip']] },
      { name: 'default_travel_rate', label: 'Travel time rate (per hour)', type: 'number' }, { name: 'default_travel_fee', label: 'Flat travel charge (per trip)', type: 'number' }, { name: 'default_parking_rate', label: 'Parking rate (per hour)', type: 'number' },
      { name: 'default_vat', label: 'Default VAT %', type: 'number' }, { name: 'workday_start', label: 'Planning board starts', type: 'time' }, { name: 'workday_end', label: 'Planning board ends', type: 'time' },
      '<div class="wide small muted">Technicians log travel as hours or as a flat charge per trip (your choice above), and can enter parking time in 15-minute steps. An hour or quarter-hour item named “Travel” / “Parking” in your item list sets the price; otherwise the rates above are used.</div>'])}
    ${sec('Quotations & invoices: names and numbering', [{ name: 'quote_title_default', label: 'Default title of quotations' }, { name: 'invoice_title_default', label: 'Default title of invoices' },
      { name: 'quote_number_format', label: 'Quotation number format' }, { name: 'invoice_number_format', label: 'Invoice number format' }, { name: 'workorder_number_format', label: 'Work order number format' },
      '<div class="wide small muted">Building blocks: <span class="code">{PREFIX}</span> prefix above, <span class="code">{YYYY}</span> year, <span class="code">{YY}</span> short year, <span class="code">{MM}</span> month, <span class="code">{SEQ4}</span> sequence with 4 digits (0001). Example <span class="code">INV-{YY}{MM}-{SEQ3}</span> → INV-2611-001. Each document can also get its own title and number when you edit it.</div>'])}
    ${sec('Payment hold', [{ name: 'auto_hold_days', label: 'Put customers on hold automatically after … days overdue (0 = off)', type: 'number' }, { name: 'auto_release_on_payment', label: 'Release automatic holds when paid', type: 'checkbox', value: SETTINGS.auto_release_on_payment === '1' ? 1 : 0 },
      { name: 'hold_blocks_planning', label: 'Block new work & planning for customers on hold', type: 'checkbox', value: SETTINGS.hold_blocks_planning === '1' ? 1 : 0 }, { name: 'hold_blocks_quotes', label: 'Block new quotations for customers on hold', type: 'checkbox', value: SETTINGS.hold_blocks_quotes === '1' ? 1 : 0 }])}
    ${sec('Backups', [{ name: 'backup_interval_minutes', label: 'How often is a backup made?', type: 'select', empty: false, options: BACKUP_FREQ, value: String(s.backup_interval_minutes || 1440) }, { name: 'backup_keep_days', label: 'Keep daily backups for … days', type: 'number' }, '<div class="wide small"><a href="#/backups">Backups, second location & restore →</a> · <a href="#/remote">Remote access for mechanics →</a> · <a href="#/measurement-forms">Measurement forms →</a> · <a href="#/addons">Add-ons →</a></div>'])}
    ${sec('Sign-in / session length', [{ name: 'session_days_mechanic', label: 'Mechanics stay signed in for (days)', type: 'number' }, { name: 'session_days_office', label: 'Office staff stay signed in for (days)', type: 'number' }, '<div class="wide small muted">A sign-in is valid for this period from the moment of signing in; after that the user has to sign in again. Changes apply to the next sign-in. You can override it per profile under Users & permissions.</div>'])}
    ${sec('Customizable lists (comma separated)', [{ name: 'order_types', label: 'Work order types', wide: true }, { name: 'object_types', label: 'Object types', wide: true }, { name: 'item_categories', label: 'Item categories', wide: true }, { name: 'object_custom_fields', label: 'Extra fields on objects', wide: true }, { name: 'item_custom_fields', label: 'Extra fields on items', wide: true }])}
  </form><div class="panel"><h2>My password</h2><button class="btn" id="pw">Change my password</button></div>`;
  $('#save').onclick = async () => { SETTINGS = await api.put('/api/settings', readForm($('#sf'))); toast('Settings saved', 'ok'); };
  $('#pw').onclick = changePassword;
});
function changePassword() {
  modal({ title: 'Change password', body: `<form>${formHtml([{ name: 'current', label: 'Current password', type: 'password' }, { name: 'password', label: 'New password', type: 'password' }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Change', cls: 'primary', onClick: async (close, m) => { await api.post('/api/me/password', readForm($('form', m))); close(); toast('Password changed', 'ok'); } }] });
}
