/* FieldPlan — office work order screens */
'use strict';
const WO_STATUSES = ['new', 'planned', 'in_progress', 'completed', 'invoiced', 'cancelled'];
const qs = (s) => Object.fromEntries(new URLSearchParams(s || ''));

route(/^#\/workorders(?:\?(.*))?$/, async (query) => {
  const p = qs(query);
  const el = page('Work orders', '<a class="btn primary" data-perm="workorders.edit" href="#/workorders/new">+ New work order</a>');
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="Search number, title, customer, address…" style="max-width:320px" value="${esc(p.q || '')}">
    <div class="flex wrap" id="st">${[['', 'All open'], ...WO_STATUSES.map((s) => [s, STATUS_LABEL[s]])].map(([v, l]) => `<button class="btn sm ${(p.status || '') === v ? 'primary' : ''}" data-s="${v}">${l}</button>`).join('')}</div></div>
    <div class="panel flush"><table class="list"><thead><tr><th>Number</th><th>Title</th><th>Customer / location</th><th>Type</th><th>Assigned</th><th>Next appointment</th><th class="r">Hours</th><th>Status</th><th>Last change</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  let status = p.status || '';
  const load = async () => {
    const st = status || 'new,planned,in_progress,completed';
    const rows = await api.get(`/api/workorders?status=${st}&q=${encodeURIComponent($('#q').value)}`);
    $('#tb').innerHTML = rows.map((w) => `<tr class="click" onclick="go('#/workorders/${w.id}')"><td class="nowrap"><b>${esc(w.number)}</b></td><td>${esc(w.title)} ${w.priority === 'high' || w.priority === 'urgent' ? badge(w.priority) : ''}</td>
      <td>${esc(w.customer_name)}<div class="small muted">${esc(w.object_name || '')} ${esc(w.object_city || '')}</div></td><td>${esc(w.order_type)}</td><td>${esc(w.mechanics || '')}</td>
      <td class="nowrap">${w.next_appointment ? fmt.dt(w.next_appointment) : '<span class="muted">—</span>'}</td><td class="r">${fmt.num(w.hours)}</td><td>${badge(w.status)}${w.signed_at ? ' ✍' : ''}</td>${lastCell(w)}</tr>`).join('') || '<tr><td colspan="9" class="empty">No work orders</td></tr>';
  };
  $$('#st button').forEach((b) => (b.onclick = () => { status = b.dataset.s; $$('#st button').forEach((x) => x.classList.toggle('primary', x === b)); load(); }));
  $('#q').oninput = debounce(load);
  load();
});

async function customerObjectSelects(el, data, opts = {}) {
  const cs = $('[name=customer_id]', el), os = $('[name=object_id]', el);
  let customers = [], objects = [];
  const fillCust = () => { cs.innerHTML = '<option value="">— select customer —</option>' + customers.map((c) => `<option value="${c.id}" ${c.id == data.customer_id ? 'selected' : ''}>${esc(c.name)} (${esc(c.city || '')})</option>`).join(''); };
  const fillObj = () => {
    const cid = cs.value;
    os.innerHTML = '<option value="">— no object —</option>' + objects.filter((o) => !cid || o.customer_id == cid).map((o) => `<option value="${o.id}" ${o.id == data.object_id ? 'selected' : ''}>${esc(o.code)} ${esc(o.name)} — ${esc(o.address || '')} ${esc(o.city || '')}</option>`).join('');
  };
  const reload = async () => { [customers, objects] = await Promise.all([api.get('/api/customers'), api.get('/api/objects')]); fillCust(); fillObj(); };
  await reload();
  cs.onchange = () => { data.customer_id = cs.value || null; data.object_id = null; fillObj(); };
  os.onchange = () => { const o = objects.find((x) => x.id == os.value); if (o && o.customer_id && !cs.value) { cs.value = o.customer_id; data.customer_id = o.customer_id; data.object_id = o.id; fillObj(); } };
  fillObj();
  // "＋ New" buttons: open a small create form in its own window; when it saves, the new record is selected here.
  // If the location/customer you need is not in the list, make it without leaving the form you are filling in.
  if (opts.create && can('customers.edit') && !$('.co-newc', el)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm co-newc'; b.title = tr('The customer is not in the list? Add a new one in a separate window'); b.textContent = '＋ ' + tr('New customer');
    b.onclick = () => popOutForm('#/customers/new', async (rec) => { data.customer_id = rec.id; data.object_id = null; await reload(); cs.value = rec.id; fillObj(); },
      () => editCustomer({}, { onSaved: async (id) => { data.customer_id = id; data.object_id = null; await reload(); cs.value = id; fillObj(); } }));
    (cs.closest('label') || cs.parentNode).appendChild(b);
  }
  if (opts.create && can('objects.edit') && !$('.co-newo', el)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm co-newo'; b.title = tr('The location is not in the list? Add a new one in a separate window'); b.textContent = '＋ ' + tr('New location');
    const onNew = async (rec) => { if (rec.customer_id) { data.customer_id = rec.customer_id; } data.object_id = rec.id; await reload(); if (rec.customer_id) cs.value = rec.customer_id; fillObj(); os.value = rec.id; };
    b.onclick = () => popOutForm('#/objects/new' + (cs.value ? '?customer=' + cs.value : ''), onNew,
      () => editObject({ customer_id: cs.value || null }, { onSaved: async (id, d) => onNew({ id, customer_id: d.customer_id || cs.value || null }) }));
    (os.closest('label') || os.parentNode).appendChild(b);
  }
}

route(/^#\/workorders\/new(?:\?(.*))?$/, async (query) => {
  const p = qs(query);
  const data = { customer_id: p.customer, object_id: p.object, order_type: list(SETTINGS.order_types)[0], priority: 'normal' };
  if (p.object && !p.customer) data.customer_id = (await api.get('/api/objects/' + p.object)).customer_id;
  const mechs = await api.get('/api/employees');
  const el = page('New work order', '', '<a href="#/workorders">Work orders</a> / new');
  el.innerHTML = `<form class="panel" id="f">${formHtml([
    { name: 'customer_id', label: 'Customer', type: 'select', options: [] }, { name: 'object_id', label: 'Object / location', type: 'select', options: [] },
    { name: 'title', label: 'Title / short description *', required: true, wide: true },
    { name: 'order_type', label: 'Type', type: 'select', empty: false, options: list(SETTINGS.order_types) },
    { name: 'priority', label: 'Priority', type: 'select', empty: false, options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { name: 'reference', label: 'Customer reference / PO' },
    { name: 'description', label: 'Description / instructions for the mechanic', type: 'textarea', wide: true, rows: 5 }], data)}
    <h3>Assign employees</h3><div class="emp-pick">${mechs.map((m) => `<label class="check"><input type="checkbox" name="mech" value="${m.id}"> ${avatar(m.name, m.color)} ${esc(m.name)}${empTag(m.role)}</label>`).join('')}</div>
    <div class="flex" style="margin-top:14px"><button class="btn primary">Create work order</button><label class="check"><input type="checkbox" id="thenPlan" ${canPlan() ? 'checked' : 'disabled'}> open planning board afterwards</label></div></form>`;
  await customerObjectSelects($('#f'), data, { create: true });
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const d = readForm($('#f')); delete d.mech;
    d.mechanic_ids = $$('[name=mech]:checked').map((c) => Number(c.value));
    d.customer_id = d.customer_id || null; d.object_id = d.object_id || null;
    try { const r = await api.post('/api/workorders', d); toast(`Work order ${r.number} created`, 'ok'); go($('#thenPlan').checked ? '#/planning?wo=' + r.id : '#/workorders/' + r.id); } catch (er) { fail(er); }
  };
});

route(/^#\/workorders\/(\d+)(?:\?(.*))?$/, async (id, query) => {
  let w = await api.get('/api/workorders/' + id);
  let activeTab = qs(query).tab || 'overview';
  const el = page(`${esc(w.number)} — ${esc(w.title)}`,
    `<a class="btn" target="_blank" href="/print/workorder/${w.id}">🖨 Work order (customer copy)</a><a class="btn" target="_blank" href="/print/workorder/${w.id}?photos=1">🖨 with photos</a>
     ${can('picking') ? `<a class="btn" data-perm="picking" href="#/picking?wo=${w.id}">📷 Order picking</a>` : ''}
     ${can('invoices.view') && w.invoice ? `<a class="btn" href="#/invoices/${w.invoice.id}">Invoice ${esc(w.invoice.number)}</a>` : ''}${canFinance() && !w.invoice_id ? (w.invoice ? `<a class="btn" href="#/invoices/${w.invoice.id}">Invoice ${esc(w.invoice.number)}</a>` : '<button class="btn orange" id="mkInv">💶 Create invoice</button>') : ''}
     <select id="stSel" style="width:auto" ${can('workorders.edit') ? '' : 'disabled'}>${WO_STATUSES.map((s) => `<option value="${s}" ${s === w.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
     ${can('delete') && can('workorders.edit') ? '<button class="btn danger" id="delWo">Delete</button>' : ''}`,
    `<a href="#/workorders">Work orders</a> / ${esc(w.number)} ${badge(w.status)}`);
  el.innerHTML = `${holdBanner(w.customer_on_hold, w.customer?.name)}<div class="tabs" id="t"></div><div id="tc"></div>`;
  const reload = async () => { w = await api.get('/api/workorders/' + id); drawTabs(); show(activeTab); };
  const drawTabs = () => tabs($('#t'), [['overview', 'General'], ['report', 'Work report', w.entries.length], ['materials', 'Materials', w.materials.length],
    ...(can('picking') ? [['pick', '📦 Picking', w.materials.length]] : []),
    ['meas', 'Data sheets', w.measurements.length], ...(can('chat') ? [['chat', '💬 Chat']] : []),
    ...(can('quotes.view', 'invoices.view', 'prices.view', 'purchasing') ? [['cost', '🧮 Calculation & costs']] : []),
    ['files', 'Photos & attachments', w.attachments.length], ['sign', 'Customer signature' + (w.signed_at ? ' ✓' : '')], ['history', 'Location history'], ['log', 'Log']], activeTab, (k) => { activeTab = k; show(k); });

  const show = async (k) => {
    const tc = $('#tc');
    if (k === 'overview') {
      const mechs = await api.get('/api/employees');
      tc.innerHTML = `<div class="grid2"><form class="panel" id="wf"><h2>Work order details</h2>${formHtml([
        { name: 'customer_id', label: 'Customer', type: 'select', options: [] }, { name: 'object_id', label: 'Object / location', type: 'select', options: [] },
        { name: 'title', label: 'Title', wide: true }, { name: 'order_type', label: 'Type', type: 'select', empty: false, options: list(SETTINGS.order_types) },
        { name: 'priority', label: 'Priority', type: 'select', empty: false, options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
        { name: 'reference', label: 'Customer reference / PO' }, { name: 'description', label: 'Description / instructions for the mechanic', type: 'textarea', wide: true, rows: 5 }], w)}
        <h3>Assigned employees</h3><div class="emp-pick">${mechs.map((m) => `<label class="check"><input type="checkbox" name="mech" value="${m.id}" ${w.mechanics.some((x) => x.id === m.id) ? 'checked' : ''}> ${avatar(m.name, m.color)} ${esc(m.name)}${empTag(m.role)}</label>`).join('')}</div>
        <div style="margin-top:12px"><button class="btn primary" data-perm="workorders.edit">Save</button></div></form>
        <div>${w.customer ? `<div class="panel"><h2>Customer</h2><div class="kv"><div>Name</div><div><a href="#/customers/${w.customer.id}">${esc(w.customer.name)}</a></div><div>Contact</div><div>${esc(w.customer.contact)}</div><div>Phone</div><div>${esc(w.customer.phone)}</div><div>Email</div><div>${esc(w.customer.email)}</div></div></div>` : ''}
        ${w.object ? `<div class="panel"><h2>Location</h2><div class="kv"><div>Object</div><div><a href="#/objects/${w.object.id}">${esc(w.object.name)}</a></div><div>Address</div><div>${esc(w.object.address)}, ${esc(w.object.zip)} ${esc(w.object.city)}</div><div>Installation</div><div>${esc(w.object.brand)} ${esc(w.object.model)} ${esc(w.object.serial_number)}</div>${w.object.access_info ? `<div>Access</div><div>${nl2br(w.object.access_info)}</div>` : ''}</div></div>` : ''}
        <div class="panel"><div class="panel-head"><h2>Planning</h2><div class="actions">${canPlan() ? `<a class="btn sm" href="#/planning?wo=${w.id}">Open planning board</a><button class="btn sm primary" id="addAp">+ Appointment</button>` : ''}</div></div>
        ${w.appointments.length ? `<table class="list"><tbody>${w.appointments.map((a) => `<tr><td>${avatar(a.user_name, a.user_color)}</td><td>${esc(a.user_name)}</td><td>${fmt.dayName(new Date(a.start))}</td><td class="nowrap">${fmt.time(a.start)}–${fmt.time(a.end)}</td><td>${canPlan() ? `<button class="btn sm danger" data-delap="${a.id}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Not planned yet</div>'}</div></div></div>`;
      await customerObjectSelects($('#wf'), w, { create: true });
      $('#wf').onsubmit = async (e) => {
        e.preventDefault(); const d = readForm($('#wf')); delete d.mech;
        d.mechanic_ids = $$('[name=mech]:checked', $('#wf')).map((c) => Number(c.value)); d.customer_id = d.customer_id || null; d.object_id = d.object_id || null;
        await api.put('/api/workorders/' + w.id, d).catch(fail); toast('Saved', 'ok'); reload();
      };
      if ($('#addAp')) $('#addAp').onclick = () => appointmentDialog({ workorder_id: w.id, title: w.title }, reload);
      $$('[data-delap]').forEach((b) => (b.onclick = async () => { await api.del('/api/appointments/' + b.dataset.delap); reload(); }));
    }
    if (k === 'report') drawReport(tc, w, reload);
    if (k === 'materials') drawMaterials(tc, w, reload);
    if (k === 'pick') drawPicking(tc, w);
    if (k === 'chat') {
      tc.innerHTML = '<div class="panel flush chat-main" style="height:calc(100vh - 230px)"><div class="chat-body" id="woc"></div></div>';
      const r = await api.post(`/api/workorders/${w.id}/chat`);
      await chatView($('#woc'), r.id);
    }
    if (k === 'meas') { tc.innerHTML = '<div id="mp"></div>'; measurementsPanel($('#mp'), { list: w.measurements, woId: w.id, canAdd: can('measurements.edit'), canEditFn: () => can('measurements.edit'), reload }); }
    if (k === 'cost') { tc.innerHTML = '<div id="wocost"></div>'; if (typeof drawWoCost === 'function') drawWoCost($('#wocost'), w); }
    if (k === 'files') { tc.innerHTML = `<div class="panel" id="ap"></div>`; attachmentsPanel($('#ap'), 'workorder', w.id, { onChange: async () => { w = await api.get('/api/workorders/' + id); drawTabs(); } }); }
    if (k === 'sign') {
      tc.innerHTML = `<div class="panel">${w.signed_at ? `<h2>Signed by ${esc(w.signed_name)}</h2><p class="muted">${fmt.dt(w.signed_at)}</p>${w.signed_remarks ? `<p><b>Customer remarks:</b><br>${nl2br(w.signed_remarks)}</p>` : ''}<img src="${w.signature_data}" style="max-width:420px;border:1px solid var(--line);border-radius:6px">`
        : '<div class="empty">Not signed by the customer yet.</div>'}<p><a class="btn" href="#/m/wo/${w.id}?tab=sign">Open signing screen (tablet)</a></p></div>`;
    }
    if (k === 'history') { tc.innerHTML = '<div class="panel" id="hp">Loading…</div>'; $('#hp').innerHTML = w.object_id ? historyHtml((await api.get(`/api/objects/${w.object_id}/history`)).filter((h) => h.id !== w.id)) : '<div class="empty">No object linked</div>'; }
    if (k === 'log') tc.innerHTML = `<div class="panel flush"><table class="list"><tbody>${(w.log || []).map((l) => `<tr><td class="nowrap muted">${fmt.dt(l.created_at)}</td><td>${esc(l.user_name)}</td><td>${esc(l.action)}</td><td>${esc(l.details)}</td></tr>`).join('')}</tbody></table></div>`;
  };
  drawTabs(); show(activeTab);

  $('#stSel').onchange = async (e) => { await api.put('/api/workorders/' + w.id, { status: e.target.value }); toast('Status updated', 'ok'); };
  if ($('#mkInv')) $('#mkInv').onclick = async () => {
    const useQuote = w.quote_id ? await confirmBox('This work order comes from a quotation. Invoice the quotation lines? (Cancel = invoice registered hours and materials)', 'Use quotation') : false;
    const r = await api.post(`/api/workorders/${w.id}/invoice`, { use_quote: useQuote }).catch(fail);
    if (r) { toast('Invoice created', 'ok'); go('#/invoices/' + r.id); }
  };
  if ($('#delWo')) $('#delWo').onclick = async () => { if (await confirmBox('Delete this work order including all entries?', 'Delete', 'danger')) { await api.del('/api/workorders/' + w.id); go('#/workorders'); } };

  // Live collaboration: refresh the work report while it is open so entries of colleagues appear
  const timer = setInterval(async () => {
    if (activeTab !== 'report' || userBusy()) return;
    const fresh = await api.get('/api/workorders/' + id).catch(() => null);
    if (fresh && JSON.stringify(fresh.entries) !== JSON.stringify(w.entries)) { w = fresh; drawTabs(); show('report'); toast('Work report updated'); }
  }, 15000);
  onCleanup(() => clearInterval(timer));
});

// Side-by-side work report: one column per mechanic, showing customer text + internal notes
function drawReport(tc, w, reload) {
  const people = new Map();
  for (const m of w.mechanics) people.set(m.id, { ...m, entries: [] });
  for (const e of w.entries) { if (!people.has(e.user_id)) people.set(e.user_id, { id: e.user_id, name: e.user_name, color: e.user_color, entries: [] }); people.get(e.user_id).entries.push(e); }
  const tot = w.entries.reduce((a, e) => ({ h: a.h + (e.hours || 0), t: a.t + (e.travel_hours || 0), p: a.p + (e.parking_hours || 0), ti: a.ti + (e.travel_items || 0) }), { h: 0, t: 0, p: 0, ti: 0 });
  tc.innerHTML = `<div class="toolbar"><b>Total: ${fmt.num(tot.h)} h work${tot.t ? ` · ${fmt.num(tot.t)} h travel` : ''}${tot.ti ? ` · ${fmt.num(tot.ti)}× travel` : ''}${tot.p ? ` · ${fmt.num(tot.p)} h parking` : ''}</b>${w.copied_by_customer ? ' <span class="badge accepted">📄 copied by customer</span>' : ''}<span class="grow"></span>
    <span class="muted small">Text in the <span class="internal" style="padding:1px 6px;display:inline">yellow</span> boxes is internal and never shown to the customer. Use “Edit for customer” to shorten or rewrite what the customer sees.</span>
    <button class="btn sm" id="addE" data-perm="workorders.edit">+ Add entry</button></div>
    <div class="report-cols">${[...people.values()].map((p) => `<div class="report-col"><div class="rh" style="background:${esc(p.color)}">${esc(p.name)}<span class="grow"></span>${fmt.num(p.entries.reduce((s, e) => s + (e.hours || 0), 0))} h</div>
      ${p.entries.map((e) => `<div class="entry"><div class="eh"><b>${fmt.date(e.work_date)}</b>${e.start_time ? `${esc(e.start_time)}–${esc(e.end_time || '')}` : ''} · ${fmt.num(e.hours)} h${e.travel_hours ? ` + ${fmt.num(e.travel_hours)} h travel` : ''}${e.travel_items ? ` + ${fmt.num(e.travel_items)}× travel` : ''}${e.parking_hours ? ` + ${fmt.num(e.parking_hours)} h parking` : ''}<span class="grow"></span>
          <button class="btn sm" data-adm="${e.id}" data-perm="report.edit">✎ Edit for customer</button><button class="btn sm" data-edit="${e.id}" data-perm="workorders.edit">Edit</button></div>
        ${e.admin_text ? `<span class="edited-lbl">✎ Customer text (edited by ${esc(e.admin_edited_by_name || 'office')})</span><div class="txt">${nl2br(e.admin_text)}</div><div class="txt orig" title="Original text by mechanic">${nl2br(e.work_text)}</div>` : `<div class="txt">${nl2br(e.work_text) || '<span class="muted">—</span>'}</div>`}
        ${e.internal_text ? `<div class="internal"><span class="lbl">🔒 Internal — office only</span>${nl2br(e.internal_text)}</div>` : ''}</div>`).join('') || '<div class="empty">No entries yet</div>'}</div>`).join('') || '<div class="empty">No mechanics assigned</div>'}</div>`;
  $('#addE').onclick = () => entryDialog(w, {}, reload);
  $$('[data-edit]', tc).forEach((b) => (b.onclick = () => entryDialog(w, w.entries.find((e) => e.id == b.dataset.edit), reload)));
  $$('[data-adm]', tc).forEach((b) => (b.onclick = () => {
    const e = w.entries.find((x) => x.id == b.dataset.adm);
    modal({ title: `Customer text — ${e.user_name}, ${fmt.date(e.work_date)}`, wide: true,
      body: `<div class="grid2"><div><label class="f"><span>Original text written by the mechanic</span><textarea readonly rows="10" style="min-height:240px;background:var(--panel-2)">${esc(e.work_text)}</textarea></label></div>
        <div><label class="f"><span>Text shown to the customer (work order, invoice)</span><textarea id="admt" style="min-height:240px">${esc(e.admin_text || e.work_text)}</textarea></label></div></div>
        ${e.internal_text ? `<div class="internal"><span class="lbl">🔒 Internal note (not shown)</span>${nl2br(e.internal_text)}</div>` : ''}`,
      buttons: [{ label: 'Cancel' }, { label: 'Reset to original', cls: 'danger', onClick: async (c) => { await api.put('/api/entries/' + e.id, { admin_text: '' }); c(); reload(); } },
        { label: 'Save customer text', cls: 'primary', onClick: async (c, m) => { const t = $('#admt', m).value; await api.put('/api/entries/' + e.id, { admin_text: t === e.work_text ? '' : t }); c(); toast('Customer text saved', 'ok'); reload(); } }] });
  }));
}

async function entryDialog(w, e, reload) {
  const mechs = await api.get('/api/employees');
  const defs = [...(e.id ? [] : [{ name: 'user_id', label: 'Employee', type: 'select', empty: false, options: mechs.map((m) => [m.id, m.name + (m.role !== 'mechanic' ? ' (' + tr(ROLE_SHORT[m.role] || m.role) + ')' : '')]) }]),
    { name: 'work_date', label: 'Date', type: 'date', value: e.work_date || todayIso() }, { name: 'start_time', label: 'Start', type: 'time', attrs: 'step="900"' }, { name: 'end_time', label: 'End', type: 'time', attrs: 'step="900"' },
    { name: 'hours', label: 'Hours worked (per 0.25 = 15 min)', type: 'number', step: '0.25', attrs: 'min="0" max="24" inputmode="decimal"' }, { name: 'travel_hours', label: 'Travel hours (per 0.25)', type: 'number', step: '0.25', attrs: 'min="0" max="24" inputmode="decimal"' },
    { name: 'travel_items', label: 'Travel (flat charges / trips)', type: 'number', step: '1', attrs: 'min="0" max="20" inputmode="numeric"' }, { name: 'parking_hours', label: 'Parking hours (per 0.25)', type: 'number', step: '0.25', attrs: 'min="0" max="24" inputmode="decimal"' },
    { name: 'work_text', label: 'Work carried out (visible to customer)', type: 'textarea', wide: true, rows: 5 },
    { name: 'internal_text', label: '🔒 Internal notes (office only)', type: 'textarea', wide: true, cls: 'internal-ta' }];
  modal({ title: e.id ? 'Edit entry' : 'Add entry', wide: true, body: `<form>${formHtml(defs, e)}</form>`,
    onOpen: (m) => autoHours(m),
    buttons: [...(e.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox('Delete entry?', 'Delete', 'danger')) { await api.del('/api/entries/' + e.id); c(); reload(); } } }] : []), { label: 'Cancel' },
      { label: 'Save', cls: 'primary', onClick: async (c, m) => { const d = readForm($('form', m)); if (e.id) await api.put('/api/entries/' + e.id, d); else await api.post(`/api/workorders/${w.id}/entries`, d); c(); reload(); } }] });
}
// Hours are filled in automatically from start and end time, in quarters (0.25 = 15 min).
// Typed hours are rounded to the nearest quarter.
const quarter = (v) => Math.round(Math.max(0, Number(String(v).replace(',', '.')) || 0) * 4) / 4;
function autoHours(scope) {
  const s = $('[name=start_time]', scope), en = $('[name=end_time]', scope), h = $('[name=hours]', scope);
  if (!s || !en || !h) return;
  let info = h.closest('label')?.querySelector('.hours-info');
  if (!info) { info = document.createElement('div'); info.className = 'small muted hours-info'; h.closest('label')?.appendChild(info); }
  const calc = () => {
    if (!s.value || !en.value) { info.textContent = ''; return; }
    const toMin = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
    let diff = toMin(en.value) - toMin(s.value);
    if (diff < 0) diff += 24 * 60; // past midnight
    const v = Math.max(0.25, Math.round(diff / 15) / 4);
    h.value = v;
    info.textContent = `${s.value}–${en.value} = ${fmt.num(v)} h — filled in automatically (adjust for a break if needed)`;
  };
  for (const ev of ['input', 'change']) { s.addEventListener(ev, calc); en.addEventListener(ev, calc); }
  for (const f of $$('[name=hours],[name=travel_hours]', scope)) f.addEventListener('change', () => { if (f.value !== '') f.value = quarter(f.value); });
}

function drawMaterials(tc, w, reload) {
  const P = can('prices.view');
  const total = w.materials.reduce((s, m) => s + m.qty * m.unit_price, 0);
  tc.innerHTML = `<div class="panel"><div class="panel-head"><h2>Materials used</h2><div class="actions" data-perm="workorders.edit"><button class="btn sm" id="addFree">+ Free line</button><button class="btn sm primary" id="addDb">+ From item database</button></div></div>
    <table class="list"><thead><tr><th>Description</th><th class="r">Qty</th><th>Unit</th><th class="r">Price</th><th class="r">VAT</th><th class="r">Total</th><th>By</th><th></th></tr></thead><tbody>
    ${w.materials.map((m) => `<tr data-id="${m.id}"><td><input data-f="description" value="${esc(m.description)}"></td><td><input data-f="qty" type="number" step="any" value="${m.qty}" style="width:80px"></td><td><input data-f="unit" value="${esc(m.unit || '')}" style="width:70px"></td>
      ${P ? `<td><input data-f="unit_price" type="number" step="any" value="${m.unit_price}" style="width:100px"></td><td><input data-f="vat_rate" type="number" value="${m.vat_rate}" style="width:60px"></td><td class="r">${fmt.money(m.qty * m.unit_price)}</td>` : '<td></td><td></td><td></td>'}<td class="small muted">${esc(m.user_name || '')}</td><td><button class="btn sm danger" data-del>✕</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">No materials registered</td></tr>'}
    </tbody></table>${P ? `<div class="totals"><div class="g"><span>Total excl. VAT</span><span>${fmt.money(total)}</span></div></div>` : ''}</div>`;
  $$('tr[data-id]', tc).forEach((tr) => {
    $$('input', tr).forEach((i) => (i.onchange = async () => { await api.put('/api/materials/' + tr.dataset.id, { [i.dataset.f]: i.type === 'number' ? Number(i.value) : i.value }); reload(); }));
    $('[data-del]', tr).onclick = async () => { await api.del('/api/materials/' + tr.dataset.id); reload(); };
  });
  $('#addDb').onclick = async () => { const it = await pickItem(); if (it) { await api.post(`/api/workorders/${w.id}/materials`, { item_id: it.id, qty: it.qty }); reload(); } };
  $('#addFree').onclick = () => modal({ title: 'Free material line', body: `<form>${formHtml([{ name: 'description', label: 'Description', wide: true }, { name: 'qty', label: 'Qty', type: 'number', value: 1 }, { name: 'unit', label: 'Unit', value: 'pcs' }, { name: 'unit_price', label: 'Price', type: 'number', value: 0 }, { name: 'vat_rate', label: 'VAT %', type: 'number', value: SETTINGS.default_vat }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Add', cls: 'primary', onClick: async (c, m) => { await api.post(`/api/workorders/${w.id}/materials`, readForm($('form', m))); c(); reload(); } }] });
}

// The picking / scan list is built automatically from the materials on this work order, so the warehouse can
// grab and scan straight away. Shows each item's scan code and shelf location, how much to pick and what is
// already picked, the work-order QR to open it at the station, and buttons to print or open the scan station.
async function drawPicking(tc, w) {
  tc.innerHTML = '<div class="panel">Loading…</div>';
  let pl; try { pl = await api.get('/api/workorders/' + w.id + '/picklist'); } catch (e) { return fail(e); }
  const lines = pl.lines || [];
  const toPick = lines.reduce((a, l) => a + (l.need || 0), 0), picked = lines.reduce((a, l) => a + (l.picked || 0), 0);
  const trackedKnown = lines.filter((l) => l.tracked && l.stock != null && l.need > l.stock);
  tc.innerHTML = `<div class="panel pk-wo">
    <div class="pk-wo-head"><div><div class="small muted">${tr('Ready-made scan list — grab and scan')}</div>
      <h2>${esc(w.number)} — ${esc(w.title || '')}</h2>
      <div class="muted">${fmt.num(picked)} / ${fmt.num(toPick)} ${tr('picked')} · ${lines.length} ${tr('item lines')}</div></div>
      <div class="pk-wo-side" style="text-align:center">
        ${pl.qr ? `<img src="${pl.qr}" alt="work order QR" style="width:110px;height:110px"><div class="small muted" style="font-family:monospace">FP-WO-${w.id}</div>` : ''}
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">
          <a class="btn sm primary" href="#/picking?wo=${w.id}">📷 ${tr('Open scan station')}</a>
          <a class="btn sm" href="/print/picklist/${w.id}" target="_blank">🖨 ${tr('Print pick list')}</a></div></div></div>
    ${trackedKnown.length ? `<div class="pk-warn">⚠ ${tr('Not enough in stock for')}: ${trackedKnown.map((l) => esc(l.name)).join(', ')}</div>` : ''}
    <table class="list pk-lines"><thead><tr><th>${tr('Item')}</th><th>${tr('Scan code')}</th><th>${tr('Location')}</th><th class="r">${tr('To pick')}</th><th class="r">${tr('Picked')}</th><th class="r">${tr('Stock')}</th></tr></thead>
      <tbody>${lines.map((l) => {
        const done = l.need > 0 && l.picked >= l.need;
        return `<tr class="${done ? 'pk-done' : ''} ${l.extra ? 'pk-extra' : ''}">
          <td><b>${esc(l.name)}</b></td>
          <td class="small" style="font-family:monospace">${esc(l.ean || l.code || l.label)}</td>
          <td class="small">${l.location ? '📍 ' + esc(l.location) : '<span class="muted">—</span>'}</td>
          <td class="r">${l.need ? fmt.num(l.need) : '<span class="muted">—</span>'} <span class="small muted">${esc(l.unit || '')}</span></td>
          <td class="r"><b>${fmt.num(l.picked)}</b>${done ? ' ✓' : ''}</td>
          <td class="r small">${l.tracked ? fmt.num(l.stock) : '<span class="muted">' + tr('not tracked') + '</span>'}</td></tr>`;
      }).join('') || `<tr><td colspan="6" class="empty">${tr('No materials on this work order yet — add materials and they appear here ready to pick.')}</td></tr>`}</tbody></table>
    <p class="small muted">${tr('This list is made automatically from the materials on this work order. Print it or open the scan station, scan the work-order code above, then scan each item as you grab it — the stock updates automatically.')}</p></div>`;
}
