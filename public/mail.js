/* FieldPlan — email: linked mail account per user, sending (invoices, quotations, reminders, appointment
   confirmations, completed work orders, letters, forwarding) and the email overview */
'use strict';
const MAIL_PRESETS = [
  ['', 'Choose your provider…'],
  ['m365', 'Microsoft 365 / Outlook.com / Hotmail', { smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', webmail_url: 'https://outlook.office.com/mail/' }],
  ['gmail', 'Gmail / Google Workspace (app password)', { smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.gmail.com', imap_port: 993, webmail_url: 'https://mail.google.com/' }],
  ['icloud', 'iCloud Mail', { smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.mail.me.com', imap_port: 993, webmail_url: 'https://www.icloud.com/mail' }],
  ['kpn', 'KPN Mail', { smtp_host: 'smtp.kpnmail.nl', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.kpnmail.nl', imap_port: 993 }],
  ['ziggo', 'Ziggo', { smtp_host: 'smtp.ziggo.nl', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.ziggo.nl', imap_port: 993 }],
  ['transip', 'TransIP', { smtp_host: 'smtp.transip.email', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.transip.email', imap_port: 993 }],
  ['strato', 'Strato', { smtp_host: 'smtp.strato.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.strato.com', imap_port: 993 }],
  ['yahoo', 'Yahoo Mail', { smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.mail.yahoo.com', imap_port: 993, webmail_url: 'https://mail.yahoo.com/' }],
  ['gmx', 'GMX', { smtp_host: 'mail.gmx.net', smtp_port: 587, smtp_security: 'starttls', imap_host: 'imap.gmx.net', imap_port: 993, webmail_url: 'https://www.gmx.net/' }],
  ['other', 'Other (fill in the server details yourself)']
];
const MAIL_KIND_LABEL = { invoice: 'Invoice', quote: 'Quotation', reminder: 'Payment reminder', appointment: 'Appointment confirmation', workorder: 'Work order completed', letter: 'Letter', customer_form: 'Customer form', forward: 'Forwarded' };

// ---------- the account form (own account, company account, or an account of another user) ----------
function mailAccountForm(el, acc, { title, onSave, onDelete, testBody = {}, intro = '' }) {
  acc = acc || { smtp_port: 587, smtp_security: 'starttls', imap_port: 993, from_name: ME.name, email: ME.email || '' };
  el.innerHTML = `${title ? `<h2>${title}</h2>` : ''}${intro}
    <label class="f" style="max-width:420px"><span>Provider</span><select id="maPreset">${MAIL_PRESETS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
    <form id="maF">${formHtml([
      { name: 'from_name', label: 'Name shown to the recipient', placeholder: 'e.g. Jan Jansen — Your Company' }, { name: 'email', label: 'Email address *', type: 'email', required: true },
      { name: 'username', label: 'Username (usually your email address)' }, { name: 'password', label: acc.has_password ? 'Password (leave empty to keep the stored one)' : 'Password / app password', type: 'password', attrs: 'autocomplete="new-password"' },
      { name: 'smtp_host', label: 'Outgoing mail server (SMTP) *', required: true }, { name: 'smtp_port', label: 'Port', type: 'number' },
      { name: 'smtp_security', label: 'Security', type: 'select', empty: false, options: [['starttls', 'STARTTLS (usually port 587)'], ['ssl', 'SSL/TLS (usually port 465)'], ['none', 'None (not recommended)']] },
      { name: 'bcc_self', label: 'Send me a copy (BCC) of every email', type: 'checkbox' },
      { name: 'imap_enabled', label: 'Read replies from this mailbox (IMAP) — replies are recognised automatically and stored with the record', type: 'checkbox', wide: true },
      { name: 'imap_host', label: 'Incoming mail server (IMAP)' }, { name: 'imap_port', label: 'IMAP port', type: 'number' },
      { name: 'imap_security', label: 'IMAP security', type: 'select', empty: false, options: [['ssl', 'SSL/TLS (usually port 993)'], ['starttls', 'STARTTLS (usually port 143)'], ['none', 'None (not recommended)']] },
      { name: 'webmail_url', label: 'Webmail address (for the "Sign in to email" button)', placeholder: 'e.g. https://outlook.office.com', wide: true },
      { name: 'signature', label: 'Signature (added under every email)', type: 'textarea', wide: true, rows: 3 }], acc)}</form>
    <div class="flex wrap" style="margin-top:10px"><button class="btn primary" id="maSave">Save</button><button class="btn" id="maTest">Test connection</button><button class="btn" id="maTestSend">Send test email to myself</button>${onDelete && acc.id ? '<button class="btn danger" id="maDel">Unlink</button>' : ''}<span id="maRes" class="small"></span></div>
    ${acc.last_error ? `<p class="small" style="color:var(--bad)">Last mailbox check: ${esc(acc.last_error)}</p>` : acc.last_check ? `<p class="small muted">Mailbox last checked ${fmt.dt(acc.last_check)}</p>` : ''}`;
  const f = $('#maF', el);
  $('#maPreset', el).onchange = (e) => {
    const p = MAIL_PRESETS.find((x) => x[0] === e.target.value)?.[2]; if (!p) return;
    for (const [k, v] of Object.entries(p)) { const i = $(`[name="${k}"]`, f); if (i) i.value = v; }
    if (!$('[name=username]', f).value) $('[name=username]', f).value = $('[name=email]', f).value;
  };
  $('[name=email]', f).addEventListener('change', () => { if (!$('[name=username]', f).value) $('[name=username]', f).value = $('[name=email]', f).value; });
  const data = () => { const d = readForm(f); if (!d.password) delete d.password; return d; };
  const test = async (send) => {
    $('#maRes', el).textContent = 'Testing…';
    try {
      const r = await api.post('/api/mail/account/test', { ...data(), ...testBody, send_test: send });
      $('#maRes', el).innerHTML = `${r.smtp.ok ? `<span style="color:var(--ok)">✓ Sending works${r.smtp.sent ? ' — test email sent' : ''}</span>` : `<span style="color:var(--bad)">✗ ${esc(r.smtp.error)}</span>`}${r.imap ? (r.imap.ok ? ' · <span style="color:var(--ok)">✓ Reading replies works</span>' : ` · <span style="color:var(--bad)">✗ Reading: ${esc(r.imap.error)}</span>`) : ''}`;
    } catch (e) { $('#maRes', el).textContent = ''; fail(e); }
  };
  $('#maTest', el).onclick = () => test(false);
  $('#maTestSend', el).onclick = () => test(true);
  $('#maSave', el).onclick = async () => { try { await onSave(data()); toast('Email account saved', 'ok'); } catch (e) { fail(e); } };
  if ($('#maDel', el)) $('#maDel', el).onclick = async () => { if (await confirmBox('Unlink this email account? Emails will then be sent from the company account (if there is one).', 'Unlink', 'danger')) { await onDelete(); toast('Unlinked', 'ok'); } };
}

// ---------- My account (every office user) ----------
route(/^#\/account$/, async () => {
  const el = page('My account');
  const office = ME.role !== 'mechanic';
  el.innerHTML = `<div class="grid2"><div><div class="panel"><h2>${esc(ME.name)}</h2><div class="kv"><div>Username</div><div>${esc(ME.username)}</div><div>Role</div><div>${esc(ME.role)}</div><div>Signed in until</div><div>${fmt.dt(ME.session_expires.replace('T', ' ').slice(0, 16))}</div></div>
    <div class="flex wrap" style="margin-top:12px">${langSelect()}${themeSelect()}<button class="btn" id="accPw">Change my password</button><button class="btn danger" id="accOut">⏻ Sign out</button></div></div>
    ${office && can('email.send') ? '<div class="panel" id="accLog"><h2>Emails I sent</h2><div class="empty">Loading…</div></div>' : ''}</div>
    ${office ? '<div class="panel" id="accMail"></div>' : ''}</div>`;
  $('#accPw').onclick = changePassword; $('#accOut').onclick = logout;
  if (!office) return;
  const load = async () => {
    const r = await api.get('/api/mail/account');
    mailAccountForm($('#accMail'), r.account, { title: '✉ My email account',
      intro: `<p class="small muted">Link your own mailbox so emails to customers (invoices, reminders, appointment confirmations, completed work orders) are sent from your address and replies come back to you.</p>
      <p class="small muted">${r.company ? `<span>Without your own account, emails go out from the company account:</span> <b class="notr">${esc(r.company_email)}</b>` : 'There is no company email account yet either; the administrator can add one under Settings.'}</p>
      <p class="small muted">Gmail and Outlook usually require an app password instead of your normal password (created in your Google / Microsoft account security settings). The password is stored encrypted.</p>`,
      onSave: async (d) => { await api.put('/api/mail/account', d); load(); }, onDelete: async () => { await api.del('/api/mail/account'); load(); } });
  };
  load();
  if ($('#accLog')) api.get('/api/mail/log').then((rows) => { rows = rows.filter((x) => x.user_name === ME.name).slice(0, 30); $('#accLog').innerHTML = `<h2>Emails I sent</h2>${mailLogTable(rows)}`; }).catch(() => {});
});
function mailLogTable(rows) {
  return rows.length ? `<table class="list"><tbody>${rows.map((m) => `<tr><td class="nowrap muted small">${fmt.dt(m.created_at)}</td><td><b>${esc(m.subject)}</b><div class="small muted">→ ${esc(m.to_addr)}${m.cc ? ' · cc ' + esc(m.cc) : ''}${JSON.parse(m.attachments || '[]').length ? ' · 📎 ' + JSON.parse(m.attachments).map(esc).join(', ') : ''}</div></td><td>${m.status === 'sent' ? '<span class="badge accepted">sent</span>' : `<span class="badge rejected" title="${esc(m.error)}">failed</span>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No emails yet</div>';
}

// ---------- compose & send ----------
async function composeMail({ kind = 'forward', entity_type, entity_id, onSent } = {}) {
  if (!can('email.send')) return toast('You do not have permission to send emails', 'error');
  const st = await api.get('/api/mail/status');
  if (!st.can_send) {
    return modal({ title: 'No email account linked', body: `<p>To send emails, link your own mailbox under <b>My account</b>${ME.role === 'admin' ? ', or set up a company email account under <b>Settings → Email</b>' : ' (or ask the administrator to set up a company email account)'}.</p>`,
      buttons: [{ label: 'Close' }, { label: 'Open My account', cls: 'primary', onClick: (c) => { c(); go('#/account'); } }] });
  }
  const m = await api.get(`/api/mail/compose?kind=${kind}&entity_type=${entity_type || ''}&entity_id=${entity_id || ''}`);
  const hist = entity_type ? await api.get(`/api/mail/log?entity_type=${entity_type}&entity_id=${entity_id}`).catch(() => []) : [];
  modal({ title: `✉ ${MAIL_KIND_LABEL[kind] || 'Email'}`, wide: true,
    body: `<form id="cmF"><div class="small muted" style="margin-bottom:8px">From: <b class="notr">${esc(m.from || '')}</b>${st.pdf ? '' : ' · documents are attached as HTML file (PDF is made on the main computer with the FieldPlan app)'}</div>
      ${formHtml([{ name: 'to', label: 'To *', required: true, value: m.to, placeholder: 'name@example.com — several addresses separated by commas', wide: true }, { name: 'cc', label: 'CC', value: m.cc, wide: true },
        { name: 'subject', label: 'Subject *', required: true, value: m.subject, wide: true }, { name: 'body', label: 'Message', type: 'textarea', value: m.body, wide: true, rows: 12 }])}
      ${m.attachments.length ? `<h3>Attachments</h3><div class="att-pick">${m.attachments.map((a) => `<label class="check"><input type="checkbox" value="${esc(a.key)}" ${a.checked ? 'checked' : ''}> 📎 <span class="notr">${esc(a.label)}</span></label>`).join('')}</div>` : ''}</form>
      ${hist.length ? `<details style="margin-top:12px"><summary class="small">Earlier emails about this (${hist.length})</summary>${mailLogTable(hist)}</details>` : ''}`,
    buttons: [{ label: 'Cancel' }, { label: 'Send', cls: 'primary', onClick: async (c, el) => {
      const d = readForm($('#cmF', el));
      const attachments = $$('.att-pick input:checked', el).map((i) => i.value);
      toast('Sending…');
      const r = await api.post('/api/mail/send', { ...d, attachments, kind, entity_type, entity_id, customer_id: m.customer_id, ref: m.ref });
      c(); toast('Email sent', 'ok'); onSent?.(r);
    } }] });
}

// ---------- email buttons on the record pages ----------
const MAIL_PAGES = [
  [/^#\/invoices\/(\d+)/, (id) => [['invoice', 'invoice', '✉ Email invoice'], ['reminder', 'invoice', '✉ Payment reminder', 'overdue']]],
  [/^#\/quotes\/(\d+)/, () => [['quote', 'quote', '✉ Email quotation']]],
  [/^#\/workorders\/(\d+)/, () => [['workorder', 'workorder', '✉ Email to customer'], ['forward', 'workorder', '↪ Forward']]],
  [/^#\/customers\/(\d+)/, () => [['forward', 'customer', '✉ Email']]],
  [/^#\/objects\/(\d+)/, () => [['forward', 'object', '↪ Forward']]]
];
new MutationObserver(() => {
  if (!ME || ME.role === 'mechanic' || !can('email.send')) return;
  const actions = $('#main .page-head .actions');
  const h = location.hash;
  if (actions && !actions.dataset.mail) for (const [re, fn] of MAIL_PAGES) {
    const m = h.match(re); if (!m) continue;
    actions.dataset.mail = '1';
    const id = Number(m[1]);
    for (const [kind, type, label, cond] of fn(id)) {
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.dataset.mailKind = kind;
      if (cond === 'overdue') { b.classList.add('hidden'); api.get('/api/invoices/' + id).then((inv) => { if (inv && inv.status !== 'paid' && inv.status !== 'draft' && inv.due_date && inv.due_date < todayIso()) b.classList.remove('hidden'); }).catch(() => {}); }
      b.onclick = () => composeMail({ kind, entity_type: type, entity_id: id });
      actions.prepend(b);
    }
    break;
  }
  // appointment confirmation next to every appointment of a work order
  if (/^#\/workorders\/\d+/.test(h)) $$('[data-delap]').forEach((b) => {
    if (b.parentNode.querySelector('[data-confirm]')) return;
    const x = document.createElement('button'); x.className = 'btn sm'; x.dataset.confirm = b.dataset.delap; x.title = 'Send appointment confirmation to the customer'; x.textContent = '✉ Confirm';
    x.onclick = () => composeMail({ kind: 'appointment', entity_type: 'appointment', entity_id: Number(b.dataset.delap) });
    b.parentNode.insertBefore(x, b);
  });
}).observe(document.documentElement, { childList: true, subtree: true });

// ---------- Email overview ----------
route(/^#\/mail$/, async () => {
  const el = page('Email', '<button class="btn" id="mlWeb" title="Open the sign-in page of your mailbox in the browser">🔑 Sign in to email</button><button class="btn" id="mlCheck">↻ Check mailboxes now</button><button class="btn primary" id="mlNew">✉ New email</button>');
  let tab = 'sent';
  el.innerHTML = `<div class="tabs" id="mlT"></div><div id="mlC"></div>`;
  const show = async () => {
    const c = $('#mlC');
    if (tab === 'sent') { const rows = await api.get('/api/mail/log'); c.innerHTML = `<div class="panel flush">${rows.length ? `<table class="list"><thead><tr><th>Date</th><th>Subject / recipient</th><th>Type</th><th>By</th><th>Status</th></tr></thead><tbody>${rows.map((m) => `<tr><td class="nowrap small">${fmt.dt(m.created_at)}</td><td><b>${esc(m.subject)}</b><div class="small muted">→ ${esc(m.to_addr)}${JSON.parse(m.attachments || '[]').length ? ' · 📎 ' + JSON.parse(m.attachments).map(esc).join(', ') : ''}</div></td><td>${esc(MAIL_KIND_LABEL[m.kind] || m.kind || '')}${m.entity_type ? ` ${mailEntityLink(m.entity_type, m.entity_id)}` : ''}</td><td>${esc(m.user_name || 'automatic')}</td><td>${m.status === 'sent' ? '<span class="badge accepted">sent</span>' : `<span class="badge rejected">failed</span><div class="small" style="color:var(--bad)">${esc(m.error)}</div>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No emails sent yet</div>'}</div>`; }
    if (tab === 'in') {
      const rows = await api.get('/api/mail/inbox');
      c.innerHTML = `<div class="panel"><p class="small muted">Replies to emails and forms sent by FieldPlan are recognised by their key and stored with the customer, work order or invoice they are about. Mailboxes with "read replies" switched on are checked every few minutes.</p>
        <div class="dropzone" id="mlDz">📥 <b>Drop a reply email (.eml) here</b><input type="file" class="hidden" id="mlIn" accept=".eml,message/rfc822"></div></div>
        <div class="panel flush">${rows.length ? `<table class="list"><thead><tr><th>Received</th><th>From / subject</th><th>Key</th><th>Processed as</th></tr></thead><tbody>${rows.map((m) => `<tr><td class="nowrap small">${fmt.dt(m.received_at)}</td><td><b>${esc(m.from_addr)}</b><div class="small muted">${esc(m.subject)}</div></td><td class="code small">FP-${esc(m.key)}</td><td>${esc(String(m.handled_as || '').replace(/_/g, ' '))} ${m.entity_type ? mailEntityLink(m.entity_type, m.entity_id) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No replies received yet</div>'}</div>`;
      const dz = $('#mlDz'), inp = $('#mlIn');
      const up = (f) => uploadEml(f).then((r) => { if (r) { toast('Email processed', 'ok'); show(); } });
      dz.onclick = () => inp.click(); inp.onchange = () => inp.files[0] && up(inp.files[0]);
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
      dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files[0]) up(e.dataTransfer.files[0]); };
    }
  };
  tabs($('#mlT'), [['sent', 'Sent'], ['in', 'Received replies']], tab, (k) => { tab = k; show(); });
  show();
  $('#mlNew').onclick = () => composeMail({ kind: 'forward' });
  $('#mlWeb').onclick = () => openWebmail();
  $('#mlCheck').onclick = async () => { const r = await api.post('/api/mail/check').catch(fail); if (r) { const bad = r.accounts.filter((a) => a.last_error); toast(r.accounts.length ? (bad.length ? 'Checked — problem: ' + bad[0].last_error : 'Mailboxes checked') : 'No mailbox with "read replies" switched on', bad.length ? 'error' : 'ok'); show(); } };
});
// opens the sign-in page of the linked mailbox (webmail) — in the desktop app it opens in the normal web browser
async function openWebmail() {
  const w = await api.get('/api/mail/webmail');
  if (w.url) { window.open(w.url, '_blank', 'noopener'); return; }
  modal({ title: 'Sign in to email', body: `<p>${w.has_account ? 'The web address of your mailbox is not known yet.' : 'No email account is linked yet.'}</p><p class="small muted">${w.has_account ? 'Enter it under My account → Webmail address (for example https://outlook.office.com or the webmail of your provider).' : 'Link your mailbox under My account; choose your provider and the webmail address is filled in for you.'}</p>`,
    buttons: [{ label: 'Close' }, { label: 'Open My account', cls: 'primary', onClick: (c) => { c(); go('#/account'); } }] });
}
// an email saved from Outlook (.eml) is processed exactly like a reply that arrived in a linked mailbox
async function uploadEml(file) {
  const res = await fetch('/api/mail/incoming', { method: 'POST', body: file, headers: { 'Content-Type': 'message/rfc822' }, credentials: 'same-origin' });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { fail(new Error(j.error || res.statusText)); return null; }
  return j;
}
const mailEntityLink = (t, id) => { const href = { invoice: '#/invoices/', quote: '#/quotes/', workorder: '#/workorders/', customer: '#/customers/', object: '#/objects/', letter: '#/letters?id=' }[t]; return href && id ? `<a href="${href}${id}" class="small">view</a>` : ''; };

// ---------- Settings: company account, automatic emails, templates ----------
new MutationObserver(() => {
  const form = document.getElementById('sf');
  if (!form || !location.hash.startsWith('#/settings') || document.getElementById('emailBox')) return;
  const box = document.createElement('div'); box.id = 'emailBox';
  form.parentNode.insertBefore(box, form.nextSibling);
  // automatic emails are normal settings (saved with the Save settings button)
  const auto = document.createElement('div'); auto.className = 'panel';
  auto.innerHTML = `<h2>Email — automatic messages</h2>${formHtml([
    { name: 'mail_auto_appointment', label: 'Send an appointment confirmation to the customer automatically when a work order is planned', type: 'checkbox', wide: true, value: SETTINGS.mail_auto_appointment === '1' ? 1 : 0 },
    { name: 'mail_auto_workorder', label: 'Email the signed work order (PDF) to the customer automatically when it is completed', type: 'checkbox', wide: true, value: SETTINGS.mail_auto_workorder === '1' ? 1 : 0 },
    { name: 'mail_check_minutes', label: 'Check mailboxes for replies every … minutes', type: 'number', value: SETTINGS.mail_check_minutes || 5 }])}
    <p class="small muted">Automatic emails go out from the account of the person who planned / completed the work, or else from the company account.</p>`;
  form.appendChild(auto);
  box.innerHTML = '<div class="panel" id="coMail"></div><div class="panel" id="mailTpl"></div>';
  const loadAcc = async () => mailAccountForm($('#coMail'), await api.get('/api/mail/company-account'), { title: '✉ Company email account',
    intro: '<p class="small muted">Used by everyone who has not linked an own mailbox, and for automatic emails. Tip: use a shared address like info@ or administratie@. Each user can link an own mailbox under My account.</p>',
    testBody: { which: 'company' }, onSave: async (d) => { await api.put('/api/mail/company-account', d); loadAcc(); }, onDelete: async () => { await api.del('/api/mail/company-account'); loadAcc(); } });
  loadAcc();
  api.get('/api/mail/templates').then((list) => {
    $('#mailTpl').innerHTML = `<h2>Email texts</h2><p class="small muted">Leave a text empty to use the standard text in the company language. Placeholders such as <span class="code">{{contact}}</span>, <span class="code">{{invoice_number}}</span>, <span class="code">{{amount_open}}</span>, <span class="code">{{date}}</span>, <span class="code">{{time_from}}</span> are filled in automatically.</p>
      ${list.map((t) => `<details class="tpl-edit" data-kind="${t.kind}"><summary><b>${esc(t.label)}</b>${t.subject || t.body ? ' <span class="badge in_progress">own text</span>' : ''}</summary>
        <div class="form-grid">${field({ name: 'subject', label: 'Subject', wide: true, placeholder: t.default_subject, value: t.subject })}${field({ name: 'body', label: 'Message', type: 'textarea', wide: true, rows: 9, placeholder: t.default_body, value: t.body })}</div>
        <button type="button" class="btn sm" data-fill>Start from the standard text</button></details>`).join('')}
      <div style="margin-top:10px"><button class="btn primary" id="tplSave">Save email texts</button></div>`;
    $$('.tpl-edit', $('#mailTpl')).forEach((d) => { const t = list.find((x) => x.kind === d.dataset.kind); $('[data-fill]', d).onclick = () => { $('[name=subject]', d).value = t.default_subject; $('[name=body]', d).value = t.default_body; }; });
    $('#tplSave').onclick = async () => { await api.put('/api/mail/templates', { templates: $$('.tpl-edit', $('#mailTpl')).map((d) => ({ kind: d.dataset.kind, subject: $('[name=subject]', d).value, body: $('[name=body]', d).value })) }).catch(fail); toast('Email texts saved', 'ok'); };
  }).catch(() => {});
}).observe(document.documentElement, { childList: true, subtree: true });
