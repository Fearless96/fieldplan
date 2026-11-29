/* FieldPlan — manuals (knowledge base) and password vault */
'use strict';

// ---------- small, safe markdown renderer for manuals ----------
function md(src) {
  const inline = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '<code class="code">$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|#\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(src || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) { close(); out.push(`<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`); }
    else if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return `<div class="md">${out.join('')}</div>`;
}

// ---------- manuals ----------
function articleEditor(a, after) {
  modal({ title: a.id ? 'Edit manual' : 'New manual / article', wide: true,
    body: `<form id="af">${formHtml([{ name: 'title', label: 'Title *', required: true, wide: true }, { name: 'category', label: 'Category', attrs: 'list="mcats"', placeholder: 'e.g. Somfy, Installation, Safety, FieldPlan manual' },
      { name: 'audience', label: 'Who can read it', type: 'select', empty: false, options: [['all', 'Everyone (also mechanics)'], ['office', 'Office only']] }, { name: 'pinned', label: 'Pin at the top', type: 'checkbox' }], a)}
      <datalist id="mcats"></datalist>
      <div class="flex" style="margin:4px 0"><b class="grow">Text</b><span class="small muted"># heading · **bold** · - list · 1. steps · [link](https://…)</span><button type="button" class="btn sm" id="pvBtn">Preview</button></div>
      <textarea name="body" id="abody" style="min-height:300px">${esc(a.body || '')}</textarea><div id="apv" class="panel hidden" style="margin-top:8px"></div></form>
      ${a.id ? '<h3 style="margin-top:14px">Attachments (PDF manuals, drawings, …)</h3><div id="aatt"></div>' : '<p class="small muted">Save first to add attachments such as PDF manuals.</p>'}`,
    onOpen: async (m) => {
      $('#pvBtn', m).onclick = () => { const p = $('#apv', m); p.classList.toggle('hidden'); p.innerHTML = md($('#abody', m).value); };
      const cats = [...new Set((await api.get('/api/manuals')).map((x) => x.category).filter(Boolean))];
      $('#mcats', m).innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
      if (a.id) attachmentsPanel($('#aatt', m), 'manual', a.id);
    },
    buttons: [...(a.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox('Delete this article?', 'Delete', 'danger')) { await api.del('/api/manuals/' + a.id); c(); go(ME.role === 'mechanic' ? '#/m/manuals' : '#/manuals'); } } }] : []),
      { label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, m) => {
        const d = readForm($('#af', m));
        if (a.id) await api.put('/api/manuals/' + a.id, d); else a.id = (await api.post('/api/manuals', d)).id;
        c(); toast('Saved', 'ok'); after(a.id);
      } }] });
}
async function manualsView(container, { id, base, mobile }) {
  const q = container.dataset.q || '';
  // without connection: search in the manuals stored on the device
  const list = await api.get('/api/manuals?q=' + encodeURIComponent(q)).catch(async () => {
    const all = await api.get('/api/manuals').catch(() => []);
    const f = q.toLowerCase();
    return all.filter((a) => !f || `${a.title} ${a.category || ''}`.toLowerCase().includes(f));
  });
  const art = id ? await api.get('/api/manuals/' + id).catch(() => null) : null;
  const groups = {};
  for (const a of list) (groups[a.category || 'General'] ||= []).push(a);
  const listHtml = `<input id="mq" placeholder="Search in manuals…" value="${esc(q)}" style="margin-bottom:10px">
    ${Object.entries(groups).map(([g, items]) => `<div class="m-day" style="margin-top:8px">${esc(g)}</div>${items.map((a) => `<a class="man-item ${art?.id === a.id ? 'active' : ''}" href="${base}/${a.id}">${a.pinned ? '📌 ' : ''}${esc(a.title)}${a.audience === 'office' ? ' <span class="badge">office</span>' : ''}</a>`).join('')}`).join('') || '<div class="empty">No manuals found</div>'}`;
  const artHtml = art ? `<div class="flex"><span class="small muted grow">${esc(art.category || '')} · updated ${fmt.dt(art.updated_at)}${art.updated_by_name ? ' by ' + esc(art.updated_by_name) : ''}</span>${can('manuals.edit') ? '<button class="btn sm" id="medit">Edit</button>' : ''}</div>
      <h1 style="margin:6px 0 10px">${esc(art.title)}</h1>${md(art.body)}
      ${art.attachments.length ? `<h3>Attachments</h3>${art.attachments.map((f) => `<div><a href="/files/${f.id}" target="_blank">${FILE_ICON(f)} ${esc(f.original_name)}</a> <span class="small muted">${fmt.size(f.size)}</span></div>`).join('')}` : ''}`
    : '<div class="empty">Choose a manual on the left</div>';
  if (mobile) container.innerHTML = id ? `<div class="m-card">${artHtml}</div>` : `<div class="m-card">${listHtml}</div>`;
  else container.innerHTML = `<div class="man-wrap"><div class="panel man-list">${listHtml}</div><div class="panel man-art">${artHtml}</div></div>`;
  const mq = $('#mq', container);
  if (mq) mq.oninput = debounce(() => { container.dataset.q = mq.value; manualsView(container, { id, base, mobile }).then(() => { const n = $('#mq', container); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300);
  if ($('#medit', container)) $('#medit', container).onclick = () => articleEditor(art, () => manualsView(container, { id, base, mobile }));
}
route(/^#\/manuals(?:\/(\d+))?$/, async (id) => {
  const el = page('Manuals', can('manuals.edit') ? '<button class="btn primary" id="newArt">+ New manual</button>' : '');
  await manualsView(el, { id: id ? Number(id) : null, base: '#/manuals' });
  if ($('#newArt')) $('#newArt').onclick = () => articleEditor({ audience: 'all' }, (nid) => go('#/manuals/' + nid));
});
route(/^#\/m\/manuals(?:\/(\d+))?$/, async (id) => {
  const b = mPage(id ? 'Manual' : 'Manuals', id ? '#/m/manuals' : null);
  b.innerHTML = '<div class="m-body" id="mm"></div>';
  await manualsView($('#mm'), { id: id ? Number(id) : null, base: '#/m/manuals', mobile: true });
});

// ---------- password vault ----------
const VAULT_CATS = ['Wi-Fi', 'Alarm code', 'Key box / gate code', 'Website / portal', 'Device / installation', 'Supplier', 'Other'];
function genPassword(n = 16) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*?-_';
  const r = new Uint32Array(n); crypto.getRandomValues(r);
  return Array.from(r, (x) => chars[x % chars.length]).join('');
}
async function copyText(t, what = 'Copied') { try { await navigator.clipboard.writeText(t); toast(what + ' to clipboard', 'ok'); } catch { prompt('Copy:', t); } }
async function revealEntry(e, box) {
  const r = await api.post(`/api/vault/${e.id}/reveal`);
  box.innerHTML = `<div class="flex"><span class="code vault-secret">${esc(r.secret) || '<span class="muted">(no password)</span>'}</span>${r.secret ? '<button class="btn sm" data-copy>Copy</button>' : ''}</div>${r.notes ? `<div class="small" style="white-space:pre-wrap;margin-top:6px">${esc(r.notes)}</div>` : ''}`;
  if ($('[data-copy]', box)) $('[data-copy]', box).onclick = () => copyText(r.secret, 'Password copied');
  // hide the password again after 30 seconds
  setTimeout(() => {
    if (!document.body.contains(box)) return;
    box.innerHTML = '<span class="muted small">Hidden again for safety.</span> <button class="btn sm" data-again>Show again</button>';
    $('[data-again]', box).onclick = () => revealEntry(e, box).catch(fail);
  }, 30000);
}
function vaultCard(e) {
  return `<div class="m-card vault-card" data-vid="${e.id}"><div class="flex wrap"><b>🔑 ${esc(e.title)}</b><span class="badge">${esc(e.category || 'Other')}</span><span class="grow"></span>${e.visibility === 'mechanics' ? '<span class="badge sent">mechanics</span>' : ''}</div>
    <div class="kv small" style="margin-top:6px">${e.username ? `<div>Username</div><div><b>${esc(e.username)}</b> <button class="btn sm" data-copyuser>Copy</button></div>` : ''}${e.url ? `<div>Address</div><div><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.url)}</a></div>` : ''}
    ${e.object_name || e.customer_name ? `<div>For</div><div>${esc(e.object_name || '')}${e.object_name && e.customer_name ? ' · ' : ''}${esc(e.customer_name || '')}</div>` : ''}</div>
    <div class="vault-box" style="margin-top:6px">${e.has_secret || e.has_notes ? '<button class="btn sm primary" data-show>👁 Show password</button> <span class="small muted">(viewing is logged)</span>' : '<span class="muted small">No password stored</span>'}</div>
    <div class="flex" data-acts style="margin-top:6px"></div></div>`;
}
function bindVaultCards(root, list, { onEdit, onLog } = {}) {
  $$('.vault-card', root).forEach((card) => {
    const e = list.find((x) => x.id == card.dataset.vid);
    if ($('[data-show]', card)) $('[data-show]', card).onclick = () => revealEntry(e, $('.vault-box', card)).catch(fail);
    if ($('[data-copyuser]', card)) $('[data-copyuser]', card).onclick = () => copyText(e.username, 'Username copied');
    const acts = $('[data-acts]', card);
    if (onEdit && can('vault.edit')) { acts.insertAdjacentHTML('beforeend', '<button class="btn sm" data-edit>Edit</button>'); $('[data-edit]', acts).onclick = () => onEdit(e); }
    if (onLog && ME.role === 'admin') { acts.insertAdjacentHTML('beforeend', '<button class="btn sm" data-log>Access log</button>'); $('[data-log]', acts).onclick = () => onLog(e); }
  });
}
async function vaultEditor(e, after) {
  modal({ title: e.id ? 'Edit password' : 'New password / code', wide: true,
    body: `<form id="vf">${formHtml([{ name: 'title', label: 'Title *', required: true, placeholder: 'e.g. Wi-Fi shop, alarm Bakkerij Jansen' }, { name: 'category', label: 'Category', attrs: 'list="vcats"' },
      { name: 'username', label: 'Username / account' }, { name: 'url', label: 'Website / address' },
      '<label class="f"><span>Password / code</span><div class="flex"><input name="secret" id="vsec" type="password" autocomplete="new-password" placeholder="' + (e.id ? 'leave empty to keep the current one' : '') + '"><button type="button" class="btn sm" id="vshow">👁</button><button type="button" class="btn sm" id="vgen">Generate</button></div></label>',
      { name: 'visibility', label: 'Who can see it', type: 'select', empty: false, options: [['office', 'Office only'], ['mechanics', 'Also mechanics who have a job at this location']] },
      { name: 'customer_id', label: 'Customer', type: 'select', options: [] }, { name: 'object_id', label: 'Location / object', type: 'select', options: [] },
      { name: 'notes', label: 'Notes (stored encrypted)', type: 'textarea', wide: true, placeholder: e.has_notes ? 'leave empty to keep the current notes' : '' }], { ...e, secret: '', notes: '' })}
      <datalist id="vcats">${VAULT_CATS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></form>`,
    onOpen: async (m) => {
      await customerObjectSelects($('#vf', m), e);
      $('#vshow', m).onclick = () => { const i = $('#vsec', m); i.type = i.type === 'password' ? 'text' : 'password'; };
      $('#vgen', m).onclick = () => { const i = $('#vsec', m); i.value = genPassword(); i.type = 'text'; };
    },
    buttons: [...(e.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox(`Delete "${e.title}" from the vault?`, 'Delete', 'danger')) { await api.del('/api/vault/' + e.id); c(); after(); } } }] : []),
      { label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, m) => {
        const d = readForm($('#vf', m));
        if (e.id && !d.secret) delete d.secret;
        if (e.id && !d.notes) delete d.notes;
        d.customer_id = d.customer_id || null; d.object_id = d.object_id || null;
        if (e.id) await api.put('/api/vault/' + e.id, d); else await api.post('/api/vault', d);
        c(); toast('Saved (encrypted)', 'ok'); after();
      } }] });
}
function vaultLog(e) {
  api.get(`/api/vault/${e.id}/log`).then((rows) => modal({ title: `Access log — ${e.title}`, wide: true,
    body: `<table class="list"><tbody>${rows.map((r) => `<tr><td class="nowrap">${fmt.dt(r.created_at)}</td><td>${esc(r.user_name || '?')}</td><td>${esc(r.action)}</td><td class="small muted">${esc(r.ip)}</td></tr>`).join('') || '<tr><td class="empty">No activity</td></tr>'}</tbody></table>`, buttons: [{ label: 'Close' }] })).catch(fail);
}
route(/^#\/vault$/, async () => {
  const el = page('Password vault', can('vault.edit') ? '<button class="btn primary" id="vnew">+ New password</button>' : '');
  el.innerHTML = `<div class="toolbar"><input id="vq" placeholder="Search title, customer, location…" style="max-width:340px"><span class="grow"></span><span class="small muted">🔒 Stored encrypted · every view is logged</span></div><div class="vault-grid" id="vl"></div>`;
  const load = async () => {
    const list = await api.get('/api/vault?q=' + encodeURIComponent($('#vq').value));
    $('#vl').innerHTML = list.map(vaultCard).join('') || '<div class="empty">No passwords stored yet</div>';
    bindVaultCards($('#vl'), list, { onEdit: (e) => vaultEditor(e, load), onLog: vaultLog });
  };
  $('#vq').oninput = debounce(load);
  if ($('#vnew')) $('#vnew').onclick = () => vaultEditor({ visibility: 'office' }, load);
  load();
});
