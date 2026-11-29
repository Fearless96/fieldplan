/* FieldPlan — overdue payments: automatic popup in Payment holds ("how do you want to continue?")
   and reminder letters (drafted automatically, checked by a person, then printed or emailed) */
'use strict';
const LETTER_LEVEL = { 1: 'Payment reminder', 2: 'Second reminder', 3: 'Final notice' };
const DECISION_LABEL = { reminder: 'Reminder emailed', letter: 'Letter', hold: 'Customer put on hold', arrangement: 'Payment arrangement', collection: 'Handed over for collection', later: 'Postponed' };

// ---------- the popup ----------
let overduePopupShown = false;
async function overduePopup(force = false) {
  if (!can('customers.hold', 'letters') || document.querySelector('.overdue-pop')) return;
  const r = await api.get('/api/overdue/attention').catch(() => null);
  if (!r) return;
  updateOverdueButton(r.items.length);
  if (!r.items.length) { if (force) toast('No overdue payments waiting for a decision', 'ok'); return; }
  let i = 0;
  let items = r.items;
  const m = modal({ title: '⚠ Payment overdue', wide: true, body: '<div class="overdue-pop" id="odp"></div>' });
  const next = () => { i++; if (i >= items.length) { m.close(); toast('All overdue payments handled', 'ok'); updateOverdueButton(0); reloadHolds(); } else draw(); };
  const decide = async (decision, extra = {}) => {
    await api.post(`/api/overdue/${items[i].invoice_id}/decision`, { decision, ...extra });
    if (extra.all_of_customer) { const cid = items[i].customer.id; items = items.filter((y, j) => j <= i || y.customer.id !== cid); }
    next();
  };
  const draw = () => {
    const x = items[i], cu = x.customer || {};
    $('#odp', m.el).innerHTML = `<div class="flex" style="justify-content:space-between"><span class="small muted">${i + 1} of ${items.length}</span>${items.length > 1 ? '<button class="btn sm" data-skip>Skip for now →</button>' : ''}</div>
      <div class="overdue-head"><div class="overdue-days">${x.days_overdue}<small>days overdue</small></div>
        <div><h3 style="margin:0">This payment is overdue</h3><div>Invoice <a href="#/invoices/${x.invoice_id}" data-close><b>${esc(x.number)}</b></a> of <a href="#/customers/${cu.id}" data-close><b>${esc(cu.name)}</b></a></div>
        <div class="small muted"><span>Due date</span> ${fmt.date(x.due_date)} · <span>Open amount</span> <b>${fmt.money(x.open_amount)}</b>${x.dunning_level ? ` · already sent: ${esc(LETTER_LEVEL[x.dunning_level])}` : ''}</div>
        ${x.other_overdue.length ? `<div class="small" style="margin-top:4px">Also overdue: ${x.other_overdue.map((o) => `${esc(o.number)} (${fmt.money(o.open_amount)}, ${o.days_overdue} d)`).join(', ')}</div>` : ''}
        ${cu.on_hold ? `<div class="small" style="color:var(--bad)">⛔ Customer is already on payment hold${cu.hold_reason ? ': ' + esc(cu.hold_reason) : ''}</div>` : ''}
        <div class="small muted">${cu.phone ? '☎ ' + esc(cu.phone) + ' · ' : ''}${cu.email ? '✉ ' + esc(cu.email) : 'no email address known'}</div></div></div>
      ${x.history.length || x.letters.length ? `<div class="small" style="margin:8px 0">History: ${[...x.history.map((h) => `${fmt.date(h.created_at)} ${esc(DECISION_LABEL[h.decision] || h.decision)}${h.note ? ' (' + esc(h.note) + ')' : ''}`), ...x.letters.map((l) => `${esc(l.title)} — ${l.status === 'draft' ? 'draft waiting' : 'sent ' + fmt.date(l.sent_at)}`)].join(' · ')}</div>` : ''}
      <h3>How do you want to continue?</h3>
      <div class="overdue-actions">
        ${can('email.send') ? `<button class="od-act" data-a="reminder"><b>✉ Send a payment reminder</b><span>Email to the customer with the open amount (you can check the text first)</span></button>` : ''}
        ${can('letters') ? `<button class="od-act" data-a="letter"><b>📄 Draft a letter</b><span>${esc(LETTER_LEVEL[x.suggested_level])} with all overdue invoices — print or email it after checking</span></button>` : ''}
        ${can('customers.hold') && !cu.on_hold ? `<button class="od-act" data-a="hold"><b>⛔ Put the customer on payment hold</b><span>No new work or planning until paid</span></button>` : ''}
        <button class="od-act" data-a="arrangement"><b>🤝 Payment arrangement made</b><span>Ask again if not paid by the agreed date</span></button>
        <button class="od-act" data-a="collection"><b>⚖ Handed over for collection</b><span>Stop reminders; the claim is with a collection agency</span></button>
        <button class="od-act" data-a="later"><b>⏰ Remind me in 7 days</b><span>Decide later</span></button>
      </div>`;
    $$('[data-close]', m.el).forEach((a) => (a.onclick = () => m.close()));
    if ($('[data-skip]', m.el)) $('[data-skip]', m.el).onclick = next;
    $$('.od-act', m.el).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.a;
      try {
        if (a === 'reminder') return composeMail({ kind: 'reminder', entity_type: 'invoice', entity_id: x.invoice_id, onSent: () => next() }); // recorded by the server once sent
        if (a === 'letter') { await api.post('/api/letters', { customer_id: cu.id, level: x.suggested_level }); toast('Letter drafted — check and send it under Payment letters', 'ok'); return decide('letter', { note: 'letter drafted', all_of_customer: true }); }
        if (a === 'hold') { await api.post(`/api/customers/${cu.id}/hold`, { on_hold: 1, reason: `Invoice ${x.number} is ${x.days_overdue} days overdue` }); return decide('hold', { all_of_customer: true }); }
        if (a === 'arrangement') return arrangementDialog((d) => decide('arrangement', d));
        if (a === 'collection') { const note = prompt('Collection agency / reference (optional):', ''); if (note === null) return; return decide('collection', { note, all_of_customer: true }); }
        if (a === 'later') return decide('later', { days: 7 });
      } catch (e) { fail(e); }
    }));
  };
  draw();
}
function arrangementDialog(done) {
  const d = new Date(); d.setDate(d.getDate() + 30);
  modal({ title: 'Payment arrangement', body: `<form id="arF">${formHtml([{ name: 'snooze_until', label: 'Paid in full by *', type: 'date', required: true, value: isoDate(d) }, { name: 'note', label: 'What was agreed', type: 'textarea', wide: true, placeholder: 'e.g. 3 monthly instalments of € 250' }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, el) => { const v = readForm($('#arF', el)); await done(v); c(); } }] });
}
function updateOverdueButton(n) { const b = $('#odBtn'); if (b) { b.textContent = n ? `⚠ Overdue payments (${n})` : '⚠ Overdue payments'; b.classList.toggle('orange', !!n); } }
let reloadHolds = () => {};
// shows up automatically when Payment holds is opened
new MutationObserver(() => {
  if (!ME || location.hash !== '#/holds') { if (location.hash !== '#/holds') overduePopupShown = false; return; }
  const actions = $('#main .page-head .actions');
  if (!actions || $('#odBtn')) return;
  const b = document.createElement('button'); b.className = 'btn'; b.id = 'odBtn'; b.textContent = '⚠ Overdue payments';
  b.onclick = () => overduePopup(true);
  actions.prepend(b);
  if (can('letters')) { const l = document.createElement('a'); l.className = 'btn'; l.href = '#/letters'; l.textContent = '📄 Payment letters'; actions.prepend(l); }
  reloadHolds = () => { const r = $('#rerun'); if (r && location.hash === '#/holds') r.click(); };
  if (!overduePopupShown) { overduePopupShown = true; setTimeout(() => overduePopup(false), 400); }
}).observe(document.documentElement, { childList: true, subtree: true });

// ---------- letters ----------
route(/^#\/letters(?:\?(.*))?$/, async (query) => {
  const el = page('Payment letters', `<button class="btn" id="ltRun">↻ Draft letters now</button><button class="btn primary" id="ltNew">+ New letter</button>`, '<a href="#/holds">Payment holds</a> / letters');
  let filter = '';
  const load = async () => {
    const rows = await api.get('/api/letters' + (filter ? '?status=' + filter : ''));
    const drafts = rows.filter((r) => r.status === 'draft').length;
    $('#ltC').innerHTML = `${drafts ? `<div class="internal" style="margin-bottom:10px">📄 <b>${drafts} letter${drafts > 1 ? 's' : ''} waiting</b> to be checked. Open a letter, check the text, then print it (post) or email it.</div>` : ''}
      <div class="panel flush">${rows.length ? `<table class="list"><thead><tr><th>Number</th><th>Customer</th><th>Letter</th><th class="r">Open amount</th><th>Date</th><th>Status</th></tr></thead><tbody>${rows.map((l) => `<tr class="click" data-id="${l.id}"><td>${esc(l.number)}</td><td><b>${esc(l.customer_name)}</b></td><td>${esc(l.title)} <span class="badge">${l.level}</span>${l.auto ? ' <span class="small muted">automatic</span>' : ''}</td><td class="r">${fmt.money(l.total_open)}</td><td>${fmt.date(l.letter_date)}</td><td>${l.status === 'draft' ? '<span class="badge in_progress">draft — check</span>' : l.status === 'sent' ? `<span class="badge accepted">${l.sent_via === 'email' ? 'emailed' : 'posted'}</span> <span class="small muted">${fmt.date(l.sent_at)}</span>` : `<span class="badge">${esc(l.status)}</span>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No letters. Letters are drafted automatically when invoices are overdue (see Settings → Payment reminders).</div>'}</div>`;
    $$('#ltC tr[data-id]').forEach((tr) => (tr.onclick = () => letterEditor(Number(tr.dataset.id), load)));
  };
  el.innerHTML = `<div class="toolbar"><select id="ltF" style="max-width:220px"><option value="">Drafts & sent</option><option value="draft">Only drafts</option><option value="sent">Only sent</option><option value="cancelled">Cancelled</option></select></div><div id="ltC"></div>`;
  $('#ltF').onchange = (e) => { filter = e.target.value; load(); };
  $('#ltRun').onclick = async () => { const r = await api.post('/api/letters/run').catch(fail); if (r) { toast(r.created ? `${r.created} letter(s) drafted` : 'No new letters needed', 'ok'); load(); } };
  $('#ltNew').onclick = async () => {
    const holds = await api.get('/api/holds');
    const cands = [...holds.candidates, ...holds.on_hold.filter((c) => c.overdue)];
    if (!cands.length) return toast('No customers with overdue invoices', 'ok');
    modal({ title: 'New letter', body: `<form id="nlF">${formHtml([{ name: 'customer_id', label: 'Customer (with overdue invoices) *', type: 'select', required: true, options: cands.map((c) => [c.id, `${c.name} — ${fmt.money(c.overdue.amount)}, ${c.overdue.max_days} days`]) },
      { name: 'level', label: 'Kind of letter', type: 'select', empty: 'Automatic (by days overdue)', options: Object.entries(LETTER_LEVEL) }])}</form>`,
      buttons: [{ label: 'Cancel' }, { label: 'Draft letter', cls: 'primary', onClick: async (c, m) => { const r = await api.post('/api/letters', readForm($('#nlF', m))); c(); load(); letterEditor(r.id, load); } }] });
  };
  await load();
  const id = Number(new URLSearchParams(query || '').get('id')); if (id) letterEditor(id, load);
});
async function letterEditor(id, after = () => {}) {
  const l = await api.get('/api/letters/' + id);
  const draft = l.status === 'draft';
  modal({ title: `${l.title} — ${l.customer_name}`, wide: true,
    body: `<form id="leF">${formHtml([{ name: 'level', label: 'Kind of letter', type: 'select', empty: false, options: Object.entries(LETTER_LEVEL), attrs: draft ? '' : 'disabled' },
      { name: 'letter_date', label: 'Letter date', type: 'date' }, { name: 'pay_within_days', label: 'Pay within (days)', type: 'number' }, { name: 'costs', label: 'Collection costs (final notice)', type: 'number', step: '0.01' },
      { name: 'title', label: 'Title', wide: true }, { name: 'body', label: 'Letter text', type: 'textarea', wide: true, rows: 14 }], l)}</form>
      <p class="small muted"><span class="code">{{invoice_table}}</span> is where the list of invoices appears. <span class="code">{{total_open}}</span>, <span class="code">{{costs_text}}</span>, <span class="code">{{pay_within_days}}</span> and <span class="code">{{contact}}</span> are filled in when printing, with the amounts of that moment.</p>
      <h3>Invoices in this letter</h3><table class="list"><tbody>${l.invoices.map((i) => `<tr><td><a href="#/invoices/${i.id}">${esc(i.number)}</a></td><td><span class="small muted">Due date</span> ${fmt.date(i.due_date)}</td><td class="r">${fmt.money(i.total - (i.paid_amount || 0))}</td><td>${badge(i.status)}</td></tr>`).join('')}</tbody></table>
      ${!draft ? `<p class="small muted">${l.status === 'sent' ? `${l.sent_via === 'email' ? 'Emailed' : 'Printed / posted'} on ${fmt.dt(l.sent_at)}.` : 'This letter was cancelled.'}</p>` : ''}`,
    buttons: [
      ...(draft ? [{ label: 'Cancel letter', cls: 'danger', onClick: async (c) => { if (await confirmBox('Cancel this letter? It will not be sent.', 'Cancel letter', 'danger')) { await api.post(`/api/letters/${id}/cancel`); c(); after(); } } }] : []),
      { label: '🖨 Preview / print', onClick: async (c, m) => { if (draft) await api.put('/api/letters/' + id, readForm($('#leF', m))); window.open('/print/letter/' + id, '_blank');
        if (draft && await confirmBox('Did you print the letter and send it by post? It is then marked as sent.', 'Yes, posted')) { await api.post(`/api/letters/${id}/sent`, { via: 'post' }); c(); after(); toast('Marked as posted', 'ok'); } } },
      ...(can('email.send') ? [{ label: '✉ Email', onClick: async (c, m) => { if (draft) await api.put('/api/letters/' + id, readForm($('#leF', m))); c(); composeMail({ kind: 'letter', entity_type: 'letter', entity_id: id, onSent: after }); } }] : []),
      ...(draft ? [{ label: 'Save', cls: 'primary', onClick: async (c, m) => { await api.put('/api/letters/' + id, readForm($('#leF', m))); c(); toast('Letter saved', 'ok'); after(); } }] : [{ label: 'Close' }])
    ],
    onOpen: (m) => { const lv = $('[name=level]', m); if (lv) lv.onchange = async () => { await api.put('/api/letters/' + id, { level: Number(lv.value) }); m.remove(); letterEditor(id, after); }; } });
}

// ---------- Settings: payment reminders ----------
new MutationObserver(() => {
  const form = document.getElementById('sf');
  if (!form || !location.hash.startsWith('#/settings') || document.getElementById('dunBox')) return;
  const p = document.createElement('div'); p.className = 'panel'; p.id = 'dunBox';
  p.innerHTML = `<h2>Payment reminders & letters</h2>${formHtml([
    { name: 'overdue_popup_days', label: 'Ask how to continue (popup in Payment holds) after … days overdue', type: 'number', value: SETTINGS.overdue_popup_days || 14 },
    { name: 'dunning_auto_draft', label: 'Draft reminder letters automatically', type: 'checkbox', value: SETTINGS.dunning_auto_draft === '1' ? 1 : 0 },
    { name: 'dunning_level1_days', label: 'Payment reminder after … days overdue', type: 'number', value: SETTINGS.dunning_level1_days || 7 },
    { name: 'dunning_level2_days', label: 'Second reminder after … days overdue', type: 'number', value: SETTINGS.dunning_level2_days || 21 },
    { name: 'dunning_level3_days', label: 'Final notice after … days overdue', type: 'number', value: SETTINGS.dunning_level3_days || 35 },
    { name: 'dunning_pay_days', label: 'Payment term in letters (days)', type: 'number', value: SETTINGS.dunning_pay_days || 14 },
    { name: 'dunning_costs', label: 'Collection costs in the final notice (€, 0 = none)', type: 'number', value: SETTINGS.dunning_costs ?? 40 },
    '<div class="wide small muted">Letters are only drafted — nothing is sent without a person checking it. Check the rules for collection costs in your country (in the Netherlands for consumers: the WIK scale, and a free 14-day reminder first).</div>'])}`;
  form.appendChild(p);
}).observe(document.documentElement, { childList: true, subtree: true });
