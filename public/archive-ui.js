/* FieldPlan — archive (Data → Archive), archive buttons on records, and passwords linked to a work order */
'use strict';
const ARCHIVE_PAGES = [[/^#\/workorders\/(\d+)/, 'workorder', '/api/workorders/'], [/^#\/quotes\/(\d+)/, 'quote', '/api/quotes/'], [/^#\/invoices\/(\d+)/, 'invoice', '/api/invoices/'],
  [/^#\/customers\/(\d+)/, 'customer', '/api/customers/'], [/^#\/objects\/(\d+)/, 'object', '/api/objects/']];
const ARCHIVE_URL = { workorder: '#/workorders/', quote: '#/quotes/', invoice: '#/invoices/', customer: '#/customers/', object: '#/objects/' };

route(/^#\/archive(?:\?(.*))?$/, async (query) => {
  let type = new URLSearchParams(query || '').get('type') || 'workorder';
  let folder = 'all'; // 'all' | 'none' | <folder id>
  const el = page('Archive', '<button class="btn" id="arRun">🗄 Archive finished records now</button>');
  el.innerHTML = `<p class="small muted">Archived records are hidden from the normal lists but stay complete: open them, print them or restore them with one click. Global search still finds them. Make your own <b>folders</b> to group archived records (for example per year, project or reason).</p>
    <div class="tabs" id="arT"></div><div class="ar-folders" id="arF"></div><div class="toolbar"><input id="arQ" placeholder="Search in the archive…" style="max-width:340px"></div><div id="arC"></div>`;
  let folders = [];
  const load = async () => {
    const r = await api.get(`/api/archive?type=${type}&folder=${folder}&q=${encodeURIComponent($('#arQ').value)}`);
    folders = r.folders || [];
    tabs($('#arT'), Object.entries(r.types).map(([k, l]) => [k, l, r.counts[k]]), type, (k) => { type = k; load(); });
    // folder chips: All · Unsorted · each custom folder · manage
    const chip = (key, label, n, color) => `<button class="ar-chip ${folder == key ? 'on' : ''}" data-folder="${key}" ${color ? `style="--fc:${esc(color)}"` : ''}>${color ? '<span class="ar-dot"></span>' : ''}${esc(label)}${n != null ? ` <span class="ar-n">${n}</span>` : ''}</button>`;
    $('#arF').innerHTML = chip('all', tr('All'), null) + chip('none', tr('Unsorted'), r.unsorted)
      + folders.map((f) => chip(String(f.id), f.name, f.count, f.color)).join('')
      + `<button class="ar-chip ar-add" id="arNewF" title="${tr('New folder')}">＋ ${tr('New folder')}</button>`
      + (folders.length ? `<button class="ar-chip" id="arManage" title="${tr('Manage folders')}">⚙</button>` : '');
    $$('[data-folder]', $('#arF')).forEach((b) => (b.onclick = () => { folder = b.dataset.folder; load(); }));
    $('#arNewF').onclick = () => newFolder(load);
    if ($('#arManage')) $('#arManage').onclick = () => manageFolders(folders, load);
    const folderSel = (x) => `<select class="ar-move" data-id="${x.id}" title="${tr('Move to a folder')}"><option value="">${tr('Unsorted')}</option>${folders.map((f) => `<option value="${f.id}" ${x.archive_folder == f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
    $('#arC').innerHTML = `<div class="panel flush">${r.rows.length ? `<table class="list"><thead><tr><th>${esc(r.types[type])}</th><th>Customer</th><th>Status</th><th>Folder</th><th>Archived</th><th></th></tr></thead><tbody>
      ${r.rows.map((x) => `<tr><td><a href="${ARCHIVE_URL[type]}${x.id}"><b>${esc(x.title)}</b></a></td><td>${esc(x.customer_name || '')}</td><td>${x.status ? (STATUS_LABEL[x.status] ? badge(x.status) : esc(x.status)) : ''}</td><td>${folderSel(x)}</td><td class="small">${fmt.dt(x.archived_at)}</td>
      <td><button class="btn sm" data-restore="${x.id}">↩ Restore</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing archived here</div>'}</div>`;
    $$('[data-restore]').forEach((b) => (b.onclick = async () => { await api.post(`/api/archive/${type}/${b.dataset.restore}`, { archive: false }); toast('Restored', 'ok'); load(); }));
    $$('.ar-move', $('#arC')).forEach((s) => (s.onchange = async () => { await api.post(`/api/archive/${type}/${s.dataset.id}/folder`, { folder_id: s.value || null }).catch(fail); toast(tr('Moved'), 'ok'); load(); }));
  };
  $('#arQ').oninput = debounce(load);
  $('#arRun').onclick = async () => {
    const days = Number(SETTINGS.auto_archive_days) || 90;
    if (!(await confirmBox(`Archive everything that is finished for more than ${days} days: invoiced / cancelled work orders, paid invoices and accepted / rejected / expired quotations?`, 'Archive'))) return;
    const r = await api.post('/api/archive-run', { days }).catch(fail);
    if (r) { toast(`Archived: ${r.workorder} work orders, ${r.invoice} invoices, ${r.quote} quotations`, 'ok'); load(); }
  };
  load();
});

const ARCHIVE_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#64748b'];
function folderForm(f) {
  return `<label class="field"><span>${tr('Folder name')}</span><input id="afName" maxlength="60" value="${esc(f ? f.name : '')}" placeholder="${tr('e.g. 2025, Project X, Warranty')}"></label>
    <div class="field"><span>${tr('Colour')}</span><div class="ar-colors">${ARCHIVE_COLORS.map((c) => `<button type="button" class="ar-cbtn ${((f && f.color) || ARCHIVE_COLORS[0]) === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}</div></div>`;
}
function wireColors(root) {
  let color = root.querySelector('.ar-cbtn.on')?.dataset.c || ARCHIVE_COLORS[0];
  $$('.ar-cbtn', root).forEach((b) => (b.onclick = () => { $$('.ar-cbtn', root).forEach((x) => x.classList.remove('on')); b.classList.add('on'); color = b.dataset.c; }));
  return () => color;
}
async function newFolder(done) {
  const m = modal({ title: tr('New folder'), body: folderForm(null),
    buttons: [{ label: tr('Cancel') }, { label: tr('Create'), cls: 'primary', onClick: async (close, bg) => {
      const name = $('#afName', bg).value.trim();
      if (!name) { toast(tr('Please enter a name'), 'error'); return; }
      const color = bg.querySelector('.ar-cbtn.on')?.dataset.c || ARCHIVE_COLORS[0];
      await api.post('/api/archive/folders', { name, color }).catch(fail);
      close(); toast(tr('Folder created'), 'ok'); done();
    } }] });
  wireColors(m.el);
  $('#afName', m.el).focus();
}
function manageFolders(folders, done) {
  const m = modal({ title: tr('Manage folders'), wide: true,
    body: `<table class="list"><tbody>${folders.map((f) => `<tr data-id="${f.id}"><td style="width:100%"><b>${esc(f.name)}</b> <span class="small muted">${f.count} ${tr('records')}</span></td>
      <td><button class="btn sm" data-ren="${f.id}">✎ ${tr('Rename')}</button></td><td><button class="btn sm danger" data-del="${f.id}">🗑</button></td></tr>`).join('')}</tbody></table>`,
    buttons: [{ label: tr('Close') }] });
  $$('[data-ren]', m.el).forEach((b) => (b.onclick = () => {
    const f = folders.find((x) => x.id == b.dataset.ren);
    const rm = modal({ title: tr('Rename folder'), body: folderForm(f),
      buttons: [{ label: tr('Cancel') }, { label: tr('Save'), cls: 'primary', onClick: async (close, bg) => {
        const name = $('#afName', bg).value.trim();
        if (!name) { toast(tr('Please enter a name'), 'error'); return; }
        const color = bg.querySelector('.ar-cbtn.on')?.dataset.c || ARCHIVE_COLORS[0];
        await api.put(`/api/archive/folders/${f.id}`, { name, color }).catch(fail);
        close(); m.close(); toast(tr('Saved'), 'ok'); done();
      } }] });
    wireColors(rm.el);
  }));
  $$('[data-del]', m.el).forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox(tr('Delete this folder? The records in it are kept and move back to Unsorted.'), tr('Delete'), 'danger'))) return;
    await api.del(`/api/archive/folders/${b.dataset.del}`).catch(fail);
    m.close(); toast(tr('Folder deleted'), 'ok'); done();
  }));
}

// archive / restore button + banner on the record itself
new MutationObserver(() => {
  if (!ME || ME.role === 'mechanic') return;
  const actions = $('#main .page-head .actions');
  if (!actions || actions.dataset.arch) return;
  for (const [re, type, url] of ARCHIVE_PAGES) {
    const m = location.hash.match(re); if (!m) continue;
    actions.dataset.arch = '1';
    api.get(url + m[1]).then((rec) => {
      if (!rec || !document.body.contains(actions)) return;
      if (rec.archived_at) {
        const bn = document.createElement('div'); bn.className = 'internal archived-banner';
        bn.innerHTML = `🗄 <b>Archived</b> on ${fmt.dt(rec.archived_at)} — hidden from the normal lists.`;
        $('#pc')?.prepend(bn);
      }
      if (!can('archive')) return;
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = rec.archived_at ? '↩ Restore from archive' : '🗄 Archive';
      b.onclick = async () => {
        const on = !rec.archived_at;
        const open = (type === 'invoice' && !['paid', 'draft'].includes(rec.status)) || (type === 'workorder' && ['new', 'planned', 'in_progress'].includes(rec.status));
        if (on && !(await confirmBox(`${open ? 'This is not finished yet. ' : ''}Archive it? It disappears from the normal lists${type === 'customer' ? ' together with the locations of this customer' : ''}; you can restore it from Data → Archive.`, 'Archive'))) return;
        await api.post(`/api/archive/${type}/${m[1]}`, { archive: on });
        toast(on ? 'Archived' : 'Restored', 'ok'); router();
      };
      actions.appendChild(b);
    }).catch(() => {});
    break;
  }
}).observe(document.documentElement, { childList: true, subtree: true });

// Settings: automatic archiving (saved with the normal Save settings button)
new MutationObserver(() => {
  const form = document.getElementById('sf');
  if (!form || !location.hash.startsWith('#/settings') || document.getElementById('archBox')) return;
  const p = document.createElement('div'); p.className = 'panel'; p.id = 'archBox';
  p.innerHTML = `<h2>Archive</h2>${formHtml([{ name: 'auto_archive_days', label: 'Archive finished records automatically after … days (0 = off)', type: 'number', value: SETTINGS.auto_archive_days || 0 },
    '<div class="wide small muted">Finished = work orders invoiced or cancelled, invoices paid, quotations accepted / rejected / expired. Archived records can always be restored under Data → Archive.</div>'])}`;
  form.appendChild(p);
}).observe(document.documentElement, { childList: true, subtree: true });

// ---------- passwords for this job (work order, office side) ----------
new MutationObserver(() => {
  if (!ME || ME.role === 'mechanic' || !can('vault.view')) return;
  const m = location.hash.match(/^#\/workorders\/(\d+)/); if (!m) return;
  const form = document.getElementById('wf');
  if (!form || document.getElementById('woVault')) return;
  const col = form.nextElementSibling; if (!col) return;
  const box = document.createElement('div'); box.className = 'panel'; box.id = 'woVault';
  col.appendChild(box);
  const load = async () => {
    const list = await api.get(`/api/workorders/${m[1]}/vault`);
    const linkable = list.filter((e) => e.linkable), general = list.filter((e) => !e.linkable);
    box.innerHTML = `<div class="panel-head"><h2>🔑 Passwords for this job</h2><div class="actions">${can('vault.edit') ? '<a class="btn sm" href="#/vault">Password vault</a>' : ''}</div></div>
      <p class="small muted">Tick what the mechanic(s) on this job may see. Only passwords of <b>this work address</b> can be shared; the mechanic sees them in the app on this work order (every view is logged).</p>
      ${linkable.length ? `<div>${linkable.map((e) => `<label class="check"><input type="checkbox" value="${e.id}" ${e.linked ? 'checked' : ''} ${can('workorders.edit') ? '' : 'disabled'}> <b>${esc(e.title)}</b> <span class="small muted">${esc(e.category || '')}${e.username ? ' · ' + esc(e.username) : ''}</span>${e.visibility === 'mechanics' ? ' <span class="badge sent" title="Shared with all mechanics on jobs at this address">always shared</span>' : ''}</label>`).join('')}</div>
        ${can('workorders.edit') ? '<button class="btn sm primary" id="wvSave" style="margin-top:8px">Save</button>' : ''}` : '<div class="empty small">No passwords stored for this address yet.</div>'}
      ${general.length ? `<p class="small muted" style="margin-top:8px">Stored for the customer in general (not linked to an address, so not visible to mechanics): ${general.map((e) => esc(e.title)).join(', ')}</p>` : ''}`;
    if ($('#wvSave', box)) $('#wvSave', box).onclick = async () => {
      const ids = $$('input[type=checkbox]:checked', box).map((i) => Number(i.value));
      await api.put(`/api/workorders/${m[1]}/vault-links`, { entry_ids: ids }).catch(fail);
      toast('Shared passwords saved', 'ok'); load();
    };
  };
  load().catch(() => box.remove());
}).observe(document.documentElement, { childList: true, subtree: true });
