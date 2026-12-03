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

// ---------- manuals (with folders, e.g. per brand and per type of system) ----------
const MAN_OPEN_KEY = 'fp-man-open';
const manOpen = () => { try { return new Set(JSON.parse(localStorage.getItem(MAN_OPEN_KEY) || '[]')); } catch { return new Set(); } };
const saveManOpen = (s) => { try { localStorage.setItem(MAN_OPEN_KEY, JSON.stringify([...s])); } catch {} };
const isPdfUrl = (u) => /\.pdf($|\?)/i.test(u || '');
function folderOptions(folders, parent = null, depth = 0) {
  return folders.filter((f) => (f.parent_id || null) === parent).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((f) => [[f.id, '  '.repeat(depth) + (depth ? '└ ' : '') + f.name], ...folderOptions(folders, f.id, depth + 1)]);
}
function folderPathOf(folders, id) { const out = []; let f = folders.find((x) => x.id === id); let g = 0; while (f && g++ < 20) { out.unshift(f); f = folders.find((x) => x.id === f.parent_id); } return out; }
function articleEditor(a, after) {
  api.get('/api/manual-folders').catch(() => []).then((folders) => modal({ title: a.id ? 'Edit manual' : 'New manual / article', wide: true,
    body: `<form id="af">${formHtml([{ name: 'title', label: 'Title *', required: true, wide: true },
      { name: 'folder_id', label: 'Folder', type: 'select', empty: '— no folder —', options: folderOptions(folders) },
      { name: 'audience', label: 'Who can read it', type: 'select', empty: false, options: [['all', 'Everyone (also mechanics)'], ['office', 'Office only']] },
      { name: 'source_url', label: 'Link to the manufacturer manual (optional)', placeholder: 'https://… (PDF or download page)', wide: true }, { name: 'pinned', label: 'Pin at the top', type: 'checkbox' }], a)}
      <div class="flex" style="margin:4px 0"><b class="grow">Text</b><span class="small muted"># heading · **bold** · - list · 1. steps · [link](https://…)</span><button type="button" class="btn sm" id="pvBtn">Preview</button></div>
      <textarea name="body" id="abody" style="min-height:260px">${esc(a.body || '')}</textarea><div id="apv" class="panel hidden" style="margin-top:8px"></div></form>
      ${a.id ? '<h3 style="margin-top:14px">Attachments (PDF manuals, drawings, …)</h3><div id="aatt"></div>' : '<p class="small muted">Save first to add attachments such as PDF manuals.</p>'}`,
    onOpen: (m) => {
      $('#pvBtn', m).onclick = () => { const p = $('#apv', m); p.classList.toggle('hidden'); p.innerHTML = md($('#abody', m).value); };
      if (a.id) attachmentsPanel($('#aatt', m), 'manual', a.id);
    },
    buttons: [...(a.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox('Delete this article?', 'Delete', 'danger')) { await api.del('/api/manuals/' + a.id); c(); go(ME.role === 'mechanic' ? '#/m/manuals' : '#/manuals'); } } }] : []),
      { label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, m) => {
        const d = readForm($('#af', m)); d.folder_id = d.folder_id ? Number(d.folder_id) : null;
        if (a.id) await api.put('/api/manuals/' + a.id, d); else a.id = (await api.post('/api/manuals', d)).id;
        c(); toast('Saved', 'ok'); after(a.id);
      } }] }));
}
function folderDialog({ folder = null, parent_id = null, folders, after }) {
  modal({ title: folder ? 'Folder' : 'New folder', body: `<form id="fdF">${formHtml([{ name: 'name', label: 'Name *', required: true, value: folder?.name || '', placeholder: 'e.g. Somfy, Motors, Sensors, Installation' },
      { name: 'parent_id', label: 'Inside folder', type: 'select', empty: '— top level —', options: folderOptions(folders).filter(([id]) => !folder || id !== folder.id), value: folder ? folder.parent_id || '' : parent_id || '' }])}</form>`,
    buttons: [...(folder ? [{ label: 'Delete folder', cls: 'danger', onClick: async (c) => { if (await confirmBox(`Delete the folder "${folder.name}"? The manuals and subfolders in it are NOT deleted; they move one level up.`, 'Delete folder', 'danger')) { await api.del('/api/manual-folders/' + folder.id); c(); after(); } } }] : []),
      { label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, el) => { const d = readForm($('#fdF', el)); d.parent_id = d.parent_id ? Number(d.parent_id) : null; if (folder) await api.put('/api/manual-folders/' + folder.id, d); else await api.post('/api/manual-folders', d); c(); toast('Saved', 'ok'); after(); } }] });
}
async function manualsView(container, { id, base, mobile }) {
  const q = container.dataset.q || '';
  // without connection: search in the manuals stored on the device
  const list = await api.get('/api/manuals?q=' + encodeURIComponent(q)).catch(async () => {
    const all = await api.get('/api/manuals').catch(() => []);
    const f = q.toLowerCase();
    return all.filter((a) => !f || `${a.title} ${a.category || ''}`.toLowerCase().includes(f));
  });
  const folders = await api.get('/api/manual-folders').catch(() => []);
  const art = id ? await api.get('/api/manuals/' + id).catch(() => null) : null;
  const edit = can('manuals.edit');
  const open = manOpen();
  if (art?.folder_id) for (const f of folderPathOf(folders, art.folder_id)) open.add(f.id);
  const item = (a, showPath) => `<a class="man-item ${art?.id === a.id ? 'active' : ''}" href="${base}/${a.id}">${a.pinned ? '📌 ' : ''}${a.files ? '📕 ' : a.source_url ? '🔗 ' : ''}<span>${esc(a.title)}</span>${a.audience === 'office' ? ' <span class="badge">office</span>' : ''}${showPath && a.folder_id ? `<div class="small muted">${folderPathOf(folders, a.folder_id).map((f) => esc(f.name)).join(' › ')}</div>` : ''}</a>`;
  const countIn = (fid) => { let n = list.filter((a) => a.folder_id === fid).length; for (const ch of folders.filter((f) => f.parent_id === fid)) n += countIn(ch.id); return n; };
  const tree = (parent, depth) => folders.filter((f) => (f.parent_id || null) === parent).sort((a, b) => a.name.localeCompare(b.name)).map((f) => {
    const isOpen = open.has(f.id);
    const arts = list.filter((a) => a.folder_id === f.id);
    return `<div class="man-folder" data-fid="${f.id}"><div class="man-fhead" style="padding-left:${depth * 14}px"><span class="man-tw">${isOpen ? '▾' : '▸'}</span>📁 <b class="grow notr">${esc(f.name)}</b><span class="small muted">${countIn(f.id)}</span>${edit && !mobile ? `<button class="btn sm man-fact" data-fmenu="${f.id}" title="Folder actions">⋯</button>` : ''}</div>
      ${isOpen ? `<div class="man-fbody" style="padding-left:${depth * 14 + 14}px">${tree(f.id, depth + 1)}${arts.map((a) => item(a)).join('')}${!arts.length && !folders.some((x) => x.parent_id === f.id) ? '<div class="small muted" style="padding:4px 8px">empty</div>' : ''}</div>` : ''}</div>`;
  }).join('');
  const loose = list.filter((a) => !a.folder_id || !folders.some((f) => f.id === a.folder_id));
  const listHtml = `<input id="mq" placeholder="Search in manuals…" value="${esc(q)}" style="margin-bottom:8px">
    ${edit && !mobile ? `<div class="flex wrap" style="margin-bottom:8px"><button class="btn sm" id="mNewF">＋ Folder</button><button class="btn sm" id="mLib" title="Add the folders with manuals of Somfy, WAREMA, Vestamatic, Tedsen, Halenco, Zisco and Defa Controls">🏭 Manufacturer manuals</button></div>` : ''}
    ${q ? (list.map((a) => item(a, true)).join('') || '<div class="empty">No manuals found</div>')
      : `${tree(null, 0)}${loose.length ? `<div class="m-day" style="margin-top:8px">${folders.length ? 'Not in a folder' : 'Manuals'}</div>${loose.map((a) => item(a)).join('')}` : ''}${!list.length && !folders.length ? '<div class="empty">No manuals yet</div>' : ''}`}`;
  const crumbs = art?.folder_id ? folderPathOf(folders, art.folder_id).map((f) => esc(f.name)).join(' › ') : '';
  const saved = art ? art.attachments.some((f) => f.mime === 'application/pdf') : false;
  const artHtml = art ? `<div class="flex wrap"><span class="small muted grow">${crumbs ? `📁 <span class="notr">${crumbs}</span> · ` : ''}<span>updated</span> ${fmt.dt(art.updated_at)}${art.updated_by_name ? ' · ' + esc(art.updated_by_name) : ''}</span>${edit ? '<button class="btn sm" id="mmove">Move</button><button class="btn sm" id="medit">Edit</button>' : ''}</div>
      <h1 style="margin:6px 0 10px">${esc(art.title)}</h1>
      ${art.source_url ? `<div class="flex wrap" style="margin-bottom:10px"><a class="btn sm primary" href="${esc(art.source_url)}" target="_blank" rel="noopener">${isPdfUrl(art.source_url) ? '📕 Open manufacturer manual (PDF)' : '🔗 Open manufacturer page'}</a>${edit && isPdfUrl(art.source_url) && !saved ? '<button class="btn sm" id="mfetch" title="Download the PDF onto the main computer, so it also opens without internet (also for mechanics)">⬇ Save offline copy</button>' : ''}${saved ? '<span class="badge accepted">✓ offline copy saved</span>' : ''}</div>` : ''}
      ${md(art.body)}
      ${art.attachments.length ? `<h3>Attachments</h3>${art.attachments.map((f) => `<div><a href="/files/${f.id}" target="_blank">${FILE_ICON(f)} ${esc(f.original_name)}</a> <span class="small muted">${fmt.size(f.size)}</span></div>`).join('')}` : ''}`
    : '<div class="empty">Choose a manual on the left</div>';
  if (mobile) container.innerHTML = id ? `<div class="m-card">${crumbs ? `<div class="small muted" style="margin-bottom:4px">📁 <span class="notr">${crumbs}</span></div>` : ''}${artHtml.replace(/<div class="flex wrap"><span class="small muted grow">[\s\S]*?<\/div>/, '')}</div>` : `<div class="m-card">${listHtml}</div>`;
  else container.innerHTML = `<div class="man-wrap"><div class="panel man-list">${listHtml}</div><div class="panel man-art">${artHtml}</div></div>`;
  const reload = () => manualsView(container, { id, base, mobile });
  const mq = $('#mq', container);
  if (mq) mq.oninput = debounce(() => { container.dataset.q = mq.value; manualsView(container, { id, base, mobile }).then(() => { const n = $('#mq', container); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300);
  $$('.man-fhead', container).forEach((h) => (h.onclick = (e) => { if (e.target.closest('[data-fmenu]')) return; const fid = Number(h.parentNode.dataset.fid); const s = manOpen(); s.has(fid) ? s.delete(fid) : s.add(fid); saveManOpen(s); reload(); }));
  $$('[data-fmenu]', container).forEach((b) => (b.onclick = () => {
    const f = folders.find((x) => x.id == b.dataset.fmenu);
    modal({ title: '📁 ' + f.name, body: `<div class="flex wrap"><button class="btn" data-a="new">＋ New manual here</button><button class="btn" data-a="sub">＋ Subfolder</button><button class="btn" data-a="edit">Rename / move</button><button class="btn" data-a="pdf" title="Download all manufacturer PDFs in this folder onto the main computer">⬇ Save offline copies of all PDFs</button></div><div id="fmRes" class="small" style="margin-top:8px"></div>`,
      buttons: [{ label: 'Close' }], onOpen: (m) => $$('[data-a]', m).forEach((x) => (x.onclick = async () => {
        const a = x.dataset.a;
        if (a === 'new') { m.remove(); articleEditor({ audience: 'all', folder_id: f.id }, (nid) => go(`${base}/${nid}`)); }
        if (a === 'sub') { m.remove(); folderDialog({ parent_id: f.id, folders, after: () => { const s = manOpen(); s.add(f.id); saveManOpen(s); reload(); } }); }
        if (a === 'edit') { m.remove(); folderDialog({ folder: f, folders, after: reload }); }
        if (a === 'pdf') { $('#fmRes', m).textContent = tr('Downloading…'); x.disabled = true; const r = await api.post(`/api/manual-folders/${f.id}/fetch-pdfs`).catch(fail); x.disabled = false;
          if (r) { $('#fmRes', m).innerHTML = `✓ ${r.saved} <span>saved</span> · ${r.already} <span>already saved</span>${r.failed.length ? `<div style="color:var(--bad)">✗ ${r.failed.map((y) => esc(y.title) + ': ' + esc(tr(y.error))).join('<br>')}</div>` : ''}`; } }
      })) });
  }));
  if ($('#mNewF', container)) $('#mNewF', container).onclick = () => folderDialog({ folders, after: reload });
  if ($('#mLib', container)) $('#mLib', container).onclick = async () => {
    if (!(await confirmBox('Add the folder "Manufacturers" with links to the manuals of Somfy, WAREMA, Vestamatic and Tedsen, and folders for Halenco, Zisco and Defa Controls? Manuals that are already there are not added twice.', 'Add'))) return;
    const r = await api.post('/api/manuals/library'); const s = manOpen(); s.add(r.folder_id); saveManOpen(s); toast(`${r.added} ${tr('manuals added')}`, 'ok'); reload();
  };
  if ($('#medit', container)) $('#medit', container).onclick = () => articleEditor(art, reload);
  if ($('#mmove', container)) $('#mmove', container).onclick = () => modal({ title: 'Move to folder', body: `<form id="mvF">${formHtml([{ name: 'folder_id', label: 'Folder', type: 'select', empty: '— no folder —', options: folderOptions(folders), value: art.folder_id || '' }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Move', cls: 'primary', onClick: async (c, el) => { await api.put(`/api/manuals/${art.id}/folder`, { folder_id: Number(readForm($('#mvF', el)).folder_id) || null }); c(); toast('Moved', 'ok'); reload(); } }] });
  if ($('#mfetch', container)) $('#mfetch', container).onclick = async (e) => { e.target.disabled = true; e.target.textContent = tr('Downloading…'); const r = await api.post(`/api/manuals/${art.id}/fetch-pdf`).catch((er) => { fail(er); return null; }); if (r) toast('Offline copy saved', 'ok'); reload(); };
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
// Share a link: use the device share sheet (phone) if available, otherwise open an email draft with the link.
async function shareLink(url, title = 'FieldPlan') {
  const text = `${tr('Open FieldPlan here')}: ${url}`;
  if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;
}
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
    ${e.object_name || e.customer_name ? `<div>For</div><div>${esc(e.object_name || '')}${e.object_name && e.customer_name ? ' · ' : ''}${esc(e.customer_name || '')}</div>` : ''}${e.person_name ? `<div>Person</div><div>👤 <b class="notr">${esc(e.person_name)}</b>${e.visibility === 'personal' ? ' <span class="badge">personal</span>' : ''}</div>` : ''}</div>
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
      { name: 'visibility', label: 'Who can see it', type: 'select', empty: false, options: [['office', 'Office only'], ['mechanics', 'Also mechanics who have a job at this location'], ['personal', 'Personal — only this person (and admin)']] },
      '<div class="wide small muted">Link a password to a <b>subject</b> (a customer or location) and/or to a <b>person</b>. Choose <b>Personal</b> for someone\'s own login that only they should see.</div>',
      { name: 'customer_id', label: 'Customer', type: 'select', options: [] }, { name: 'object_id', label: 'Location / object', type: 'select', options: [] },
      { name: 'user_id', label: 'Person', type: 'select', empty: '— no person —', options: [] },
      { name: 'notes', label: 'Notes (stored encrypted)', type: 'textarea', wide: true, placeholder: e.has_notes ? 'leave empty to keep the current notes' : '' }], { ...e, secret: '', notes: '' })}
      <datalist id="vcats">${VAULT_CATS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></form>`,
    onOpen: async (m) => {
      await customerObjectSelects($('#vf', m), e);
      const people = await api.get('/api/people').catch(() => []);
      const ps = $('[name=user_id]', m); if (ps) ps.innerHTML = '<option value="">— no person —</option>' + people.map((p) => `<option value="${p.id}" ${p.id == e.user_id ? 'selected' : ''}>${esc(p.name)}${p.role === 'mechanic' ? ' (mechanic)' : ''}</option>`).join('');
      $('#vshow', m).onclick = () => { const i = $('#vsec', m); i.type = i.type === 'password' ? 'text' : 'password'; };
      $('#vgen', m).onclick = () => { const i = $('#vsec', m); i.value = genPassword(); i.type = 'text'; };
    },
    buttons: [...(e.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox(`Delete "${e.title}" from the vault?`, 'Delete', 'danger')) { await api.del('/api/vault/' + e.id); c(); after(); } } }] : []),
      { label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, m) => {
        const d = readForm($('#vf', m));
        if (e.id && !d.secret) delete d.secret;
        if (e.id && !d.notes) delete d.notes;
        d.customer_id = d.customer_id || null; d.object_id = d.object_id || null; d.user_id = d.user_id || null;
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
  el.innerHTML = `<div class="toolbar"><input id="vq" placeholder="Start typing a title, customer, location or person…" style="max-width:360px"><select id="vpf" style="max-width:220px"><option value="">Everyone / all people</option></select><span class="grow"></span><span class="small muted">🔒 Stored encrypted · every view is logged</span></div><div class="vault-grid" id="vl"></div>`;
  api.get('/api/people').then((pl) => { const s2 = $('#vpf'); if (s2) s2.insertAdjacentHTML('beforeend', pl.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')); }).catch(() => {});
  const load = async () => {
    const list = await api.get(`/api/vault?q=${encodeURIComponent($('#vq').value)}${$('#vpf').value ? '&user_id=' + $('#vpf').value : ''}`);
    $('#vl').innerHTML = list.map(vaultCard).join('') || '<div class="empty">No passwords stored yet</div>';
    bindVaultCards($('#vl'), list, { onEdit: (e) => vaultEditor(e, load), onLog: vaultLog });
  };
  $('#vq').oninput = debounce(load); $('#vpf').onchange = load;
  if ($('#vnew')) $('#vnew').onclick = () => vaultEditor({ visibility: 'office' }, load);
  load();
});
