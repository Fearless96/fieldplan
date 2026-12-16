/* FieldPlan — building classification occupants, feature requests, account key */
'use strict';

const BUILDING_CLASS_LABEL = { office: 'Office building', housing: 'Housing building (apartments)', care: 'Care home', school: 'School' };
function buildingClassLabel(k) { return BUILDING_CLASS_LABEL[k] || ''; }

// occupant / unit contacts for housing buildings (each apartment has its own occupant)
async function objectContactsPanel(host, objectId) {
  const canEdit = can('objects.edit');
  const render = async () => {
    const rows = await api.get(`/api/objects/${objectId}/contacts`);
    host.innerHTML = `<div class="panel"><div class="flex" style="justify-content:space-between"><h2>Occupants / units</h2>${canEdit ? '<button class="btn sm" id="ocAdd">+ Add occupant</button>' : ''}</div>
      <p class="small muted">Each apartment has its own occupant and contact details. You can also create a separate work order per unit.</p>
      ${rows.length ? `<table class="list"><thead><tr><th>Unit</th><th>Name</th><th>Phone</th><th>Email</th><th>Notes</th>${canEdit ? '<th></th>' : ''}</tr></thead><tbody>
        ${rows.map((r) => `<tr><td><b>${esc(r.unit_label || '')}</b></td><td>${esc(r.name || '')}</td><td>${r.phone ? `<a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>` : ''}</td><td>${r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}</td><td class="small">${esc(r.notes || '')}</td>${canEdit ? `<td class="r nowrap"><button class="btn sm" data-edit="${r.id}">Edit</button> <button class="btn sm danger" data-del="${r.id}">✕</button></td>` : ''}</tr>`).join('')}
      </tbody></table>` : '<div class="empty">No occupants added yet</div>'}
      ${canEdit ? `<div style="margin-top:10px"><a class="btn sm primary" href="#/workorders/new?object=${objectId}">+ Work order for a unit</a></div>` : ''}</div>`;
    if ($('#ocAdd')) $('#ocAdd').onclick = () => editContact({});
    $$('[data-edit]', host).forEach((b) => (b.onclick = async () => editContact((await api.get(`/api/objects/${objectId}/contacts`)).find((x) => x.id === Number(b.dataset.edit)))));
    $$('[data-del]', host).forEach((b) => (b.onclick = async () => { if (await confirmBox('Remove this occupant?', 'Remove', 'danger')) { await api.del('/api/object-contacts/' + b.dataset.del); render(); } }));
  };
  const editContact = (r) => modal({ title: r.id ? 'Edit occupant' : 'Add occupant', body: `<form id="ocF">${formHtml([
      { name: 'unit_label', label: 'Unit / apartment', value: r.unit_label, placeholder: 'e.g. Apt 3B' },
      { name: 'name', label: 'Occupant name', value: r.name },
      { name: 'phone', label: 'Phone', type: 'tel', value: r.phone }, { name: 'email', label: 'Email', type: 'email', value: r.email },
      { name: 'notes', label: 'Notes', type: 'textarea', value: r.notes, wide: true }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, bg) => { const d = readForm($('#ocF', bg)); try { if (r.id) await api.put('/api/object-contacts/' + r.id, d); else await api.post(`/api/objects/${objectId}/contacts`, d); close(); render(); } catch (e) { toast(e.message, 'error'); } } }] });
  render();
}

// ---------- request a feature ----------
route(/^#\/feature-request$/, async () => {
  const el = page('Request a feature');
  let key = {};
  try { key = await api.get('/api/account-key'); } catch {}
  el.innerHTML = `<div class="grid2"><div class="panel"><h2>Request a new function</h2>
    <p class="small muted">Tell us what you would like FieldPlan to do. Your request goes to the developer, together with your account key so they know which company it came from.</p>
    <form id="frF">${formHtml([
      { name: 'title', label: 'Short title *', required: true, wide: true },
      { name: 'category', label: 'Area', type: 'select', options: [['', '—'], ['workorders', 'Work orders'], ['planning', 'Planning'], ['finance', 'Finance / invoicing'], ['purchasing', 'Purchasing'], ['mobile', 'Mechanic app'], ['reports', 'Reports / documents'], ['other', 'Other']] },
      { name: 'detail', label: 'Describe what you need *', required: true, type: 'textarea', rows: 7, wide: true }])}</form>
    <button class="btn primary" id="frSend">Send request</button></div>
    <div class="panel"><h2>Your account key</h2><p style="font-size:20px;font-family:monospace;letter-spacing:2px;background:var(--panel-2);padding:10px;text-align:center;border-radius:6px">${esc(key.account_key || '—')}</p>
    <p class="small muted">This key is unique to your FieldPlan installation. It is sent with every feature request so your company can be identified. Requests are sent to <b>${esc(key.support_email || '')}</b>.</p></div></div>`;
  $('#frSend').onclick = async () => {
    let d; try { d = readForm($('#frF')); } catch (e) { return toast(e.message, 'error'); }
    try {
      const r = await api.post('/api/feature-request', d);
      if (r.sent) modal({ title: 'Thank you!', body: '<p>Your feature request has been sent to the developer. Thank you for helping improve FieldPlan.</p>', buttons: [{ label: 'OK', cls: 'primary', onClick: (c) => { c(); go('#/dashboard'); } }] });
      else modal({ title: 'Request saved', body: `<p>Your request has been saved. This installation has no outgoing email set up, so please send it yourself:</p><p><a class="btn primary" href="${esc(r.mailto)}">✉ Open email to send</a></p><p class="small muted">It is pre-filled and includes your account key ${esc(r.account_key)}.</p>`, buttons: [{ label: 'Close', cls: 'primary', onClick: (c) => { c(); go('#/dashboard'); } }] });
    } catch (e) { toast(e.message, 'error'); }
  };
});
