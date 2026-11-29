/* FieldPlan — new customer forms: design your own form, send it (email with a unique key, or a link),
   and see what came back. Answers are processed automatically into a customer (and work location). */
'use strict';
const CF_TYPES = [['text', 'Text'], ['textarea', 'Long text'], ['email', 'Email'], ['tel', 'Phone'], ['date', 'Date'], ['number', 'Number'], ['select', 'Choice list'], ['checkbox', 'Yes / no']];
const CF_STATUS = { sent: ['Sent — waiting', 'sent'], review: ['Check needed', 'in_progress'], processed: ['Processed', 'accepted'], received: ['Received', 'planned'], failed: ['Failed', 'rejected'] };

route(/^#\/customer-forms$/, async () => {
  const el = page('Customer forms', '<button class="btn" id="cfCheck">↻ Check mailboxes</button><button class="btn primary" id="cfSend">📨 Send a form</button>');
  let tab = 'received', data = null;
  el.innerHTML = '<div class="tabs" id="cfT"></div><div id="cfC"></div>';
  const show = async () => {
    const c = $('#cfC');
    if (tab === 'received') {
      const rows = await api.get('/api/customer-forms/requests/list');
      c.innerHTML = `<div class="panel"><p class="small muted">Send a new (or existing) customer a form by email. The customer fills it in online or simply replies to the email. The reply is recognised by its key (FP-…) and a customer with work location is created automatically. Answers that miss required fields wait here for a check.</p>
        <div class="dropzone" id="cfDz">📥 <b>No mailbox linked? Drop the customer's reply (.eml from Outlook) here</b><input type="file" class="hidden" id="cfIn" accept=".eml,message/rfc822"></div></div>
        <div class="panel flush">${rows.length ? `<table class="list"><thead><tr><th>Sent</th><th>To</th><th>Form</th><th>Status</th><th>Customer</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td class="nowrap small">${fmt.dt(r.sent_at)}<div class="code small muted">FP-${esc(r.key)}</div></td>
          <td><b>${esc(r.name || '')}</b><div class="small muted">${esc(r.email || '')}</div></td><td>${esc(r.form_name)}</td>
          <td><span class="badge ${CF_STATUS[r.status]?.[1] || ''}">${esc(CF_STATUS[r.status]?.[0] || r.status)}</span>${r.received_at ? `<div class="small muted">${r.source === 'web' ? 'online' : r.source === 'email' ? 'by email' : ''} ${fmt.dt(r.received_at)}</div>` : ''}${r.missing.length && r.status === 'review' ? `<div class="small" style="color:var(--bad)">Missing: ${r.missing.map(esc).join(', ')}</div>` : ''}</td>
          <td>${r.created_customer_id ? `<a href="#/customers/${r.created_customer_id}">${esc(r.customer_name)}</a>` : ''}</td>
          <td class="nowrap">${r.status === 'review' || r.status === 'received' ? `<button class="btn sm primary" data-rev="${r.id}">Check & process</button>` : ''}${r.status !== 'processed' ? ` <button class="btn sm" data-del="${r.id}" title="Remove">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No forms sent yet</div>'}</div>`;
      $$('[data-rev]', c).forEach((b) => (b.onclick = () => reviewRequest(rows.find((r) => r.id == b.dataset.rev), show)));
      $$('[data-del]', c).forEach((b) => (b.onclick = async () => { if (await confirmBox('Remove this form request? A reply that still arrives will then not be recognised.', 'Remove', 'danger')) { await api.del('/api/customer-forms/requests/' + b.dataset.del); show(); } }));
      const dz = $('#cfDz'), inp = $('#cfIn');
      const up = (f) => uploadEml(f).then((r) => { if (r) { toast(r.handled_as?.includes('processed') ? 'Form processed — customer created / updated' : 'Form received — please check it', 'ok'); show(); } });
      dz.onclick = () => inp.click(); inp.onchange = () => inp.files[0] && up(inp.files[0]);
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
      dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files[0]) up(e.dataTransfer.files[0]); };
    } else {
      data = await api.get('/api/customer-forms');
      c.innerHTML = `<div class="flex" style="margin-bottom:10px"><span class="grow small muted">Make one or more forms (e.g. "Private customer", "Business customer", "Maintenance contract") with exactly the questions that matter for your business.</span><button class="btn primary" id="cfNew">+ New form</button></div>
        ${data.forms.map((f) => `<div class="panel"><div class="panel-head"><h2>${esc(f.name)} ${f.active ? '' : '<span class="badge">inactive</span>'}</h2><div class="actions"><button class="btn sm" data-edit="${f.id}">Edit</button></div></div>
          <div class="small muted">${f.fields.length} fields · ${f.fields.filter((x) => x.required).length} required${f.create_object ? ' · creates a work location' : ''}</div>
          <div class="small" style="margin-top:6px">${f.fields.map((x) => `${esc(x.label)}${x.required ? '*' : ''}`).join(' · ')}</div></div>`).join('')}`;
      $('#cfNew').onclick = () => formDesigner({ name: '', intro: '', thanks: '', create_object: 1, active: 1, fields: [{ key: 'name', label: 'Name / company name', type: 'text', required: true, maps_to: 'customer.name' }, { key: 'email', label: 'Email', type: 'email', required: true, maps_to: 'customer.email' }] }, data.targets, show);
      $$('[data-edit]', c).forEach((b) => (b.onclick = () => formDesigner(data.forms.find((f) => f.id == b.dataset.edit), data.targets, show)));
    }
  };
  tabs($('#cfT'), [['received', 'Sent & received'], ['forms', 'Forms']], tab, (k) => { tab = k; show(); });
  show();
  $('#cfSend').onclick = () => sendCustomerForm({ onSent: () => { tab = 'received'; show(); } });
  $('#cfCheck').onclick = async () => { const r = await api.post('/api/mail/check').catch(fail); if (r) { toast(r.accounts.length ? 'Mailboxes checked' : 'No mailbox with "read replies" switched on (My account / Settings → Email)', r.accounts.length ? 'ok' : 'error'); show(); } };
});

function formDesigner(f, targets, after) {
  let fields = (f.fields || []).map((x) => ({ ...x }));
  const m = modal({ title: f.id ? `Form — ${f.name}` : 'New customer form', wide: true, body: '<div id="fdB"></div>',
    buttons: [...(f.id && f.active ? [{ label: 'Deactivate', cls: 'danger', onClick: async (c) => { await api.del('/api/customer-forms/' + f.id); c(); after(); } }] : []), { label: 'Cancel' },
      { label: 'Save form', cls: 'primary', onClick: async (c, el) => { collect(el); const d = { ...readForm($('#fdHead', el)), fields }; if (f.id) await api.put('/api/customer-forms/' + f.id, d); else await api.post('/api/customer-forms', d); c(); toast('Form saved', 'ok'); after(); } }] });
  const collect = (el) => {
    fields = $$('.fd-row', el).map((r) => ({ key: r.dataset.key, label: $('[data-k=label]', r).value, type: $('[data-k=type]', r).value, maps_to: $('[data-k=maps_to]', r).value, required: $('[data-k=required]', r).checked, options: $('[data-k=options]', r)?.value || '', help: $('[data-k=help]', r).value }));
    const head = readForm($('#fdHead', el)); Object.assign(f, head);
  };
  const draw = () => {
    $('#fdB', m.el).innerHTML = `<form id="fdHead">${formHtml([{ name: 'name', label: 'Name of the form *', required: true }, { name: 'active', label: 'Active', type: 'checkbox' },
      { name: 'intro', label: 'Introduction (shown above the online form)', type: 'textarea', wide: true, rows: 2 }, { name: 'thanks', label: 'Thank-you text after sending', wide: true },
      { name: 'create_object', label: 'Also create a work location (object) for a new customer', type: 'checkbox', wide: true }], f)}</form>
      <h3>Fields</h3><p class="small muted">"Goes to" decides where the answer is stored. One field must go to <b>Customer: name</b>. Questions without a place of their own go to the customer notes. Field names must be unique — email replies are read by field name.</p>
      <table class="list fd"><thead><tr><th></th><th>Question / field name</th><th>Type</th><th>Goes to</th><th>Required</th><th>Choices / help text</th><th></th></tr></thead><tbody>
      ${fields.map((x, i) => `<tr class="fd-row" data-key="${esc(x.key)}"><td class="nowrap"><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button type="button" class="btn sm" data-down="${i}" ${i < fields.length - 1 ? '' : 'disabled'}>↓</button></td>
        <td><input data-k="label" value="${esc(x.label)}"></td><td><select data-k="type">${CF_TYPES.map(([v, l]) => `<option value="${v}" ${x.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><select data-k="maps_to">${Object.entries(targets).map(([v, l]) => `<option value="${v}" ${x.maps_to === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
        <td style="text-align:center"><input type="checkbox" data-k="required" ${x.required ? 'checked' : ''}></td>
        <td>${x.type === 'select' ? `<input data-k="options" placeholder="choice 1, choice 2, …" value="${esc(x.options || '')}">` : ''}<input data-k="help" placeholder="help text (optional)" value="${esc(x.help || '')}"></td>
        <td><button type="button" class="btn sm danger" data-rm="${i}">✕</button></td></tr>`).join('')}</tbody></table>
      <div class="flex" style="margin-top:8px"><button type="button" class="btn" id="fdAdd">+ Add field</button><select id="fdQuick" style="max-width:280px"><option value="">+ Add a standard field…</option>${Object.entries(targets).filter(([v]) => !fields.some((x) => x.maps_to === v) || v === 'notes').map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></div>`;
    const el = m.el;
    $$('[data-k=type]', el).forEach((s) => (s.onchange = () => { collect(el); draw(); }));
    $$('[data-up]', el).forEach((b) => (b.onclick = () => { collect(el); const i = +b.dataset.up; [fields[i - 1], fields[i]] = [fields[i], fields[i - 1]]; draw(); }));
    $$('[data-down]', el).forEach((b) => (b.onclick = () => { collect(el); const i = +b.dataset.down; [fields[i + 1], fields[i]] = [fields[i], fields[i + 1]]; draw(); }));
    $$('[data-rm]', el).forEach((b) => (b.onclick = () => { collect(el); fields.splice(+b.dataset.rm, 1); draw(); }));
    $('#fdAdd', el).onclick = () => { collect(el); fields.push({ key: 'f' + Date.now().toString(36), label: '', type: 'text', maps_to: 'notes', required: false }); draw(); $$('.fd-row [data-k=label]', el).pop()?.focus(); };
    $('#fdQuick', el).onchange = (e) => { if (!e.target.value) return; collect(el); const v = e.target.value; const lbl = targets[v].replace(/^[^:]+:\s*/, ''); fields.push({ key: v.replace(/\W/g, '_') + '_' + fields.length, label: lbl.charAt(0).toUpperCase() + lbl.slice(1), type: /email/.test(v) ? 'email' : /phone/.test(v) ? 'tel' : /access|notes/.test(v) ? 'textarea' : 'text', maps_to: v, required: false }); draw(); };
  };
  draw();
}

async function sendCustomerForm({ customer, onSent } = {}) {
  const { forms } = await api.get('/api/customer-forms');
  const active = forms.filter((f) => f.active);
  if (!active.length) return toast('Make a form first (tab Forms)', 'error');
  const st = await api.get('/api/mail/status');
  const m = modal({ title: '📨 Send a customer form', wide: true,
    body: `<form id="sfF">${formHtml([{ name: 'form_id', label: 'Form *', type: 'select', empty: false, required: true, options: active.map((f) => [f.id, f.name]) },
      { name: 'name', label: 'Name of the customer', value: customer?.contact || customer?.name || '' }, { name: 'email', label: 'Email address *', type: 'email', required: true, value: customer?.email || '' },
      { name: 'subject', label: 'Subject', wide: true }, { name: 'body', label: 'Message', type: 'textarea', wide: true, rows: 9 }])}</form>
      <div class="small muted" style="margin:6px 0">Under the message the form fields are added, so the customer can also just reply by email. The subject gets the key <span class="code">[FP-…]</span>; replies are recognised automatically.</div>
      <pre class="small" id="sfBlock" style="background:var(--bg);padding:8px;border-radius:6px;max-height:160px;overflow:auto"></pre>
      ${st.can_send ? '' : '<div class="internal">No email account is linked yet (My account or Settings → Email). You can still create a link to send yourself (WhatsApp, text message).</div>'}`,
    buttons: [{ label: 'Cancel' }, { label: '🔗 Create link only', onClick: async (c, el) => { const d = readForm($('#sfF', el)); const r = await api.post(`/api/customer-forms/${d.form_id}/link`, { ...d, customer_id: customer?.id }); c(); await copyText(r.link, 'Form link copied'); modal({ title: 'Form link', body: `<p>Send this link to the customer:</p><p class="code notr" style="word-break:break-all">${esc(r.link)}</p>`, buttons: [{ label: 'Close' }] }); onSent?.(); } },
      ...(st.can_send ? [{ label: 'Send', cls: 'primary', onClick: async (c, el) => { const d = readForm($('#sfF', el)); toast('Sending…'); await api.post(`/api/customer-forms/${d.form_id}/send`, { ...d, customer_id: customer?.id }); c(); toast('Form sent', 'ok'); onSent?.(); } }] : [])] });
  const fill = async () => {
    const f = $('#sfF', m.el); const id = $('[name=form_id]', f).value;
    const r = await api.get(`/api/customer-forms/${id}/compose?name=${encodeURIComponent($('[name=name]', f).value)}`);
    $('[name=subject]', f).value = r.subject; $('[name=body]', f).value = r.body; $('#sfBlock', m.el).textContent = r.block_preview;
  };
  $('[name=form_id]', m.el).onchange = fill;
  $('[name=name]', m.el).addEventListener('change', fill);
  fill();
}

function reviewRequest(r, after) {
  api.get('/api/customer-forms').then(({ forms }) => {
    const f = forms.find((x) => x.id === r.form_id);
    if (!f) return toast('The form no longer exists', 'error');
    modal({ title: `Check form FP-${r.key}`, wide: true,
      body: `<p class="small muted">${r.missing.length ? `Missing: <b>${r.missing.map(esc).join(', ')}</b>. Fill in what you know (e.g. after calling the customer) and process it.` : 'Check the answers and process them.'}</p>
        <form id="rvF">${formHtml(f.fields.map((x) => ({ name: x.key, label: x.label + (x.required ? ' *' : ''), type: x.type === 'textarea' ? 'textarea' : x.type === 'checkbox' ? 'text' : 'text', wide: x.type === 'textarea', value: r.answers[x.key] || '' })))}</form>`,
      buttons: [{ label: 'Cancel' }, { label: 'Process → create customer', cls: 'primary', onClick: async (c, el) => { const res = await api.post(`/api/customer-forms/requests/${r.id}/process`, { answers: readForm($('#rvF', el)) }); c(); toast(res.created ? 'Customer created' : 'Customer updated', 'ok'); after(); if (res.customer_id) go('#/customers/' + res.customer_id); } }] });
  });
}

// "Send customer form" on a customer page
new MutationObserver(() => {
  if (!ME || !can('customer_forms')) return;
  const m = location.hash.match(/^#\/customers\/(\d+)/); if (!m) return;
  const actions = $('#main .page-head .actions');
  if (!actions || actions.querySelector('[data-cform]')) return;
  const b = document.createElement('button'); b.className = 'btn'; b.dataset.cform = '1'; b.textContent = '📨 Customer form';
  b.title = 'Ask the customer to complete or update their details';
  b.onclick = async () => sendCustomerForm({ customer: await api.get('/api/customers/' + m[1]) });
  actions.prepend(b);
}).observe(document.documentElement, { childList: true, subtree: true });
