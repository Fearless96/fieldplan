/* FieldPlan — mechanic app (mobile / tablet, works in any browser) */
'use strict';
function renderMechanicShell() {
  if ($('#m-body')) { highlightMNav(); return; }
  $('#app').innerHTML = `<div class="m-shell"><div class="m-top"><a class="back hidden" id="mBack" href="#/m/agenda">‹</a><h1 id="mTitle">FieldPlan</h1><button type="button" class="info-btn m-info" title="Information about this screen" onclick="showHelp()">i</button>${ME.role !== 'mechanic' ? '<a class="btn sm" href="#/dashboard">Office</a>' : ''}${avatar(ME.name, ME.color)}</div>
    <div id="m-body"></div>
    <nav class="m-nav"><a href="#/m/agenda"><span class="i">📅</span>Agenda</a><a href="#/m/orders"><span class="i">🛠</span>Work orders</a><a href="#/m/messages" data-perm="chat"><span class="i">💬</span>Messages</a><a href="#/m/manuals"><span class="i">📖</span>Manuals</a><a href="#/m/profile"><span class="i">👤</span>Me</a></nav></div>`;
  highlightMNav();
}
function highlightMNav() { $$('.m-nav a').forEach((a) => a.classList.toggle('active', location.hash.startsWith(a.getAttribute('href')))); }
function mPage(title, back) {
  $('#mTitle').textContent = title;
  $('#mBack').classList.toggle('hidden', !back); if (back) $('#mBack').href = back;
  const b = $('#m-body'); b.innerHTML = ''; window.scrollTo(0, 0); return b;
}

const mState = { week: new Date() };
route(/^#\/m\/agenda$/, async () => {
  const b = mPage('My agenda');
  const s = startOfWeek(mState.week), e = addDays(s, 7);
  const appts = await api.get(`/api/appointments?from=${isoLocal(s)}&to=${isoLocal(e)}`);
  b.innerHTML = `<div class="m-body"><div class="flex"><button class="btn" id="p">◀</button><div class="grow" style="text-align:center"><b>Week ${weekNo(s)}</b><div class="small muted">${fmt.date(isoDate(s))} – ${fmt.date(isoDate(addDays(e, -1)))}</div></div><button class="btn" id="n">▶</button></div>
    ${isoDate(s) !== isoDate(startOfWeek(new Date())) ? '<div style="text-align:center;margin-top:8px"><button class="btn sm" id="t">Back to this week</button></div>' : ''}
    ${agendaListHtml(appts, s, '#/m/wo/')}</div>`;
  $('#p').onclick = () => { mState.week = addDays(mState.week, -7); router(); };
  $('#n').onclick = () => { mState.week = addDays(mState.week, 7); router(); };
  if ($('#t')) $('#t').onclick = () => { mState.week = new Date(); router(); };
  const timer = setInterval(async () => { const fresh = await api.get(`/api/appointments?from=${isoLocal(s)}&to=${isoLocal(e)}`).catch(() => null); if (fresh && !userBusy() && JSON.stringify(fresh) !== JSON.stringify(appts)) router(); }, 60000);
  onCleanup(() => clearInterval(timer));
});

route(/^#\/m\/orders$/, async () => {
  const b = mPage('My work orders');
  const rows = await api.get('/api/workorders');
  const open = rows.filter((w) => ['new', 'planned', 'in_progress'].includes(w.status)), done = rows.filter((w) => !['new', 'planned', 'in_progress'].includes(w.status)).slice(0, 20);
  const card = (w) => `<a class="m-card link" href="#/m/wo/${w.id}"><div class="flex"><b>${esc(w.number)}</b><span class="grow"></span>${badge(w.status)}</div><div style="font-size:15px;margin:3px 0">${esc(w.title)}</div><div class="muted">${esc(w.customer_name || '')}</div><div class="muted">📍 ${esc(w.object_address || '')} ${esc(w.object_city || '')}</div>${w.next_appointment ? `<div class="small">📅 ${fmt.dt(w.next_appointment)}</div>` : ''}</a>`;
  b.innerHTML = `<div class="m-body"><input id="q" placeholder="Search…" style="margin-bottom:8px"><div id="lst"><div class="m-day">Open (${open.length})</div>${open.map(card).join('') || '<div class="muted">No open work orders</div>'}<div class="m-day">Recently completed</div>${done.map(card).join('') || '<div class="muted">—</div>'}</div></div>`;
  $('#q').oninput = () => { const f = $('#q').value.toLowerCase(); $$('#lst .m-card').forEach((c) => c.classList.toggle('hidden', !c.textContent.toLowerCase().includes(f))); };
});

route(/^#\/m\/profile$/, async () => {
  const b = mPage('My account');
  b.innerHTML = `<div class="m-body"><div class="m-card"><div class="flex">${avatar(ME.name, ME.color)}<div><b>${esc(ME.name)}</b><div class="muted">${esc(ME.username)} · ${esc(ROLE_LABEL[ME.role])}</div></div></div></div>
    <div class="m-card"><b>🔐 Signed in until</b><div style="font-size:16px;margin-top:4px">${ME.session_expires ? fmt.dayName(new Date(ME.session_expires)) + ', ' + new Date(ME.session_expires).toTimeString().slice(0, 5) : '—'}</div>
      <div class="small muted">You stay signed in on this device until then. After that you are asked to sign in once again.</div></div>
    <div class="m-card"><b>Appearance</b><div class="flex" style="margin-top:6px">${langSelect()}${themeSelect()}</div></div>
    ${can('picking') ? `<div class="m-card col"><b>📷 Order picking</b><div class="small muted">Scan work orders and items to pick stock from the warehouse.</div><button class="btn" id="pkBadgeM">My scan badge</button><a class="btn primary" href="#/picking">Open picking station</a></div>` : ''}
    <div class="m-card col"><button class="btn primary" onclick="installApp()">📲 Install FieldPlan as app on this phone</button><button class="btn" id="pw">Change password</button><button class="btn danger" id="lo">Log out</button></div>
    <p class="small muted">Tip: add this page to your home screen (browser menu → “Add to Home screen”) to use FieldPlan like an app.</p></div>`;
  $('#pw').onclick = changePassword; $('#lo').onclick = logout;
  const pkb = $('#pkBadgeM'); if (pkb) pkb.onclick = () => badgeDialog(ME.id);
});

// Downscale big phone photos before upload (saves mobile data)
async function compressImage(file, max = 2000) {
  if (!/^image\/(jpeg|png|webp)/.test(file.type)) return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 1.5e6) return file;
    const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

route(/^#\/m\/wo\/(\d+)(?:\?(.*))?$/, async (id, query) => {
  let w = await api.get('/api/workorders/' + id);
  let tab = qs(query).tab || 'info';
  const b = mPage(w.number, ME.role === 'mechanic' ? '#/m/agenda' : '#/workorders/' + id);
  b.innerHTML = `<div class="m-tabs" id="mt"></div><div class="m-body" id="mc"></div>`;
  const drawTabs = () => {
    $('#mt').innerHTML = [['info', 'Info'], ['work', `Work (${w.entries.length})`], ['materials', `Materials (${w.materials.length})`], ['photos', `Photos (${w.attachments.filter((a) => a.kind === 'photo').length})`], ['meas', `Data sheets (${w.measurements.length})`], ['chat', '💬 Chat'], ['history', 'History'], ['sign', w.signed_at ? 'Signed ✓' : 'Sign']]
      .filter(([k]) => ME.role !== 'mechanic' || ({ materials: 'm.materials', photos: 'm.photos', history: 'm.history', sign: 'm.sign', meas: 'm.measurements', chat: 'chat' }[k] ? can({ materials: 'm.materials', photos: 'm.photos', history: 'm.history', sign: 'm.sign', meas: 'm.measurements', chat: 'chat' }[k]) : true))
      .map(([k, l]) => `<a data-k="${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('');
    $$('#mt a').forEach((a) => (a.onclick = () => { tab = a.dataset.k; drawTabs(); show(); }));
  };
  const refresh = async () => { w = await api.get('/api/workorders/' + id); drawTabs(); };
  const bindTimer = (w) => {
    const startBtn = $('#tStart'), stopBtn = $('#tStop');
    if (startBtn) startBtn.onclick = async () => { try { await api.post(`/api/workorders/${w.id}/timer/start`); toast('Timer started', 'ok'); await refresh(); show(); } catch (e) { fail(e); } };
    if (stopBtn) stopBtn.onclick = async () => { try { const r = await api.post(`/api/workorders/${w.id}/timer/stop`); toast(`Timer stopped — ${fmt.num(r.hours_added)} h added`, 'ok'); await refresh(); show(); } catch (e) { fail(e); } };
    clearInterval(window._mTimerTick);
    if (w.my_timer) {
      const upd = () => { const el = $('#tElapsed'); if (!el) return clearInterval(window._mTimerTick); const m = Math.max(0, Math.floor((Date.now() - new Date(w.my_timer.started_at.replace(' ', 'T')).getTime()) / 60000)); el.textContent = `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
      upd(); window._mTimerTick = setInterval(upd, 15000); onCleanup(() => clearInterval(window._mTimerTick));
    }
  };
  const show = async () => {
    const c = $('#mc');
    const o = w.object, cu = w.customer;
    if (tab === 'chat') {
      c.innerHTML = '<div class="m-chat in-tab" id="woc"></div>';
      const r = await api.post(`/api/workorders/${w.id}/chat`);
      await chatView($('#woc'), r.id);
    }
    if (tab === 'meas') {
      c.innerHTML = '<div id="mp"></div>';
      const reload = async () => { await refresh(); measurementsPanel($('#mp'), { list: w.measurements, woId: w.id, canAdd: can('m.measurements') || ME.role !== 'mechanic', canEditFn: (m) => m.user_id === ME.id || can('measurements.edit'), reload }); };
      measurementsPanel($('#mp'), { list: w.measurements, woId: w.id, canAdd: can('m.measurements') || ME.role !== 'mechanic', canEditFn: (m) => m.user_id === ME.id || can('measurements.edit'), reload });
    }
    if (tab === 'info') {
      const custom = parseJson(o?.custom_json);
      const myAppts = w.appointments.filter((a) => a.user_id === ME.id || ME.role !== 'mechanic');
      c.innerHTML = `${holdBanner(w.customer_on_hold, cu?.name)}<div class="m-card"><div class="flex"><b style="font-size:16px">${esc(w.title)}</b><span class="grow"></span>${badge(w.status)}</div><div class="muted small">${esc(w.order_type)} · priority ${esc(w.priority)}${w.reference ? ' · ref ' + esc(w.reference) : ''}</div>
        ${w.description ? `<div style="margin-top:8px;white-space:pre-wrap">${esc(w.description)}</div>` : ''}</div>
        ${myAppts.length ? `<div class="m-card"><b>Planned</b>${myAppts.map((a) => `<div>📅 ${fmt.dayName(new Date(a.start))}, ${fmt.time(a.start)}–${fmt.time(a.end)} <span class="muted">(${esc(a.user_name)})</span>${a.notes ? `<div class="small">📝 ${nl2br(a.notes)}</div>` : ''}${a.planner_note ? `<div class="small note-planner">📌 ${nl2br(a.planner_note)}</div>` : ''}</div>`).join('')}</div>` : ''}
        ${o ? `<div class="m-card"><b>📍 ${esc(o.name)}</b><div>${esc(o.address)}, ${esc(o.zip)} ${esc(o.city)}</div>
          <div class="flex wrap" style="margin-top:8px"><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${o.address} ${o.zip} ${o.city}`)}">🧭 Navigate</a>${o.contact_phone ? `<a class="btn" href="tel:${esc(o.contact_phone)}">📞 ${esc(o.contact_name || 'Call')}</a>` : ''}</div>
          ${o.access_info ? `<div class="internal" style="margin-top:10px"><span class="lbl">🔑 Access</span>${nl2br(o.access_info)}</div>` : ''}
          <div class="kv small" style="margin-top:10px">${[['Type', o.object_type], ['Brand', o.brand], ['Model', o.model], ['Serial no.', o.serial_number], ['Installed', fmt.date(o.install_date)], ['Warranty until', fmt.date(o.warranty_until)], ...Object.entries(custom)].filter(([, v]) => v).map(([k, v]) => `<div>${esc(k)}</div><div>${esc(v)}</div>`).join('')}</div>
          ${o.notes ? `<div class="small" style="margin-top:8px;white-space:pre-wrap">${esc(o.notes)}</div>` : ''}</div>` : ''}
        ${cu ? `<div class="m-card"><b>👤 ${esc(cu.name)}</b>${cu.contact ? `<div>${esc(cu.contact)}</div>` : ''}<div class="flex wrap" style="margin-top:6px">${cu.phone ? `<a class="btn sm" href="tel:${esc(cu.phone)}">📞 ${esc(cu.phone)}</a>` : ''}${cu.email ? `<a class="btn sm" href="mailto:${esc(cu.email)}">✉ Email</a>` : ''}</div></div>` : ''}
        <div id="vaultBox"></div>
        <div class="m-card"><b>Colleagues on this job</b><div class="flex wrap" style="margin-top:6px">${w.mechanics.map((m) => `${avatar(m.name, m.color)} ${esc(m.name)}`).join(' ') || '—'}</div></div>
        ${w.attachments.filter((a) => a.kind !== 'photo').length ? `<div class="m-card"><b>Documents</b>${w.attachments.filter((a) => a.kind !== 'photo').map((a) => `<div><a href="/files/${a.id}" target="_blank">${FILE_ICON(a)} ${esc(a.original_name)}</a></div>`).join('')}</div>` : ''}
        ${['new', 'planned'].includes(w.status) ? '<button class="btn primary lg" id="start" style="width:100%;justify-content:center">▶ Start work</button>' : ''}`;
      if (can('m.vault') || can('vault.view')) api.get(`/api/workorders/${w.id}/vault`).then((list) => {
        if (!list.length || !$('#vaultBox')) return;
        $('#vaultBox').innerHTML = `<div class="m-card" style="border-left:5px solid var(--warn)"><b>🔑 Codes & passwords for this location</b></div>${list.map(vaultCard).join('')}`;
        bindVaultCards($('#vaultBox'), list);
      }).catch(() => {});
      if ($('#start')) $('#start').onclick = async () => { try { await api.post(`/api/workorders/${w.id}/timer/start`); } catch (e) { await api.post(`/api/workorders/${w.id}/status`, { status: 'in_progress' }); } await refresh(); tab = 'work'; drawTabs(); show(); };
    }
    if (tab === 'work') {
      const mine = w.entries.find((e) => e.user_id === ME.id && e.work_date === todayIso());
      const travelItemMode = SETTINGS.travel_mode === 'item';
      c.innerHTML = `${timerHtml(w)}<div id="others"></div>
        <form class="m-card" id="ef"><h3 id="efTitle">${mine ? 'Edit my entry for today' : 'Add my work'}</h3><input type="hidden" name="id">
          <label class="f"><span>Date</span><input type="date" name="work_date" value="${todayIso()}"></label>
          <div class="grid2" style="gap:8px"><label class="f"><span>Start</span><input type="time" name="start_time" step="900"></label><label class="f"><span>End</span><input type="time" name="end_time" step="900"></label></div>
          <div class="grid2" style="gap:8px"><label class="f"><span>Hours worked</span><input type="number" step="0.25" min="0" max="24" inputmode="decimal" name="hours" placeholder="from start/end"></label>
            ${travelItemMode
              ? '<label class="f"><span>Travel (trips)</span><input type="number" step="1" min="0" max="20" inputmode="numeric" name="travel_items" placeholder="0"></label>'
              : '<label class="f"><span>Travel hours</span><input type="number" step="0.25" min="0" max="24" inputmode="decimal" name="travel_hours"></label>'}</div>
          <div class="grid2" style="gap:8px"><label class="f"><span>Parking hours</span><input type="number" step="0.25" min="0" max="24" inputmode="decimal" name="parking_hours" placeholder="0"></label><div></div></div>
          <label class="f"><span>✅ Work carried out — <b>the customer sees this</b></span><textarea name="work_text" rows="5" placeholder="Describe what you did…"></textarea></label>
          <label class="f"><span>🔒 Internal notes — <b>only visible in the office system, never to the customer</b></span><textarea name="internal_text" class="internal-ta" rows="3" placeholder="Advice, remarks for the office, follow-up work, parts to order…"></textarea></label>
          <div class="flex"><button class="btn primary grow" style="justify-content:center">💾 Save</button><button type="button" class="btn hidden" id="efNew">New entry</button></div></form>
        ${w.status === 'in_progress' ? '<button class="btn ok lg" id="done" style="width:100%;justify-content:center;margin-top:6px">✓ Work finished → customer signature</button>' : ''}`;
      const f = $('#ef');
      bindTimer(w);
      const fill = (e) => { for (const k of ['id', 'work_date', 'start_time', 'end_time', 'hours', 'travel_hours', 'travel_items', 'parking_hours', 'work_text', 'internal_text']) { const inp = $(`[name=${k}]`, f); if (inp) inp.value = e?.[k] ?? (k === 'work_date' ? todayIso() : ''); } $('#efTitle').textContent = e ? `Edit my entry of ${fmt.date(e.work_date)}` : 'Add my work'; $('#efNew').classList.toggle('hidden', !e); };
      fill(mine);
      autoHours(f);
      $('#efNew').onclick = () => fill(null);
      const drawOthers = () => {
        $('#others').innerHTML = w.entries.length ? w.entries.map((e) => `<div class="m-card" style="border-left:5px solid ${esc(e.user_color)}"><div class="flex small"><b>${esc(e.user_name)}${e.user_id === ME.id ? ' (me)' : ''}</b><span class="muted">${fmt.date(e.work_date)} ${e.start_time ? esc(e.start_time) + '–' + esc(e.end_time || '') : ''} · ${fmt.num(e.hours)} h${e.travel_hours ? ' + ' + fmt.num(e.travel_hours) + ' h travel' : ''}${e.travel_items ? ' + ' + fmt.num(e.travel_items) + '× travel' : ''}${e.parking_hours ? ' + ' + fmt.num(e.parking_hours) + ' h parking' : ''}</span><span class="grow"></span>${e.user_id === ME.id ? `<button class="btn sm" data-ed="${e.id}">Edit</button>` : ''}</div>
          <div style="white-space:pre-wrap;margin-top:4px">${esc(e.work_text) || '<span class="muted">—</span>'}</div>${e.admin_text ? '<div class="small muted">✎ shortened by the office for the customer</div>' : ''}
          ${e.internal_text ? `<div class="internal"><span class="lbl">🔒 My internal note</span>${nl2br(e.internal_text)}</div>` : ''}</div>`).join('') : `<div class="muted" style="margin-bottom:8px">${can('m.colleagues') || ME.role !== 'mechanic' ? 'Nobody has registered work yet.' : 'You have not registered work yet.'}</div>`;
        $$('[data-ed]').forEach((bt) => (bt.onclick = () => { fill(w.entries.find((e) => e.id == bt.dataset.ed)); f.scrollIntoView({ behavior: 'smooth' }); }));
      };
      drawOthers();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const d = readForm(f); const eid = d.id; delete d.id;
        if (!d.work_text && !d.hours) return toast('Enter the work carried out and/or hours', 'error');
        try { if (eid) await api.put('/api/entries/' + eid, d); else { const r = await api.post(`/api/workorders/${w.id}/entries`, d); $('[name=id]', f).value = r.id; } toast('Saved', 'ok'); await refresh(); drawOthers(); fill(w.entries.find((e) => e.id == (eid || $('[name=id]', f).value))); } catch (er) { fail(er); }
      };
      if ($('#done')) $('#done').onclick = () => { tab = 'sign'; drawTabs(); show(); };
      // Live: show what colleagues write without disturbing my form
      clearInterval(window._mWorkTimer);
      const timer = window._mWorkTimer = setInterval(async () => { if (tab !== 'work') return clearInterval(timer); const fresh = await api.get('/api/workorders/' + id).catch(() => null); if (fresh && JSON.stringify(fresh.entries) !== JSON.stringify(w.entries)) { w = fresh; drawTabs(); drawOthers(); } }, 15000);
      onCleanup(() => clearInterval(timer));
    }
    if (tab === 'materials') {
      const favs = await cached('favs', '/api/items').then((items) => items.filter((i) => i.favorite && !i.is_labour));
      c.innerHTML = `<div class="m-card"><div class="flex"><b class="grow">Materials used</b></div>${w.materials.map((m) => `<div class="flex" style="border-bottom:1px solid var(--line);padding:8px 0"><div class="grow"><b>${fmt.num(m.qty)} ${esc(m.unit || '')}</b> ${esc(m.description)}<div class="small muted">${esc(m.user_name || '')}</div></div>${m.user_id === ME.id ? `<button class="btn sm" data-q="${m.id}" data-v="${m.qty}">±</button><button class="btn sm danger" data-del="${m.id}">✕</button>` : ''}</div>`).join('') || '<div class="muted">No materials yet</div>'}</div>
        <div class="m-card col"><button class="btn primary" id="db">📦 Add from item list</button><button class="btn" id="free">✎ Add free text material</button></div>
        ${favs.length ? `<div class="m-card"><b>Quick add (favourites)</b><div class="flex wrap" style="margin-top:6px">${favs.map((i) => `<button class="btn sm" data-fav="${i.id}">+ ${esc(i.name)}</button>`).join('')}</div></div>` : ''}`;
      const add = async (body) => { await api.post(`/api/workorders/${w.id}/materials`, body); await refresh(); show(); toast('Added', 'ok'); };
      $('#db').onclick = async () => { const it = await pickItem(); if (it) add({ item_id: it.id, qty: it.qty }); };
      $('#free').onclick = () => modal({ title: 'Free material', body: `<form>${formHtml([{ name: 'description', label: 'Description', wide: true }, { name: 'qty', label: 'Qty', type: 'number', value: 1 }, { name: 'unit', label: 'Unit', value: 'pcs' }])}</form>`, buttons: [{ label: 'Cancel' }, { label: 'Add', cls: 'primary', onClick: async (cl, m) => { await add(readForm($('form', m))); cl(); } }] });
      $$('[data-fav]').forEach((bt) => (bt.onclick = () => add({ item_id: Number(bt.dataset.fav), qty: 1 })));
      $$('[data-del]').forEach((bt) => (bt.onclick = async () => { await api.del('/api/materials/' + bt.dataset.del); await refresh(); show(); }));
      $$('[data-q]').forEach((bt) => (bt.onclick = async () => { const v = prompt('Quantity', bt.dataset.v); if (v !== null && !isNaN(Number(v.replace(',', '.')))) { await api.put('/api/materials/' + bt.dataset.q, { qty: Number(v.replace(',', '.')) }); await refresh(); show(); } }));
    }
    if (tab === 'photos') {
      const photos = w.attachments.filter((a) => a.kind === 'photo');
      c.innerHTML = `<div class="m-card col"><label class="btn primary lg" style="justify-content:center">📷 Take photo<input type="file" accept="image/*" capture="environment" multiple class="hidden" id="cam"></label>
        <label class="btn" style="justify-content:center">🖼 Choose photos / files<input type="file" multiple class="hidden" id="gal"></label><input id="cap" placeholder="Caption (optional)"></div>
        <div class="photo-grid">${photos.map((p) => `<div class="ph" data-id="${p.id}" style="background-image:url('/files/${p.id}')"><div class="by">${esc(p.uploaded_by_name || '')}${p.caption ? ' · ' + esc(p.caption) : ''}</div></div>`).join('')}</div>${photos.length ? '' : '<div class="muted">No photos yet</div>'}`;
      const up = async (files, kind) => {
        const fd = new FormData();
        for (const f of files) fd.append('files', await compressImage(f));
        fd.append('kind', kind); if ($('#cap').value) fd.append('caption', $('#cap').value);
        toast('Uploading…'); await api('POST', `/api/attachments/workorder/${w.id}`, fd); toast('Uploaded', 'ok'); await refresh(); show();
      };
      $('#cam').onchange = (e) => up(e.target.files, 'photo').catch(fail);
      $('#gal').onchange = (e) => up(e.target.files, [...e.target.files].every((f) => f.type.startsWith('image/')) ? 'photo' : 'file').catch(fail);
      $$('.ph[data-id]').forEach((p) => (p.onclick = () => viewFile(photos.find((x) => x.id == p.dataset.id))));
    }
    if (tab === 'history') {
      c.innerHTML = '<div class="m-card">Loading…</div>';
      if (!w.object_id) { c.innerHTML = '<div class="m-card muted">No location linked to this work order.</div>'; return; }
      const hist = (await api.get(`/api/objects/${w.object_id}/history`)).filter((h) => h.id !== w.id);
      c.innerHTML = `<div class="m-card"><b>History of ${esc(w.object?.name)}</b><div style="margin-top:10px">${historyHtml(hist, { office: false })}</div></div>`;
    }
    if (tab === 'sign') {
      const rep = w.customer_report || [];
      const totH = rep.reduce((s, e) => s + (e.hours || 0), 0), totT = rep.reduce((s, e) => s + (e.travel_hours || 0), 0);
      const totP = rep.reduce((s, e) => s + (e.parking_hours || 0), 0), totTi = rep.reduce((s, e) => s + (e.travel_items || 0), 0);
      c.innerHTML = `<div class="m-card"><h2 style="margin-bottom:4px">Work order ${esc(w.number)}</h2><div>${esc(w.title)}</div><div class="muted">${esc(cu?.name || '')}${o ? ' · ' + esc(o.address) + ', ' + esc(o.city) : ''}</div></div>
        <div class="m-card"><b>Work carried out</b>${rep.map((e) => `<div style="border-bottom:1px solid var(--line);padding:8px 0"><div class="small muted">${esc(e.user_name)} · ${fmt.date(e.work_date)} · ${fmt.num(e.hours)} h</div><div style="white-space:pre-wrap">${esc(e.text)}</div></div>`).join('') || '<div class="muted">No work registered yet</div>'}
          <div class="flex" style="margin-top:8px;font-size:16px"><b class="grow">Total hours</b><b>${fmt.num(totH)} h</b></div>${totT ? `<div class="flex"><span class="grow">Travel time</span><span>${fmt.num(totT)} h</span></div>` : ''}${totTi ? `<div class="flex"><span class="grow">Travel</span><span>${fmt.num(totTi)}×</span></div>` : ''}${totP ? `<div class="flex"><span class="grow">Parking</span><span>${fmt.num(totP)} h</span></div>` : ''}</div>
        ${w.materials.length ? `<div class="m-card"><b>Materials used</b>${w.materials.map((m) => `<div>${fmt.num(m.qty)} ${esc(m.unit || '')} — ${esc(m.description)}</div>`).join('')}</div>` : ''}
        ${w.signed_at ? `<div class="m-card"><b>✓ Signed by ${esc(w.signed_name)}</b><div class="muted small">${fmt.dt(w.signed_at)}</div>${w.signed_remarks ? `<div>${nl2br(w.signed_remarks)}</div>` : ''}<img src="${w.signature_data}" style="max-width:100%;margin-top:8px;border:1px solid var(--line);border-radius:6px"><button class="btn sm" id="resign" style="margin-top:8px">Sign again</button></div>` : ''}
        <div class="m-card ${w.signed_at ? 'hidden' : ''}" id="sigBox"><b>Customer approval</b><p class="small muted">By signing, the customer confirms the work and hours above.</p>
          <label class="f"><span>Name of the customer *</span><input id="sn" autocomplete="off" value="${esc(cu?.contact || '')}"></label>
          <label class="f"><span>Remarks of the customer (optional)</span><textarea id="sr" rows="2"></textarea></label>
          <span class="small muted">Signature *</span><canvas class="sigpad" id="pad"></canvas>
          <div class="flex" style="margin-top:8px"><button class="btn" id="clr">Clear</button><button class="btn ok grow" id="sgn" style="justify-content:center">✍ Sign & complete</button></div></div>
        <div class="m-card"><label class="check" style="font-size:15px"><input type="checkbox" id="copied" ${w.copied_by_customer ? 'checked' : ''}> 📄 The customer took a copy of the work order</label>${w.copied_by_customer && w.copied_at ? `<div class="small muted">Marked ${esc(fmt.dt(w.copied_at))}${w.copied_by_name ? ' by ' + esc(w.copied_by_name) : ''}</div>` : ''}</div>
        <a class="btn" target="_blank" href="/print/workorder/${w.id}" style="width:100%;justify-content:center">🖨 View / print work order</a>`;
      if ($('#copied')) $('#copied').onclick = async (e) => { try { await api.post(`/api/workorders/${w.id}/copied`, { value: e.target.checked }); toast('Saved', 'ok'); await refresh(); } catch (er) { fail(er); e.target.checked = !e.target.checked; } };
      let pad;
      const initPad = () => { pad = signaturePad($('#pad')); };
      if (!w.signed_at) initPad();
      if ($('#resign')) $('#resign').onclick = () => { $('#sigBox').classList.remove('hidden'); initPad(); };
      $('#clr').onclick = () => pad?.clear();
      $('#sgn').onclick = async () => {
        if (!$('#sn').value.trim()) return toast('Please enter the name of the customer', 'error');
        if (!pad || pad.isEmpty()) return toast('Please let the customer sign', 'error');
        try { await api.post(`/api/workorders/${w.id}/sign`, { name: $('#sn').value.trim(), remarks: $('#sr').value, signature: pad.toDataURL() }); toast('Signed — thank you!', 'ok'); await refresh(); show(); } catch (e) { fail(e); }
      };
    }
  };
  drawTabs(); show();
});

// Work timer card (mechanic): shows a Start button, or a running clock with a Stop button.
function timerHtml(w) {
  if (w.my_timer) return `<div class="m-card" style="border-left:5px solid var(--ok)"><div class="flex"><div><b>⏱ Timer running</b><div class="small muted">since ${esc(w.my_timer.started_at.slice(11, 16))} · <span id="tElapsed">…</span> · counts in 15-min blocks</div></div><span class="grow"></span><button class="btn danger" id="tStop">⏹ Stop</button></div></div>`;
  return `<div class="m-card"><div class="flex"><div><b>⏱ Work timer</b><div class="small muted">Start the clock; time is added in 15-minute blocks and stops automatically when the customer signs.</div></div><span class="grow"></span><button class="btn primary" id="tStart">▶ Start timer</button></div></div>`;
}
