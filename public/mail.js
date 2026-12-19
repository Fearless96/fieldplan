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
    <div class="flex wrap" style="margin-top:12px">${langSelect()}${themeSelect()}${textSizeSelect()}<button class="btn" id="accPw">Change my password</button><button class="btn danger" id="accOut">⏻ Sign out</button></div>
    <p class="small muted" style="margin-top:8px">Text size applies to this whole program on this device and follows you when you sign in elsewhere.</p></div>
    ${office && can('email.send') ? '<div class="panel" id="accLog"><h2>Emails I sent</h2><div class="empty">Loading…</div></div>' : ''}</div>
    ${office ? '<div class="panel" id="accMail"></div>' : ''}</div>`;
  $('#accPw').onclick = changePassword; $('#accOut').onclick = logout;
  if (!office) return;
  const load = () => mailAddressList($('#accMail'), load, true);
  load();
  if ($('#accLog')) api.get('/api/mail/log').then((rows) => { rows = rows.filter((x) => x.user_name === ME.name).slice(0, 30); $('#accLog').innerHTML = `<h2>Emails I sent</h2>${mailLogTable(rows)}`; }).catch(() => {});
});
function mailLogTable(rows) {
  return rows.length ? `<table class="list"><tbody>${rows.map((m) => `<tr><td class="nowrap muted small">${fmt.dt(m.created_at)}</td><td><b>${esc(m.subject)}</b><div class="small muted">→ ${esc(m.to_addr)}${m.cc ? ' · cc ' + esc(m.cc) : ''}${JSON.parse(m.attachments || '[]').length ? ' · 📎 ' + JSON.parse(m.attachments).map(esc).join(', ') : ''}</div></td><td>${m.status === 'sent' ? '<span class="badge accepted">sent</span>' : `<span class="badge rejected" title="${esc(m.error)}">failed</span>`}${m.via === 'webmail' ? ' <span class="badge" title="' + tr('Handed to your web mail to send') + '">🌐</span>' : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No emails yet</div>';
}

// ---------- compose & send ----------
async function composeMail({ kind = 'forward', entity_type, entity_id, onSent } = {}) {
  if (!can('email.send')) return toast('You do not have permission to send emails', 'error');
  const st = await api.get('/api/mail/status');
  // No SMTP mailbox linked? You can still send through your own web mail; otherwise offer to sign in.
  const m = await api.get(`/api/mail/compose?kind=${kind}&entity_type=${entity_type || ''}&entity_id=${entity_id || ''}`);
  const hist = entity_type ? await api.get(`/api/mail/log?entity_type=${entity_type}&entity_id=${entity_id}`).catch(() => []) : [];
  modal({ title: `✉ ${MAIL_KIND_LABEL[kind] || 'Email'}`, wide: true,
    body: `<form id="cmF"><div class="small muted" style="margin-bottom:8px">From: ${m.from_options && m.from_options.length > 1 ? `<select name="account_id" class="notr" style="width:auto;display:inline-block;padding:3px 6px">${m.from_options.map((o) => `<option value="${o.id}" ${o.id === m.account_id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` : `<b class="notr">${esc(m.from || '')}</b>`}${st.pdf ? '' : ' · documents are attached as HTML file (PDF is made on the main computer with the FieldPlan app)'}</div>
      ${formHtml([{ name: 'to', label: 'To *', required: true, value: m.to, placeholder: 'name@example.com — several addresses separated by commas', wide: true }, { name: 'cc', label: 'CC', value: m.cc, wide: true },
        { name: 'subject', label: 'Subject *', required: true, value: m.subject, wide: true }, { name: 'body', label: 'Message', type: 'textarea', value: m.body, wide: true, rows: 12 }])}
      ${m.attachments.length ? `<h3>Attachments</h3><div class="att-pick">${m.attachments.map((a) => `<label class="check"><input type="checkbox" value="${esc(a.key)}" ${a.checked ? 'checked' : ''}> 📎 <span class="notr">${esc(a.label)}</span></label>`).join('')}</div>` : ''}</form>
      ${hist.length ? `<details style="margin-top:12px"><summary class="small">Earlier emails about this (${hist.length})</summary>${mailLogTable(hist)}</details>` : ''}`,
    buttons: [{ label: 'Cancel' },
      { label: '🌐 Send via web mail', onClick: async (c, el) => {
        const d = readForm($('#cmF', el));
        const attachments = $$('.att-pick input:checked', el).map((i) => i.value);
        let webmail_url = ''; try { webmail_url = localStorage.getItem('fp_webmail_url') || ''; } catch (e) {}
        toast('Opening your web mail…');
        const r = await api.post('/api/mail/webmail-send', { ...d, attachments, webmail_url, kind, entity_type, entity_id, customer_id: m.customer_id, ref: m.ref }).catch(fail);
        if (!r) return;
        // attachments can't be put into a compose link by any provider, so download them to attach by hand
        for (const a of (r.attachments || [])) { try { const lk = document.createElement('a'); lk.href = a.download_url; lk.download = a.name || ''; document.body.appendChild(lk); lk.click(); lk.remove(); } catch (e) {} await new Promise((res) => setTimeout(res, 400)); }
        openWebApp(r.url, 'Webmail');
        c(); onSent?.(r);
        toast((r.attachments && r.attachments.length) ? tr('Opened in your web mail — attach the downloaded file(s), then press Send') : tr('Opened in your web mail — check it and press Send'), 'ok');
      } },
      (st.can_send ? { label: 'Send', cls: 'primary', onClick: async (c, el) => {
        const d = readForm($('#cmF', el));
        const attachments = $$('.att-pick input:checked', el).map((i) => i.value);
        toast('Sending…');
        const r = await api.post('/api/mail/send', { ...d, attachments, kind, entity_type, entity_id, customer_id: m.customer_id, ref: m.ref });
        c(); toast('Email sent', 'ok'); onSent?.(r);
      } } : { label: '✉ Sign in to send directly', onClick: async (c) => { c(); mailSignIn({ intro: 'Link your mailbox to let FieldPlan send automatically. Or use "Send via web mail" to send from your own webmail.', onDone: () => composeMail({ kind, entity_type, entity_id, onSent }) }); } })
    ] });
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
  let tab = 'in';
  el.innerHTML = `<div class="tabs" id="mlT"></div><div id="mlC"></div>`;
  const show = async () => {
    const c = $('#mlC');
    if (tab === 'sent') { const rows = await api.get('/api/mail/log'); c.innerHTML = `<div class="panel flush">${rows.length ? `<table class="list"><thead><tr><th>Date</th><th>Subject / recipient</th><th>Type</th><th>By</th><th>Status</th></tr></thead><tbody>${rows.map((m) => `<tr><td class="nowrap small">${fmt.dt(m.created_at)}</td><td><b>${esc(m.subject)}</b><div class="small muted">→ ${esc(m.to_addr)}${JSON.parse(m.attachments || '[]').length ? ' · 📎 ' + JSON.parse(m.attachments).map(esc).join(', ') : ''}</div></td><td>${esc(MAIL_KIND_LABEL[m.kind] || m.kind || '')}${m.entity_type ? ` ${mailEntityLink(m.entity_type, m.entity_id)}` : ''}</td><td>${esc(m.user_name || 'automatic')}</td><td>${m.status === 'sent' ? '<span class="badge accepted">sent</span>' : `<span class="badge rejected">failed</span><div class="small" style="color:var(--bad)">${esc(m.error)}</div>`}${m.via === 'webmail' ? ` <span class="badge" title="${tr('Handed to your web mail to send')}">🌐 ${tr('web mail')}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No emails sent yet</div>'}</div>`; }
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
    if (tab === 'web') await showWebmail(c);
  };
  tabs($('#mlT'), [['in', 'Incoming mail'], ['sent', 'Sent'], ['web', 'Webmail']], tab, (k) => { tab = k; show(); });
  show();
  $('#mlNew').onclick = () => composeMail({ kind: 'forward' });
  $('#mlWeb').onclick = () => mailAddressesPopup();
  $('#mlCheck').onclick = async () => { const r = await api.post('/api/mail/check').catch(fail); if (r) { const bad = r.accounts.filter((a) => a.last_error); toast(r.accounts.length ? (bad.length ? 'Checked — problem: ' + bad[0].last_error : 'Mailboxes checked') : 'No mailbox with "read replies" switched on', bad.length ? 'error' : 'ok'); show(); } };
});
// list of webmail sites you can open; in the desktop app the chosen one is embedded right in the page
const WEBMAIL_SITES = [['📨 Hotmail / Outlook.com', 'https://outlook.live.com/mail/'], ['🏢 Outlook (Microsoft 365)', 'https://outlook.office.com/mail/'], ['📧 Gmail', 'https://mail.google.com/'], ['☁️ iCloud', 'https://www.icloud.com/mail'], ['🟣 Yahoo', 'https://mail.yahoo.com/']];
// Webmail tab: embed the provider's own webmail attached to the Email page (desktop app via <webview>,
// sharing the same signed-in session as the pop-out window); a normal browser can't frame webmail
// providers, so it falls back to opening it in a window.
async function showWebmail(c) {
  const D = window.fieldplanDesktop;
  const canEmbed = !!(D && D.embedWeb);
  // default to a linked account's webmail, else the last choice, else the first site
  let def = '';
  try { def = localStorage.getItem('fp_webmail_url') || ''; } catch (e) {}
  if (!def) { const r = await api.get('/api/mail/accounts').catch(() => null); const w = r && r.accounts && r.accounts.find((a) => a.webmail); def = (w && w.webmail) || WEBMAIL_SITES[0][1]; }
  const bar = `<div class="flex wrap" style="gap:6px;align-items:center;margin-bottom:8px">
      <span class="small muted">${tr('Open webmail')}:</span>
      ${WEBMAIL_SITES.map(([l, u]) => `<button type="button" class="btn sm" data-wm="${esc(u)}">${esc(l)}</button>`).join('')}</div>`;
  if (canEmbed) {
    c.innerHTML = `<div class="panel" style="padding:8px">${bar.replace('</div>', `<span style="flex:1 1 auto"></span>
        <button type="button" class="btn sm" id="wmReload" title="${tr('Reload')}">↻ ${tr('Reload')}</button>
        <button type="button" class="btn sm" id="wmPop" title="${tr('Open in a separate window')}">↗ ${tr('Window')}</button></div>`)}
      <webview id="wmView" src="${esc(def)}" partition="persist:webapps" allowpopups style="display:flex;width:100%;height:420px;border:1px solid var(--line);border-radius:8px;background:#fff"></webview></div>`;
    const view = $('#wmView');
    // size the embedded mailbox to exactly fill the window down to the bottom edge (and keep it right on resize).
    // NOTE: the <webview> MUST be display:flex (not block) — with display:block the guest page's own viewport
    // stays stuck at ~150px, so the mailbox renders only at the top and leaves a blank area below.
    if (window.__wmFit) { window.removeEventListener('resize', window.__wmFit); window.__wmFit = null; }
    const fit = () => { if (!document.body.contains(view)) { window.removeEventListener('resize', fit); window.__wmFit = null; return; } const top = view.getBoundingClientRect().top; view.style.height = Math.max(380, Math.floor(window.innerHeight - top - 12)) + 'px'; };
    window.__wmFit = fit; window.addEventListener('resize', fit);
    fit(); setTimeout(fit, 0); setTimeout(fit, 200);
    view.addEventListener('dom-ready', fit);
    const go = (u) => { try { localStorage.setItem('fp_webmail_url', u); } catch (e) {} if (view) view.src = u; };
    $$('[data-wm]', c).forEach((b) => (b.onclick = () => go(b.dataset.wm)));
    $('#wmReload').onclick = () => { try { view.reload(); } catch (e) { view.src = view.src; } };
    $('#wmPop').onclick = () => openWebApp((view && view.src) || def, 'Webmail');
  } else {
    c.innerHTML = `<div class="panel">
      <p>${tr('Embedding your webmail inside this page works in the FieldPlan desktop app. Here it opens in a separate window instead.')}</p>
      ${bar}</div>`;
    $$('[data-wm]', c).forEach((b) => (b.onclick = () => openWebApp(b.dataset.wm, 'Webmail')));
  }
}
// ---------- sign in to a mailbox (popup): pick your provider, then just your email login ----------
// Providers you can sign in to with your own email account; each needs an app password instead of the
// normal web password (the providers block plain IMAP/SMTP logins), so we link straight to where to make one.
const SIGNIN_PROVIDERS = [
  ['gmail', 'Gmail', '📧', 'https://myaccount.google.com/apppasswords'],
  ['m365', 'Office 365', '🏢', 'https://account.microsoft.com/security'],
  ['outlook', 'Outlook / Hotmail', '✉️', 'https://account.live.com/proofs/AppPassword'],
  ['icloud', 'iCloud', '☁️', 'https://account.apple.com/account/manage'],
  ['yahoo', 'Yahoo', '🟣', 'https://login.yahoo.com/account/security/app-passwords'],
  ['', 'Other', '⚙️', '']
];
// open the provider's own sign-in page (Google / Microsoft) in a popup and wait for it to finish — no app password needed
function mailOAuthPopup(oauthProvider, { company = false, from_name = '', make_default = false } = {}) {
  return new Promise((resolve) => {
    const q = new URLSearchParams({ provider: oauthProvider });
    if (company) q.set('company', '1');
    if (make_default) q.set('make_default', '1');
    if (from_name) q.set('from_name', from_name);
    const w = 520, h = 640, left = Math.max(0, (screen.width - w) / 2), top = Math.max(0, (screen.height - h) / 2);
    const popup = window.open('/api/mail/oauth/start?' + q.toString(), 'fp_oauth', `width=${w},height=${h},left=${left},top=${top}`);
    if (!popup) { resolve({ ok: false, error: tr('Allow pop-ups for this site, then try the sign-in button again.') }); return; }
    let done = false;
    const onMsg = (e) => {
      if (!e.data || (e.data.type !== 'fp-oauth-ok' && e.data.type !== 'fp-oauth-err')) return;
      done = true; cleanup();
      resolve(e.data.type === 'fp-oauth-ok' ? { ok: true, message: e.data.message } : { ok: false, error: e.data.message });
    };
    const timer = setInterval(() => { if (popup.closed && !done) { done = true; cleanup(); resolve({ ok: false, cancelled: true }); } }, 600);
    function cleanup() { clearInterval(timer); window.removeEventListener('message', onMsg); try { popup.close(); } catch (e) {} }
    window.addEventListener('message', onMsg);
  });
}
function mailSignIn({ onDone, email = '', intro = '', company = false } = {}) {
  let provider = '';
  let oauth = { google: false, microsoft: false }; // filled once /api/mail/providers answers
  const PROV_OAUTH = { gmail: 'google', m365: 'microsoft', outlook: 'microsoft' };
  const PROV_LABEL = Object.fromEntries(SIGNIN_PROVIDERS.map(([k, l]) => [k, l]));
  const m = modal({ title: company ? '✉ Sign in — company email account' : '✉ Sign in to email', body: `${intro ? `<p>${esc(intro)}</p>` : ''}
    <div id="siOAuth" class="prov-pick" style="margin-bottom:10px;display:none"></div>
    <label class="f"><span>${tr('Your email provider')}</span>
      <div class="prov-pick" id="siProv">${SIGNIN_PROVIDERS.map(([k, l, ic]) => `<button type="button" class="prov-btn" data-p="${k}" data-app="${esc(SIGNIN_PROVIDERS.find((x) => x[0] === k)[3] || '')}">${ic} ${esc(tr(l))}</button>`).join('')}</div></label>
    <div id="siAppHint" class="small" style="margin:2px 0 8px"></div>
    <form id="siF" autocomplete="off">${formHtml([{ name: 'email', label: 'Email address *', type: 'email', required: true, value: email, placeholder: 'name@company.com' },
      { name: 'password', label: 'Password *', type: 'password', required: true, attrs: 'autocomplete="new-password"' },
      { name: 'from_name', label: 'Name shown to the recipient', value: company ? (SETTINGS.company_name || '') : ME.name },
      { name: 'read_replies', label: 'Read replies from this mailbox (recognised automatically and stored with the record)', type: 'checkbox', wide: true, value: 1 }])}
      <details id="siAdv" class="small" style="margin-top:6px"><summary>Advanced: server settings (normally found automatically)</summary>
        <div class="form-grid" style="margin-top:6px">${[{ name: 'smtp_host', label: 'Outgoing mail server (SMTP)', placeholder: 'automatic' }, { name: 'smtp_port', label: 'Port', type: 'number' },
          { name: 'smtp_security', label: 'Security', type: 'select', options: [['starttls', 'STARTTLS (usually port 587)'], ['ssl', 'SSL/TLS (usually port 465)'], ['none', 'None (not recommended)']] },
          { name: 'username', label: 'Username (usually your email address)' }, { name: 'imap_host', label: 'Incoming mail server (IMAP)', placeholder: 'automatic' }, { name: 'imap_port', label: 'IMAP port', type: 'number' },
          { name: 'imap_security', label: 'IMAP security', type: 'select', options: [['ssl', 'SSL/TLS (usually port 993)'], ['starttls', 'STARTTLS (usually port 143)'], ['none', 'None (not recommended)']] }].map((f) => field(f)).join('')}</div></details></form>
    <div id="siMsg" class="small" style="margin-top:8px"></div>
    <p class="small muted">${tr('Sign in with your own email address and password. For Gmail and Microsoft, use the "Sign in with…" button above when it is shown — it opens the provider\'s own page, so you do not need an app password. iCloud and Yahoo still need an app password (one tap above). The password is stored encrypted on the main computer.')}</p>
    <details class="small" style="margin-top:8px"><summary>${tr('Or just open your webmail in a window')}</summary>
      <p class="small muted" style="margin:6px 0">${tr('Opens your e-mail provider\'s own website inside FieldPlan. You log in there on the provider\'s page and can read and send straight away. (This does not link the mailbox for automatic FieldPlan e-mails — use the buttons above for that.)')}</p>
      <div class="prov-pick" id="siWebmail"></div></details>
    <p class="small"><a href="/api/mail/guide.pdf" target="_blank" rel="noopener">📄 <b>${tr('Open the step-by-step sign-in guide (PDF)')}</b> ↗</a></p>`,
    onOpen: (el) => {
      const finishOAuth = async (oauthProvider) => {
        const msg = $('#siMsg', el); msg.innerHTML = `<span class="muted">${esc(tr('Opening the sign-in page…'))}</span>`;
        const r = await mailOAuthPopup(oauthProvider, { company, from_name: readForm($('#siF', el)).from_name || '', make_default: false });
        if (r.ok) { m.close(); toast(tr('Signed in'), 'ok'); onDone?.(r); return; }
        if (r.cancelled) { msg.innerHTML = `<span class="muted">${esc(tr('Sign-in was cancelled.'))}</span>`; return; }
        msg.innerHTML = `<span style="color:var(--bad)">✗ ${esc(r.error || tr('Sign in failed'))}</span>`;
      };
      const renderOAuth = () => {
        const box = $('#siOAuth', el); const btns = [];
        if (oauth.google) btns.push(`<button type="button" class="prov-btn sel" data-oauth="google">📧 ${tr('Sign in with Google')} ↗</button>`);
        if (oauth.microsoft) btns.push(`<button type="button" class="prov-btn sel" data-oauth="microsoft">🏢 ${tr('Sign in with Microsoft')} ↗</button>`);
        if (!btns.length) { box.style.display = 'none'; return; }
        box.innerHTML = btns.join('');
        box.style.display = '';
        $$('[data-oauth]', box).forEach((b) => (b.onclick = () => finishOAuth(b.dataset.oauth)));
      };
      fetch('/api/mail/providers', { credentials: 'same-origin' }).then((r) => r.json()).then((d) => { oauth = d.oauth || oauth; renderOAuth(); }).catch(() => {});
      $$('#siProv .prov-btn', el).forEach((b) => (b.onclick = () => {
        provider = b.dataset.p;
        $$('#siProv .prov-btn', el).forEach((x) => x.classList.toggle('sel', x === b));
        const hint = $('#siAppHint', el);
        const name = tr(PROV_LABEL[provider] || '');
        const op = PROV_OAUTH[provider];
        // personal Outlook.com / Hotmail no longer accept a password or app password — only "Sign in with Microsoft"
        const pwBlocked = provider === 'outlook';
        if (op && oauth[op]) hint.innerHTML = `✅ ${tr('For')} <b class="notr">${esc(name)}</b> ${tr('use the "Sign in with…" button above — no app password needed.')}`;
        else if (pwBlocked) hint.innerHTML = `⚠️ <b class="notr">${esc(name)}</b> ${tr('can no longer be added with a password or app password. Ask your administrator to switch on "Sign in with Microsoft".')} <a href="/api/mail/guide.pdf" target="_blank" rel="noopener"><b>${tr('Open the guide')} ↗</b></a>`;
        else if (provider && b.dataset.app) hint.innerHTML = `🔑 <b class="notr">${esc(name)}</b> ${tr('needs an app password.')} <a href="${esc(b.dataset.app)}" target="_blank" rel="noopener"><b>${tr('Create an app password')} ↗</b></a>`;
        else if (provider === '' && b.dataset.p === '') hint.innerHTML = `<span class="muted">${tr('The servers are detected automatically from your email address.')}</span>`;
        else hint.innerHTML = '';
      }));
      // "open your webmail in a window" — the provider's own website, opened inside FieldPlan (stays signed in)
      const WEBMAIL = [['📨 ' + tr('Hotmail / Outlook.com'), 'https://outlook.live.com/mail/'], ['🏢 ' + tr('Outlook (Microsoft 365)'), 'https://outlook.office.com/mail/'], ['📧 Gmail', 'https://mail.google.com/'], ['☁️ iCloud', 'https://www.icloud.com/mail'], ['🟣 Yahoo', 'https://mail.yahoo.com/']];
      const wm = $('#siWebmail', el);
      if (wm) { wm.innerHTML = WEBMAIL.map(([l, u]) => `<button type="button" class="prov-btn" data-wm="${esc(u)}" title="${esc(u)}">${l} ↗</button>`).join(''); $$('[data-wm]', wm).forEach((b) => (b.onclick = () => openWebApp(b.dataset.wm, 'Webmail'))); }
    },
    buttons: [{ label: 'Cancel' }, { label: 'Sign in', cls: 'primary', onClick: async (c, el) => {
      const d = readForm($('#siF', el)); d.read_replies = !!d.read_replies; d.company = company;
      for (const k of Object.keys(d)) if (d[k] === '' || d[k] === null) delete d[k];
      if (provider) d.provider = provider;
      const msg = $('#siMsg', el); msg.innerHTML = `<span class="muted">${esc(tr('Searching the mail servers and testing the connection…'))}</span>`;
      const res = await fetch('/api/mail/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d), credentials: 'same-origin' });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        msg.innerHTML = `<span style="color:var(--bad)">✗ ${esc(tr(r.error || 'Sign in failed'))}</span>`;
        if (r.detected) { for (const k of ['smtp_host', 'smtp_port', 'smtp_security', 'imap_host', 'imap_port', 'imap_security']) { const i = $(`#siF [name="${k}"]`, el); if (i && !i.value && r.detected[k] != null) i.value = r.detected[k]; } if (r.field !== 'password') $('#siAdv', el).open = true; }
        if (r.field) showFieldError(r.field, tr(r.error));
        return;
      }
      c();
      toast(`${tr('Signed in')}: ${r.account.email}${r.reading_replies ? '' : ''}`, 'ok');
      if (r.warnings && r.warnings.length) toast(r.warnings[0], 'error');
      onDone?.(r);
    } }] });
  return m;
}
// the list of linked addresses (several per user), with webmail, default, settings and sign out
async function mailAddressList(el, reload, inline = false) {
  const r = await api.get('/api/mail/accounts');
  el.innerHTML = `${inline ? '<h2>✉ My email addresses</h2><p class="small muted">Sign in with one or more mailboxes. Emails to customers are sent from your default address (★), or choose another one when sending. Replies to all of them are recognised.</p>' : ''}
    ${r.accounts.length ? `<div class="mail-addrs">${r.accounts.map((a) => `<div class="mail-addr" data-id="${a.id}"><div class="grow"><b class="notr">${esc(a.email)}</b> ${a.is_default ? '<span class="badge accepted">★ default</span>' : ''}${a.active ? '' : ' <span class="badge">off</span>'}
        <div class="small muted"><span class="notr">${esc(a.from_name || '')}</span>${a.imap_enabled ? ` · <span>replies are read</span>${a.last_error ? ` · <span style="color:var(--bad)">${esc(a.last_error)}</span>` : ''}` : ''}</div></div>
        <div class="flex wrap">${a.webmail ? `<button class="btn sm" data-webmail="${esc(a.webmail)}" title="Open the mailbox in a window">Webmail ↗</button>` : ''}${a.is_default ? '' : '<button class="btn sm" data-def>★ Make default</button>'}<button class="btn sm" data-edit>Settings</button><button class="btn sm danger" data-out>Sign out</button></div></div>`).join('')}</div>`
      : `<div class="empty">No email address linked yet</div>`}
    <div class="flex wrap" style="margin-top:10px"><button class="btn primary" data-add>＋ ${r.accounts.length ? 'Sign in with another address' : 'Sign in to email'}</button></div>
    ${r.company ? `<p class="small muted" style="margin-top:8px"><span>Without your own address, emails go out from the company account:</span> <b class="notr">${esc(r.company.email)}</b></p>` : ''}`;
  $('[data-add]', el).onclick = () => mailSignIn({ onDone: reload });
  $$('.mail-addr', el).forEach((row) => {
    const a = r.accounts.find((x) => x.id == row.dataset.id);
    if ($('[data-webmail]', row)) $('[data-webmail]', row).onclick = () => openWebApp(a.webmail, a.email);
    if ($('[data-def]', row)) $('[data-def]', row).onclick = async () => { await api.post(`/api/mail/accounts/${a.id}/default`); toast('Default address changed', 'ok'); reload(); };
    $('[data-out]', row).onclick = async () => { if (await yesNo('Sign out of this email address?', `${a.email}: FieldPlan no longer sends from it or reads replies in it. Emails sent earlier stay in the history.`)) { await api.del('/api/mail/accounts/' + a.id); toast('Signed out', 'ok'); reload(); } };
    $('[data-edit]', row).onclick = () => {
      const mm = modal({ title: a.email, wide: true, body: '<div id="maEdit"></div>' });
      mailAccountForm($('#maEdit', mm.el), a, { testBody: { account_id: a.id }, onSave: async (d) => { await api.put('/api/mail/accounts/' + a.id, d); mm.close(); reload(); } });
    };
  });
}
// "Sign in to email" on the Email page: popup with the linked addresses (or straight to signing in)
async function mailAddressesPopup() {
  const r = await api.get('/api/mail/accounts');
  if (!r.accounts.length) return mailSignIn({ onDone: () => mailAddressesPopup() });
  const m = modal({ title: '✉ My email addresses', wide: true, body: '<div id="maList"></div>', buttons: [{ label: 'Close' }] });
  const load = () => mailAddressList($('#maList', m.el), load);
  load();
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
  box.innerHTML = '<div class="panel" id="coMail"></div><div class="panel" id="coOauth"></div><div class="panel" id="mailTpl"></div>';
  const loadAcc = async () => { mailAccountForm($('#coMail'), await api.get('/api/mail/company-account'), { title: '✉ Company email account',
    intro: '<p class="small muted">Used by everyone who has not linked an own mailbox, and for automatic emails. Tip: use a shared address like info@ or administratie@. Each user can link an own mailbox under My account.</p><p><button type="button" class="btn primary" id="coSignin">✉ Sign in with address and password</button> <span class="small muted">or fill in the server details below</span></p>',
    testBody: { which: 'company' }, onSave: async (d) => { await api.put('/api/mail/company-account', d); loadAcc(); }, onDelete: async () => { await api.del('/api/mail/company-account'); loadAcc(); } })
    ; const b = $('#coSignin'); if (b) b.onclick = () => mailSignIn({ company: true, onDone: () => loadAcc() }); };
  loadAcc();
  // one-time setup so staff can sign in to Gmail / Microsoft on the provider's own page (no app password)
  const loadOauth = () => api.get('/api/mail/oauth/config').then((o) => {
    const prov = (key, name, help, secretOptional) => `<details class="tpl-edit" data-prov="${key}"${o[key].configured ? '' : ''}><summary><b>${esc(name)}</b> ${o[key].configured ? '<span class="badge accepted">✓ on</span>' : '<span class="badge">off</span>'}${o[key].env ? ' <span class="badge in_progress">from server</span>' : ''}</summary>
      <p class="small muted">${esc(help)}</p>
      <div class="form-grid">${field({ name: 'client_id', label: 'Client ID', wide: true, value: o[key].client_id })}${field({ name: 'client_secret', label: o[key].has_secret ? 'Client secret (leave empty to keep the saved one)' : (secretOptional ? 'Client secret (optional — leave empty to use PKCE)' : 'Client secret'), type: 'password', wide: true, attrs: 'autocomplete="new-password"', placeholder: o[key].has_secret ? '••••••••' : '' })}</div>
      <div class="flex wrap" style="margin-top:6px"><button type="button" class="btn sm primary" data-save>Save</button>${o[key].has_secret || o[key].client_id ? '<button type="button" class="btn sm danger" data-clear>Remove</button>' : ''}</div></details>`;
    $('#coOauth').innerHTML = `<h2>Sign in with Google / Microsoft (no app password)</h2>
      <p class="small muted">Register a free app once with Google and/or Microsoft, then paste the keys here. After that, everyone can link their mailbox with one click — they sign in on Google's or Microsoft's own page and the account they are already using on this PC is reused. Use this exact redirect URL in both registrations:</p>
      <p><span class="code notr" id="oauthRedir">${esc(o.redirect_uri)}</span> <button type="button" class="btn sm" id="oauthCopy">Copy</button></p>
      <p class="small muted">Tip: link mailboxes on the main computer (the redirect above is then <span class="code">localhost</span>, which Google and Microsoft always allow). On a workstation, use a mailbox that was already linked, or an https address.</p>
      ${prov('google', 'Google / Gmail', 'Google Cloud console → APIs & Services → Credentials → OAuth client ID (type: Web application). Add the redirect URL above. Enable the Gmail API.')}
      ${prov('microsoft', 'Microsoft 365 / Outlook / Hotmail', 'Azure portal → App registrations → New registration (accounts in any organizational directory and personal Microsoft accounts). Without a secret: Authentication → Add a platform → "Mobile and desktop applications", add the redirect URL above, and set "Allow public client flows" to Yes (FieldPlan uses PKCE). With a secret: add the redirect URL as a "Web" platform and create a client secret. API permissions: IMAP.AccessAsUser.All, SMTP.Send, offline_access. Then paste the Application (client) ID here.', true)}`;
    $('#oauthCopy').onclick = () => { navigator.clipboard?.writeText(o.redirect_uri); toast('Copied', 'ok'); };
    $$('#coOauth .tpl-edit').forEach((d) => {
      const key = d.dataset.prov;
      $('[data-save]', d).onclick = async () => { await api.put('/api/mail/oauth/config', { [key + '_client_id']: $('[name=client_id]', d).value.trim(), [key + '_client_secret']: $('[name=client_secret]', d).value }).catch(fail); toast('Saved', 'ok'); loadOauth(); };
      if ($('[data-clear]', d)) $('[data-clear]', d).onclick = async () => { if (await yesNo('Remove this sign-in?', 'Staff will no longer be able to sign in with it on the web page.')) { await api.put('/api/mail/oauth/config', { [key + '_client_id']: '', [key + '_clear_secret']: 1 }).catch(fail); toast('Removed', 'ok'); loadOauth(); } };
    });
  }).catch(() => { $('#coOauth').style.display = 'none'; });
  loadOauth();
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
