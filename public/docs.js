/* FieldPlan — quotations, invoices, layout templates, bank */
'use strict';
const DOC = {
  quote: { api: '/api/quotes', href: '#/quotes', title: 'Quotations', one: 'Quotation', date: 'quote_date', date2: 'valid_until', date2Label: 'Valid until', statuses: ['draft', 'sent', 'accepted', 'rejected', 'expired'] },
  invoice: { api: '/api/invoices', href: '#/invoices', title: 'Invoices', one: 'Invoice', date: 'invoice_date', date2: 'due_date', date2Label: 'Due date', statuses: ['draft', 'sent', 'partial', 'paid', 'overdue'] }
};

for (const type of ['quote', 'invoice']) {
  const D = DOC[type];
  route(new RegExp(`^#\\/${type}s(?:\\?(.*))?$`), async (query) => {
    const p = qs(query);
    const canCreate = can(`${type}s.edit`);
    const el = page(D.title, canCreate ? `<a class="btn primary" href="${D.href}/new">+ New ${D.one.toLowerCase()}</a>` : '');
    el.innerHTML = `<div class="toolbar"><input id="q" placeholder="Start typing a number, customer, object or subject…" style="max-width:360px"><div class="flex wrap" id="st">${[['', 'All'], ...D.statuses.map((s) => [s, STATUS_LABEL[s]])].map(([v, l]) => `<button class="btn sm ${(p.status || '') === v ? 'primary' : ''}" data-s="${v}">${l}</button>`).join('')}</div></div>
      <div class="panel flush"><table class="list"><thead><tr><th>Number</th><th>Title</th><th>Date</th><th>Customer</th><th>Subject</th><th>${D.date2Label}</th><th class="r">Total incl. VAT</th>${type === 'invoice' ? '<th class="r">Paid</th>' : ''}<th>Status</th><th>Last change</th></tr></thead><tbody id="tb"></tbody></table></div>`;
    let status = p.status || '';
    const load = async () => {
      const rows = await api.get(`${D.api}?status=${status}&q=${encodeURIComponent($('#q').value)}`);
      const t = todayIso();
      $('#tb').innerHTML = rows.map((d) => { const overdue = type === 'invoice' && ['sent', 'partial'].includes(d.status) && d.due_date < t;
        return `<tr class="click" onclick="go('${D.href}/${d.id}')"><td><b>${esc(d.number)}</b></td><td>${esc(d.title || '')}</td><td>${fmt.date(d[D.date])}</td><td>${esc(d.customer_name)}${d.object_name ? `<div class="small muted">${esc(d.object_name)}${d.object_city ? ' · ' + esc(d.object_city) : ''}</div>` : ''}</td><td>${esc(d.subject)}</td><td>${fmt.date(d[D.date2])}</td><td class="r">${fmt.money(d.total)}</td>${type === 'invoice' ? `<td class="r">${fmt.money(d.paid_amount)}</td>` : ''}<td>${badge(overdue ? 'overdue' : d.status)}</td>${lastCell(d)}</tr>`; }).join('') || '<tr><td colspan="10" class="empty">Nothing found</td></tr>';
    };
    $$('#st button').forEach((b) => (b.onclick = () => { status = b.dataset.s; $$('#st button').forEach((x) => x.classList.toggle('primary', x === b)); load(); }));
    $('#q').oninput = debounce(load); load();
  });

  route(new RegExp(`^#\\/${type}s\\/(new|\\d+)(?:\\?(.*))?$`), async (id, query) => {
    const p = qs(query);
    let doc = id === 'new' ? { lines: [], status: 'draft', customer_id: p.customer, object_id: p.object, [D.date]: todayIso() } : await api.get(`${D.api}/${id}`);
    if (id === 'new' && p.object && !p.customer) doc.customer_id = (await api.get('/api/objects/' + p.object)).customer_id;
    const templates = (await api.get('/api/templates')).filter((t) => t.doc_type === type);
    if (id === 'new') { const t = templates.find((x) => x.is_default) || templates[0]; doc.template_id = t?.id; doc.intro = t?.intro_default || ''; doc.outro = t?.outro_default || ''; }
    const editable = can(`${type}s.edit`);
    const el = page(id === 'new' ? `New ${D.one.toLowerCase()}` : `${D.one} ${esc(doc.number)}`,
      `${editable ? '<button class="btn primary" id="save">💾 Save</button>' : ''}${doc.id ? `<button class="btn" id="print">🖨 Print / PDF</button>` : ''}
       ${doc.id && type === 'quote' ? `${doc.workorder_id ? `<a class="btn" href="#/workorders/${doc.workorder_id}">→ Work order</a>` : '<button class="btn" id="toWo" data-perm="workorders.edit">→ Create work order</button>'}${canFinance() ? (doc.invoice_id ? `<a class="btn" href="#/invoices/${doc.invoice_id}">→ Invoice</a>` : '<button class="btn" id="toInv">→ Create invoice</button>') : ''}` : ''}
       ${doc.id && type === 'invoice' && canFinance() ? `${doc.status === 'draft' ? '<button class="btn" id="sent">Mark as sent</button>' : ''}<button class="btn ok" id="pay">€ Register payment</button>` : ''}
       ${doc.id && editable ? `<button class="btn" id="dup">Duplicate</button>${can('delete') ? '<button class="btn danger" id="del">Delete</button>' : ''}` : ''}`,
      `<a href="${D.href}">${D.title}</a> / ${esc(doc.number || 'new')} ${doc.id ? badge(doc.status) : ''}`);
    el.innerHTML = `<form class="panel" id="hf"></form>
      <div class="panel"><label class="f"><span>Introduction text (placeholders like {{customer_contact}} allowed)</span><textarea name="intro" id="intro" rows="4">${esc(doc.intro)}</textarea></label>
      <table class="lines-edit"><thead><tr><th style="width:44px"></th><th style="width:90px">Code</th><th>Description</th><th style="width:80px">Qty</th><th style="width:70px">Unit</th><th style="width:100px">Price</th><th style="width:64px">Disc %</th><th style="width:70px">VAT %</th><th style="width:100px" class="r">Total</th><th style="width:34px"></th></tr></thead><tbody id="lines"></tbody></table>
      <div class="flex" style="margin-top:8px"><button class="btn sm primary" id="addItem">+ From item database</button><button class="btn sm" id="addFree">+ Free line</button><button class="btn sm" id="addText">+ Text line</button>${type === 'quote' ? '' : ''}</div>
      <div class="totals" id="tots"></div>
      <label class="f" style="margin-top:12px"><span>Closing text</span><textarea id="outro" rows="4">${esc(doc.outro)}</textarea></label>
      <label class="f"><span>Internal notes (not printed)</span><textarea id="inotes" class="internal-ta" rows="2">${esc(doc.internal_notes)}</textarea></label></div>
      ${type === 'invoice' && doc.id ? `<div class="panel"><h2>Payments</h2>${doc.payments.length ? `<table class="list"><tbody>${doc.payments.map((t) => `<tr><td>${fmt.date(t.booking_date)}</td><td class="r">${fmt.money(t.amount)}</td><td>${esc(t.counterparty_name)}</td><td class="small muted">${esc(t.description)}</td><td><span class="badge">${esc(t.match_type || '')}</span></td></tr>`).join('')}</tbody></table>` : '<div class="muted">No payments received yet.</div>'}</div>` : ''}
      ${doc.id ? '<div class="panel"><h2>Attachments</h2><div id="att"></div></div>' : ''}`;

    // header form
    const hdefs = [{ name: 'title', label: 'Document title (e.g. Quotation, Proforma invoice, Offerte zonwering)', value: doc.title || (type === 'quote' ? SETTINGS.quote_title_default : SETTINGS.invoice_title_default) || D.one },
      ...(doc.id ? [{ name: 'number', label: 'Number' + (type === 'invoice' && doc.status !== 'draft' ? ' (fixed once sent)' : ''), readonly: type === 'invoice' && doc.status !== 'draft' }] : []),
      { name: 'customer_id', label: 'Customer', type: 'select', options: [] }, { name: 'object_id', label: 'Object / location', type: 'select', options: [] },
      { name: 'template_id', label: 'Layout', type: 'select', empty: false, options: templates.map((t) => [t.id, t.name]) },
      { name: D.date, label: 'Date', type: 'date' }, { name: D.date2, label: D.date2Label, type: 'date' },
      { name: 'status', label: 'Status', type: 'select', empty: false, options: D.statuses.map((s) => [s, STATUS_LABEL[s]]) },
      ...(type === 'invoice' ? [{ name: 'payment_method', label: 'Payment method', type: 'select', empty: false, options: [['transfer', 'Bank transfer (with QR code)'], ['direct_debit', 'SEPA direct debit'], ['cash', 'Cash / PIN']] }] : []),
      { name: 'subject', label: 'Subject', wide: true }];
    $('#hf').innerHTML = formHtml(hdefs, doc);
    await customerObjectSelects($('#hf'), doc, { create: true });
    $('[name=template_id]', $('#hf')).onchange = (e) => {
      const t = templates.find((x) => x.id == e.target.value);
      if (t && confirm('Replace introduction and closing text with the defaults of this layout?')) { $('#intro').value = t.intro_default || ''; $('#outro').value = t.outro_default || ''; }
    };

    // lines
    let lines = doc.lines.map((l) => ({ ...l }));
    const lineTotal = (l) => (l.line_type === 'text' ? 0 : (Number(l.qty) || 0) * (Number(l.unit_price) || 0) * (1 - (Number(l.discount) || 0) / 100));
    const drawTotals = () => {
      let net = 0; const vat = {};
      for (const l of lines) { const t = lineTotal(l); net += t; if (l.line_type !== 'text') vat[l.vat_rate] = (vat[l.vat_rate] || 0) + (t * (Number(l.vat_rate) || 0)) / 100; }
      const vt = Object.values(vat).reduce((a, b) => a + b, 0);
      $('#tots').innerHTML = `<div><span>Subtotal excl. VAT</span><span>${fmt.money(net)}</span></div>${Object.entries(vat).map(([r, v]) => `<div><span>VAT ${r}%</span><span>${fmt.money(v)}</span></div>`).join('')}<div class="g"><span>Total incl. VAT</span><span>${fmt.money(net + vt)}</span></div>`;
    };
    const drawLines = () => {
      $('#lines').innerHTML = lines.map((l, i) => l.line_type === 'text'
        ? `<tr class="textline" data-i="${i}"><td><button type="button" class="btn icon sm" data-up>▲</button></td><td class="muted small">text</td><td colspan="7"><textarea data-f="description" placeholder="Text line (headings, notes, conditions)">${esc(l.description)}</textarea></td><td><button type="button" class="btn icon sm danger" data-del>✕</button></td></tr>`
        : `<tr data-i="${i}"><td><button type="button" class="btn icon sm" data-up>▲</button></td><td><input data-f="code" value="${esc(l.code || '')}"></td><td><textarea data-f="description">${esc(l.description)}</textarea></td>
          <td><input data-f="qty" type="number" step="any" value="${l.qty}"></td><td><input data-f="unit" value="${esc(l.unit || '')}"></td><td><input data-f="unit_price" type="number" step="any" value="${l.unit_price}"></td>
          <td><input data-f="discount" type="number" step="any" value="${l.discount || 0}"></td><td><input data-f="vat_rate" type="number" step="any" value="${l.vat_rate}"></td><td class="r" data-tot>${fmt.money(lineTotal(l))}</td><td><button type="button" class="btn icon sm danger" data-del>✕</button></td></tr>`).join('') || '<tr><td colspan="10" class="empty">No lines yet — add items from the database or free lines</td></tr>';
      $$('#lines tr[data-i]').forEach((tr) => {
        const i = Number(tr.dataset.i);
        $$('[data-f]', tr).forEach((inp) => (inp.oninput = () => { lines[i][inp.dataset.f] = inp.type === 'number' ? Number(inp.value) : inp.value; const td = $('[data-tot]', tr); if (td) td.textContent = fmt.money(lineTotal(lines[i])); drawTotals(); }));
        $('[data-del]', tr).onclick = () => { lines.splice(i, 1); drawLines(); };
        $('[data-up]', tr).onclick = () => { if (i > 0) { [lines[i - 1], lines[i]] = [lines[i], lines[i - 1]]; drawLines(); } };
      });
      drawTotals();
    };
    drawLines();
    $('#addItem').onclick = async (e) => { e.preventDefault(); const it = await pickItem(); if (it) { lines.push({ item_id: it.id, code: it.code, description: it.name + (it.description ? '\n' + it.description : ''), qty: it.qty, unit: it.unit, unit_price: it.price, vat_rate: it.vat_rate, discount: 0 }); drawLines(); } };
    $('#addFree').onclick = (e) => { e.preventDefault(); lines.push({ description: '', qty: 1, unit: 'pcs', unit_price: 0, vat_rate: Number(SETTINGS.default_vat), discount: 0 }); drawLines(); };
    $('#addText').onclick = (e) => { e.preventDefault(); lines.push({ line_type: 'text', description: '', qty: 0, unit_price: 0, vat_rate: 0 }); drawLines(); };

    const collect = () => { const h = readForm($('#hf')); h.customer_id = h.customer_id || null; h.object_id = h.object_id || null; h.template_id = h.template_id || null; return { ...h, intro: $('#intro').value, outro: $('#outro').value, internal_notes: $('#inotes').value, lines }; };
    const save = async (quiet) => {
      const body = collect();
      if (doc.id) await api.put(`${D.api}/${doc.id}`, body);
      else { const r = await api.post(D.api, body); doc.id = r.id; if (!quiet) { toast(`${D.one} ${r.number} created`, 'ok'); go(`${D.href}/${r.id}`); } return; }
      if (!quiet) { toast('Saved', 'ok'); router(); }
    };
    if ($('#save')) $('#save').onclick = () => save().catch(fail);
    if ($('#print')) $('#print').onclick = async () => { if (editable) await save(true).catch(fail); window.open(`/print/${type}/${doc.id}`, '_blank'); };
    if ($('#dup')) $('#dup').onclick = async () => { const r = await api.post(`${D.api}/${doc.id}/duplicate`); go(`${D.href}/${r.id}`); };
    if ($('#del')) $('#del').onclick = async () => { if (await confirmBox(`Delete ${D.one.toLowerCase()} ${doc.number}?`, 'Delete', 'danger')) { await api.del(`${D.api}/${doc.id}`); go(D.href); } };
    if ($('#toWo')) $('#toWo').onclick = async () => { await save(true); const r = await api.post(`/api/quotes/${doc.id}/to-workorder`); toast('Work order created', 'ok'); go('#/workorders/' + r.id); };
    if ($('#toInv')) $('#toInv').onclick = async () => { await save(true); const r = await api.post(`/api/quotes/${doc.id}/to-invoice`); toast('Invoice created', 'ok'); go('#/invoices/' + r.id); };
    if ($('#sent')) $('#sent').onclick = async () => { await save(true); await api.post(`/api/invoices/${doc.id}/send`); router(); };
    if ($('#pay')) $('#pay').onclick = () => modal({ title: 'Register payment', body: `<form>${formHtml([{ name: 'amount', label: 'Amount', type: 'number', value: Math.round((doc.totals.gross - (doc.paid_amount || 0)) * 100) / 100 }, { name: 'date', label: 'Date', type: 'date', value: todayIso() }, { name: 'description', label: 'Description', value: 'Manual payment' }])}</form>`,
      buttons: [{ label: 'Cancel' }, { label: 'Register', cls: 'primary', onClick: async (c, m) => { await api.post(`/api/invoices/${doc.id}/payment`, readForm($('form', m))); c(); toast('Payment registered', 'ok'); router(); } }] });
    if (doc.id) attachmentsPanel($('#att'), type, doc.id, { kind: 'file' });
  });
}

// ---------- layouts & templates ----------
const PLACEHOLDERS = ['company_name', 'company_address', 'company_zip', 'company_city', 'company_phone', 'company_email', 'company_website', 'company_vat', 'company_coc', 'company_iban', 'company_bic', 'customer_name', 'customer_contact', 'customer_address', 'number', 'date', 'valid_until', 'due_date', 'total', 'subject', 'object_name'];
route(/^#\/templates$/, async () => {
  const el = page('Layouts & templates', canFinance() ? '<button class="btn" id="impT">📷 Import document</button><button class="btn primary" id="newT">+ New layout</button>' : '');
  const ts = await api.get('/api/templates');
  const grp = { quote: 'Quotations', invoice: 'Invoices', workorder: 'Work orders' };
  el.innerHTML = Object.entries(grp).map(([k, l]) => `<div class="panel"><h2>${l}</h2><table class="list"><tbody>${ts.filter((t) => t.doc_type === k).map((t) => `<tr class="click" onclick="go('#/templates/${t.id}')"><td><span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${esc(t.primary_color)}"></span></td><td><b>${esc(t.name)}</b></td><td>${t.is_default ? '<span class="badge accepted">default</span>' : ''}</td></tr>`).join('') || '<tr><td class="muted">No layouts</td></tr>'}</tbody></table></div>`).join('');
  if ($('#newT')) $('#newT').onclick = () => modal({ title: 'New layout', body: `<form>${formHtml([{ name: 'name', label: 'Name' }, { name: 'doc_type', label: 'For', type: 'select', empty: false, options: Object.entries(grp) }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Create', cls: 'primary', onClick: async (c, m) => { const d = readForm($('form', m)); const base = ts.find((t) => t.doc_type === d.doc_type && t.is_default) || {}; const { id: _x, is_default: _d, ...copy } = base; const r = await api.post('/api/templates', { ...copy, ...d }); c(); go('#/templates/' + r.id); } }] });
  // Import a blank/scanned document (letterhead) → a layout that prints quotations/invoices/work orders on top of it
  if ($('#impT')) $('#impT').onclick = () => modal({ title: 'Import document as layout', wide: false,
    body: `<p class="small muted">Upload a photo or scan of your letterhead or a blank company form (PNG or JPG). Documents of this layout print on top of it.</p>
      <form>${formHtml([{ name: 'name', label: 'Layout name' }, { name: 'doc_type', label: 'Use this layout for', type: 'select', empty: false, options: Object.entries(grp) }])}</form>
      <label class="f"><span>Document image *</span><input type="file" id="impTfile" accept="image/*"></label>`,
    buttons: [{ label: 'Cancel' }, { label: 'Import', cls: 'primary', onClick: async (c, m) => {
      const f = $('#impTfile', m).files[0]; if (!f) return toast('Choose an image of the document', 'error');
      const d = readForm($('form', m)); d.name = d.name || f.name.replace(/\.[^.]+$/, '') || 'Imported layout';
      try {
        const r = await api.post('/api/templates', d);
        const fd = new FormData(); fd.append('file', f);
        const up = await fetch(`/api/templates/${r.id}/background`, { method: 'POST', body: fd }).then((x) => x.json());
        if (!up.attachment_id) throw new Error(up.error || 'Upload failed');
        c(); go('#/templates/' + r.id);
      } catch (e) { fail(e); }
    } }] });
});
route(/^#\/templates\/(\d+)$/, async (id) => {
  const t = (await api.get('/api/templates')).find((x) => x.id == id);
  if (!t) throw new Error('Layout not found');
  const el = page(`Layout: ${esc(t.name)}`, `<button class="btn primary" id="save">💾 Save</button><button class="btn danger" id="del">Delete</button>`, '<a href="#/templates">Layouts</a>');
  const defs = [{ name: 'name', label: 'Layout name (internal)' }, ...(t.doc_type !== 'workorder' ? [{ name: 'doc_title', label: 'Document title printed on the document', placeholder: t.doc_type === 'invoice' ? 'Invoice' : 'Quotation' }] : []), { name: 'primary_color', label: 'Main colour', type: 'color' },
    { name: 'font_family', label: 'Font', type: 'select', empty: false, options: [['Helvetica, Arial, sans-serif', 'Helvetica / Arial'], ['"Segoe UI", Tahoma, sans-serif', 'Segoe UI'], ['Georgia, "Times New Roman", serif', 'Georgia (serif)'], ['Verdana, sans-serif', 'Verdana'], ['"Courier New", monospace', 'Courier']] },
    { name: 'font_size', label: 'Font size (pt)', type: 'number' }, { name: 'logo_position', label: 'Logo position', type: 'select', empty: false, options: [['left', 'Left'], ['right', 'Right'], ['center', 'Centred']] },
    { name: 'logo_width', label: 'Logo width (px)', type: 'number' }, { name: 'address_position', label: 'Customer address', type: 'select', empty: false, options: [['left', 'Left (window envelope)'], ['right', 'Right']] },
    { name: 'show_item_code', label: 'Show item codes', type: 'checkbox' }, { name: 'show_unit', label: 'Show unit column', type: 'checkbox' }, { name: 'show_vat_column', label: 'Show VAT column', type: 'checkbox' },
    { name: 'show_signature_block', label: 'Signature block for approval', type: 'checkbox' }, { name: 'is_default', label: 'Default layout', type: 'checkbox' },
    { name: 'header_html', label: 'Header (HTML)', type: 'textarea', wide: true, cls: 'code', rows: 6 }, { name: 'footer_html', label: 'Footer (HTML)', type: 'textarea', wide: true, cls: 'code', rows: 4 },
    ...(t.doc_type !== 'workorder' ? [{ name: 'intro_default', label: 'Default introduction text', type: 'textarea', wide: true }, { name: 'outro_default', label: 'Default closing text', type: 'textarea', wide: true }] : []),
    { name: 'custom_css', label: 'Extra CSS (advanced)', type: 'textarea', wide: true, cls: 'code' }];
  el.innerHTML = `<div class="tpl-editor"><div><form class="panel" id="tf"><div class="flex" style="margin-bottom:10px"><div id="logoPrev">${t.logo_attachment_id ? `<img src="/files/${t.logo_attachment_id}" style="max-height:50px;max-width:160px">` : '<span class="muted">No logo</span>'}</div><span class="grow"></span><button type="button" class="btn sm" id="logoBtn">Upload logo</button>${t.logo_attachment_id ? '<button type="button" class="btn sm danger" id="logoDel">Remove</button>' : ''}<input type="file" accept="image/*" id="logoIn" class="hidden"></div>
    <div class="flex" style="margin-bottom:10px"><div id="bgPrev">${t.background_attachment_id ? `<img src="/files/${t.background_attachment_id}" style="max-height:50px;max-width:160px;border:1px solid var(--line)"> <span class="small muted">background document</span>` : '<span class="muted">No background document</span>'}</div><span class="grow"></span><button type="button" class="btn sm" id="bgBtn">📷 Import document</button>${t.background_attachment_id ? '<button type="button" class="btn sm danger" id="bgDel">Remove</button>' : ''}<input type="file" accept="image/*" id="bgIn" class="hidden"></div>
    ${formHtml(defs, t)}<div class="ph-list small"><b>Placeholders</b> (click to insert):<br>${PLACEHOLDERS.map((p) => `<code data-ph="${p}">{{${p}}}</code>`).join('')}</div></form></div>
    <div><iframe id="pv"></iframe></div></div>`;
  let lastTa = $('[name=header_html]');
  $$('#tf textarea').forEach((ta) => ta.addEventListener('focus', () => (lastTa = ta)));
  $$('[data-ph]').forEach((c) => (c.onclick = () => { const s = lastTa.selectionStart; lastTa.value = lastTa.value.slice(0, s) + `{{${c.dataset.ph}}}` + lastTa.value.slice(lastTa.selectionEnd); lastTa.focus(); preview(); }));
  const data = () => ({ ...readForm($('#tf')), doc_type: t.doc_type, logo_attachment_id: t.logo_attachment_id, background_attachment_id: t.background_attachment_id });
  const preview = debounce(async () => { if (!$('#tf') || !$('#pv')) return; /* page was left */ const r = await fetch('/print/template-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data()) }); { const html = await r.text(); if ($('#pv')) $('#pv').srcdoc = html; } }, 400);
  $('#tf').oninput = preview; $('#tf').onchange = preview; preview();
  $('#logoBtn').onclick = () => $('#logoIn').click();
  $('#logoIn').onchange = async () => {
    const fd = new FormData(); fd.append('files', $('#logoIn').files[0]); fd.append('kind', 'file');
    const r = await api('POST', `/api/attachments/template/${t.id}`, fd);
    t.logo_attachment_id = r.ids[0]; await api.put('/api/templates/' + t.id, { logo_attachment_id: t.logo_attachment_id });
    $('#logoPrev').innerHTML = `<img src="/files/${t.logo_attachment_id}" style="max-height:50px;max-width:160px">`; preview();
  };
  if ($('#logoDel')) $('#logoDel').onclick = async () => { t.logo_attachment_id = null; await api.put('/api/templates/' + t.id, { logo_attachment_id: null }); router(); };
  $('#bgBtn').onclick = () => $('#bgIn').click();
  $('#bgIn').onchange = async () => {
    const f = $('#bgIn').files[0]; if (!f) return;
    try { const fd = new FormData(); fd.append('file', f); const up = await fetch(`/api/templates/${t.id}/background`, { method: 'POST', body: fd }).then((x) => x.json()); if (!up.attachment_id) throw new Error(up.error || 'Upload failed'); t.background_attachment_id = up.attachment_id; router(); } catch (e) { fail(e); }
  };
  if ($('#bgDel')) $('#bgDel').onclick = async () => { await api.del(`/api/templates/${t.id}/background`); t.background_attachment_id = null; router(); };
  $('#save').onclick = async () => { await api.put('/api/templates/' + t.id, data()); toast('Layout saved', 'ok'); };
  $('#del').onclick = async () => { if (await confirmBox('Delete this layout?', 'Delete', 'danger')) { await api.del('/api/templates/' + t.id); go('#/templates'); } };
});

// ---------- bank ----------
route(/^#\/bank$/, async () => {
  const el = page('Bank', '<button class="btn" id="rematch">↻ Re-run automatic matching</button>');
  el.innerHTML = `<div class="panel" id="portalCard"></div>
    <div class="grid2"><div class="panel"><h2>Import bank statement</h2>
      <div class="dropzone" id="bdz">🏦 <b>Drop a bank statement here</b> or click to choose<br><span class="small">CAMT.053 (XML), MT940 (.sta/.940) or CSV — export it from your online banking (ING, Rabobank, ABN AMRO, Knab, bunq, …)</span><input type="file" id="bin" class="hidden" accept=".xml,.sta,.940,.mt940,.csv,.txt"></div>
      <p class="small muted">Incoming payments are matched automatically to open invoices by invoice number in the description, by customer IBAN + amount, or by a unique amount. Duplicates are skipped.</p><div id="bres"></div></div>
    <div class="panel"><h2>SEPA direct debit batch</h2><p class="small muted">Select open invoices of customers with a SEPA mandate and download a pain.008 file to upload in your online banking.</p>
      <div id="ddl" style="max-height:220px;overflow:auto"></div><div class="flex" style="margin-top:10px"><label>Collection date <input type="date" id="ddd" value="${isoDate(addDays(new Date(), 5))}" style="width:auto"></label><span class="grow"></span><button class="btn primary" id="ddx">Download SEPA file</button></div></div></div>
    <div class="panel flush"><div class="panel-head" style="padding:12px 14px 0"><h2>Transactions</h2><div class="actions"><button class="btn sm primary" data-f="unmatched">Unmatched</button><button class="btn sm" data-f="all">All</button></div></div><table class="list"><thead><tr><th>Date</th><th class="r">Amount</th><th>Counterparty</th><th>Description</th><th>Invoice</th></tr></thead><tbody id="btb"></tbody></table></div>`;
  let filter = 'unmatched', open = [];
  const load = async () => {
    open = await api.get('/api/bank/open-invoices');
    const txs = await api.get('/api/bank/transactions?filter=' + filter);
    $('#btb').innerHTML = txs.map((t) => `<tr><td class="nowrap">${fmt.date(t.booking_date)}</td><td class="r nowrap" style="color:${t.amount < 0 ? 'var(--bad)' : 'var(--ok)'}">${fmt.money(t.amount)}</td><td>${esc(t.counterparty_name)}<div class="small muted">${esc(t.counterparty_iban)}</div></td><td class="small">${esc(t.description)}</td>
      <td class="nowrap">${t.invoice_id ? `<a href="#/invoices/${t.invoice_id}">${esc(t.invoice_number)}</a> <span class="badge">${esc(t.match_type)}</span> <button class="btn sm" data-un="${t.id}">✕</button>` : t.amount > 0 ? `<select data-m="${t.id}" style="width:220px"><option value="">— match to invoice —</option>${open.map((i) => `<option value="${i.id}">${esc(i.number)} · ${esc(i.customer_name)} · ${fmt.money(i.open_amount)}</option>`).join('')}</select>` : '<span class="muted">outgoing</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No transactions</td></tr>';
    $$('[data-m]').forEach((s) => (s.onchange = async () => { if (s.value) { await api.post(`/api/bank/transactions/${s.dataset.m}/match`, { invoice_id: Number(s.value) }); toast('Matched', 'ok'); load(); } }));
    $$('[data-un]').forEach((b) => (b.onclick = async () => { await api.post(`/api/bank/transactions/${b.dataset.un}/match`, { invoice_id: null }); load(); }));
    const dd = open.filter((i) => i.mandate_id);
    $('#ddl').innerHTML = dd.length ? dd.map((i) => `<label class="check" style="display:flex;margin:4px 0"><input type="checkbox" value="${i.id}" ${i.payment_method === 'direct_debit' ? 'checked' : ''}> ${esc(i.number)} · ${esc(i.customer_name)} · ${fmt.money(i.open_amount)}</label>`).join('') : '<div class="muted">No open invoices for customers with a mandate.</div>';
  };
  const dz = $('#bdz'), inp = $('#bin');
  const doImport = async (file) => {
    const fd = new FormData(); fd.append('file', file);
    const r = await api('POST', '/api/bank/import', fd);
    $('#bres').innerHTML = `<div class="panel" style="border-color:var(--ok);margin:10px 0 0"><b>${esc(file.name)}</b>: ${r.found} transactions found, ${r.imported} imported, ${r.duplicates} duplicates skipped, <b>${r.matched} matched to invoices</b>.</div>`;
    load();
  };
  dz.onclick = () => inp.click(); inp.onchange = () => doImport(inp.files[0]).catch(fail);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files[0]) doImport(e.dataTransfer.files[0]).catch(fail); };
  $$('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f; $$('[data-f]').forEach((x) => x.classList.toggle('primary', x === b)); load(); }));
  // Bank portal: open the bank's own secure login page in a new tab (no credentials stored here)
  const loadPortal = async () => {
    const p = await api.get('/api/bank/portal');
    const card = $('#portalCard');
    card.innerHTML = `<div class="panel-head"><h2>🏦 ${tr('Bank portal')}</h2><div class="actions"><button class="btn sm" id="pCfg">⚙ ${tr('Set bank')}</button></div></div>
      <div class="flex" style="align-items:center;gap:12px;flex-wrap:wrap">
        ${p.url ? `<button class="btn primary" id="pOpen">🔐 ${tr('Sign in to')} ${esc(p.name || tr('your bank'))}</button><span class="small muted">${tr('Opens your bank’s own secure website in a new tab. FieldPlan never sees your bank login.')}</span>`
          : `<span class="muted">${tr('No bank portal set yet. Add a link to your online banking to sign in straight from here.')}</span><button class="btn primary" id="pCfg2">${tr('Set up bank portal')}</button>`}</div>`;
    if (p.url) $('#pOpen').onclick = () => window.open(p.url, '_blank', 'noopener');
    const cfg = () => bankPortalDialog(p, loadPortal);
    $('#pCfg') && ($('#pCfg').onclick = cfg); $('#pCfg2') && ($('#pCfg2').onclick = cfg);
  };
  loadPortal();
  $('#rematch').onclick = async () => { const r = await api.post('/api/bank/rematch'); toast(`${r.matched} payment(s) matched`, 'ok'); load(); };
  $('#ddx').onclick = async () => {
    const ids = $$('#ddl input:checked').map((c) => Number(c.value));
    try {
      const res = await api('POST', '/api/bank/sepa-dd', { invoice_ids: ids, collection_date: $('#ddd').value }, { raw: true });
      const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = `sepa-direct-debit-${todayIso()}.xml`; a.click(); toast('SEPA file downloaded', 'ok'); load();
    } catch (e) { fail(e); }
  };
  load();
});

// Configure the online-banking portal link (preset banks or a custom https URL). No credentials are stored.
function bankPortalDialog(p, reload) {
  const opts = p.presets.map((b) => `<option value="${esc(b.url)}" ${b.name === p.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
  const m = modal({
    title: tr('Bank portal'), wide: true,
    body: `<p class="muted small">${tr('Pick your bank or paste the web address of your online banking. The button opens the bank’s own secure login page in a new tab — you sign in there. FieldPlan does not store or see your bank username or password.')}</p>
      <label class="f"><span>${tr('Bank')}</span><select id="bpSel"><option value="">— ${tr('choose a bank')} —</option>${opts}<option value="__custom__" ${p.url && !p.presets.some((b) => b.url === p.url) ? 'selected' : ''}>${tr('Other / custom…')}</option></select></label>
      <label class="f"><span>${tr('Login web address')}</span><input id="bpUrl" value="${esc(p.url)}" placeholder="https://..."></label>
      <label class="f"><span>${tr('Name shown on the button')}</span><input id="bpName" value="${esc(p.name)}" placeholder="${tr('e.g. ING business')}"></label>`,
    buttons: [{ label: tr('Cancel') }, { label: tr('Save'), cls: 'primary', onClick: async (close, el) => {
      const r = await api.put('/api/bank/portal', { url: $('#bpUrl', el).value, name: $('#bpName', el).value });
      close(); toast(tr('Saved'), 'ok'); reload && reload(); return r;
    } }]
  });
  const sel = $('#bpSel', m.el);
  sel.onchange = () => {
    if (sel.value === '__custom__') { $('#bpUrl', m.el).value = ''; $('#bpUrl', m.el).focus(); return; }
    if (sel.value) { $('#bpUrl', m.el).value = sel.value; const o = sel.options[sel.selectedIndex]; if (!$('#bpName', m.el).value) $('#bpName', m.el).value = o.textContent.trim(); }
  };
}
