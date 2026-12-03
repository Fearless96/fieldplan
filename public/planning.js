/* FieldPlan — planning board for the planner (web based, drag & drop) */
'use strict';
const planState = { view: 'week', anchor: new Date(), weekend: [0, 6].includes(new Date().getDay()) };

async function appointmentDialog(a, reload) {
  const [mechs, wos] = await Promise.all([api.get('/api/employees'), api.get('/api/workorders?status=new,planned,in_progress')]);
  if (a.workorder_id && !wos.some((w) => w.id == a.workorder_id)) { const one = await api.get('/api/workorders/' + a.workorder_id).catch(() => null); if (one) wos.unshift(one); }
  const start = a.start ? new Date(a.start) : (() => { const d = new Date(); d.setHours(8, 0, 0, 0); return d; })();
  const end = a.end ? new Date(a.end) : new Date(start.getTime() + 2 * 3600e3);
  const data = { ...a, date: isoDate(start), st: `${pad(start.getHours())}:${pad(start.getMinutes())}`, et: `${pad(end.getHours())}:${pad(end.getMinutes())}`, kind: a.kind || 'work' };
  const defs = [{ name: 'user_id', label: 'Employee *', type: 'select', empty: false, options: mechs.map((m) => [m.id, m.name + (m.role !== 'mechanic' ? ' (' + tr(ROLE_SHORT[m.role] || m.role) + ')' : '')]) },
    { name: 'kind', label: 'Kind', type: 'select', empty: false, options: [['work', 'Work order / job'], ['absence', 'Absence / leave / training'], ['other', 'Other']] },
    { name: 'workorder_id', label: 'Work order', type: 'select', empty: '— none —', options: wos.map((w) => [w.id, `${w.number} — ${w.title}${w.customer_name ? ' (' + w.customer_name + ')' : ''}`]), wide: true },
    { name: 'date', label: 'Date', type: 'date' }, { name: 'st', label: 'Start', type: 'time' }, { name: 'et', label: 'End', type: 'time' },
    { name: 'days', label: 'Repeat on following work days', type: 'number', value: 0, attrs: a.id ? 'disabled' : '' },
    { name: 'title', label: 'Title (agenda text)', wide: true }, { name: 'notes', label: 'Notes for the employee', type: 'textarea', wide: true },
    { name: 'planner_note', label: '📌 Planner note (important)', type: 'textarea', wide: true, attrs: 'placeholder="A separate note — only for the office unless you tick the box below"' },
    { name: 'note_to_mechanic', label: 'Also show this planner note to the mechanic', type: 'checkbox' }];
  modal({ title: a.id ? 'Edit appointment' : 'Plan appointment', wide: true, body: `<form>${formHtml(defs, data)}</form><div id="conf"></div>`,
    onOpen: (m) => { $('[name=workorder_id]', m).onchange = (e) => { const w = wos.find((x) => x.id == e.target.value); if (w) $('[name=title]', m).value = w.title; }; },
    buttons: [...(a.id ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { await api.del('/api/appointments/' + a.id); c(); reload(); } }] : []),
      ...(a.workorder_id ? [{ label: 'Open work order', onClick: (c) => { c(); go('#/workorders/' + a.workorder_id); } }] : []),
      { label: 'Cancel' },
      { label: 'Save', cls: 'primary', onClick: async (c, m) => {
        const d = readForm($('form', m));
        const body = { user_id: Number(d.user_id), kind: d.kind, workorder_id: d.workorder_id ? Number(d.workorder_id) : null, title: d.title, notes: d.notes, planner_note: d.planner_note || null, note_to_mechanic: d.note_to_mechanic ? 1 : 0, start: `${d.date}T${d.st}`, end: `${d.date}T${d.et}` };
        let r;
        if (a.id) r = await api.put('/api/appointments/' + a.id, body);
        else {
          r = await api.post('/api/appointments', body);
          let day = new Date(d.date + 'T12:00'), n = Number(d.days) || 0;
          while (n > 0) { day = addDays(day, 1); if (day.getDay() === 0 || day.getDay() === 6) continue; await api.post('/api/appointments', { ...body, start: `${isoDate(day)}T${d.st}`, end: `${isoDate(day)}T${d.et}` }); n--; }
        }
        if (r.conflicts?.length) toast(`Note: overlaps with ${r.conflicts.map((x) => x.title).join(', ')}`, 'error');
        c(); reload();
      } }] });
}

route(/^#\/planning(?:\?(.*))?$/, async (query) => {
  const focusWo = qs(query).wo;
  const el = page('Planning board', `<div class="flex"><button class="btn" id="prev">◀</button><button class="btn" id="tod">Today</button><button class="btn" id="next">▶</button></div>
    <div class="flex"><button class="btn" data-v="day">Day</button><button class="btn" data-v="week">Week</button></div>
    <label class="check"><input type="checkbox" id="wkend" ${planState.weekend ? 'checked' : ''}> weekend</label><button class="btn primary" id="newAp">+ Appointment</button>`);
  el.innerHTML = `<div class="plan-wrap"><div class="plan-pool"><div class="ph">To plan <span class="muted small">— drag onto the board</span><input id="pq" placeholder="Filter…" style="margin-top:6px"></div><div id="pool"></div></div>
    <div><h2 id="rangeLbl" style="margin-bottom:8px"></h2><div class="board" id="board"></div></div></div>`;
  let mechs = [], appts = [], pool = [];
  const range = () => {
    if (planState.view === 'day') { const s = new Date(planState.anchor); s.setHours(0, 0, 0, 0); return [s, addDays(s, 1)]; }
    const s = startOfWeek(planState.anchor); return [s, addDays(s, planState.weekend ? 7 : 5)];
  };
  const load = async () => {
    const [s, e] = range();
    [mechs, appts, pool] = await Promise.all([api.get('/api/employees'), api.get(`/api/appointments?from=${isoLocal(s)}&to=${isoLocal(e)}`), api.get('/api/workorders?unplanned=1')]);
    if (focusWo && !pool.some((w) => w.id == focusWo)) { const w = await api.get('/api/workorders/' + focusWo).catch(() => null); if (w) pool.unshift({ ...w, customer_name: w.customer?.name, object_city: w.object?.city }); }
    $$('[data-v]').forEach((b) => b.classList.toggle('primary', b.dataset.v === planState.view));
    $('#rangeLbl').textContent = planState.view === 'day' ? fmt.dayName(s) : `Week ${weekNo(s)} — ${fmt.date(isoDate(s))} to ${fmt.date(isoDate(addDays(e, -1)))}`;
    drawPool(); planState.view === 'day' ? drawDay(s) : drawWeek(s);
  };
  const drawPool = () => {
    const f = ($('#pq').value || '').toLowerCase();
    $('#pool').innerHTML = pool.filter((w) => !f || `${w.number} ${w.title} ${w.customer_name} ${w.object_city}`.toLowerCase().includes(f)).map((w) => `<div class="pool-card ${w.priority === 'high' || w.priority === 'urgent' ? 'high' : ''}" draggable="true" data-wo="${w.id}" style="${w.id == focusWo ? 'outline:2px solid var(--accent-2)' : ''}">
      <div class="t">${esc(w.number)} ${w.priority === 'high' || w.priority === 'urgent' ? badge(w.priority) : ''}</div><div>${esc(w.title)}</div><div class="muted">${esc(w.customer_name || '')} · ${esc(w.object_city || '')}</div>${w.customer_on_hold ? '<span class="badge hold">⛔ payment hold</span>' : ''}<div class="muted">${esc(w.order_type || '')} ${badge(w.status)}</div></div>`).join('') || '<div class="empty">Everything is planned 🎉</div>';
    $$('.pool-card').forEach((c) => {
      c.ondragstart = (e) => e.dataTransfer.setData('text/plain', JSON.stringify({ wo: Number(c.dataset.wo) }));
      c.onclick = () => go('#/workorders/' + c.dataset.wo);
    });
  };
  const apptHtml = (a, style = '') => `<div class="appt ${a.kind === 'absence' ? 'absence' : ''} ${['completed', 'invoiced'].includes(a.wo_status) ? 'done' : ''}" draggable="true" data-ap="${a.id}" style="background:${esc(a.user_color)};${style}" title="${esc(`${a.title}\n${a.customer_name || ''}\n${a.object_address || ''} ${a.object_city || ''}${a.planner_note ? '\n\n📌 ' + a.planner_note + (a.note_to_mechanic ? ' (also shown to the mechanic)' : ' (office only)') : ''}`)}">
    <span class="tm">${fmt.time(a.start)}–${fmt.time(a.end)}</span> ${esc(a.wo_number || '')}${a.planner_note ? ` <span title="Planner note">📌</span>` : ''}<br>${esc(a.title || '')}${a.object_city ? `<br><span style="opacity:.85">📍 ${esc(a.object_city)}</span>` : ''}</div>`;
  const bindAppts = (root) => $$('.appt', root).forEach((d) => {
    d.ondragstart = (e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ ap: Number(d.dataset.ap), offsetX: e.offsetX })); };
    d.onclick = (e) => { e.stopPropagation(); appointmentDialog(appts.find((a) => a.id == d.dataset.ap), load); };
  });
  const dropTarget = (td, onDrop) => {
    td.ondragover = (e) => { e.preventDefault(); td.classList.add('over'); };
    td.ondragleave = () => td.classList.remove('over');
    td.ondrop = async (e) => { e.preventDefault(); td.classList.remove('over'); try { await onDrop(JSON.parse(e.dataTransfer.getData('text/plain') || '{}'), e); } catch (er) { fail(er); } };
  };
  const drawWeek = (s) => {
    const days = Array.from({ length: planState.weekend ? 7 : 5 }, (_, i) => addDays(s, i));
    const t = todayIso();
    $('#board').innerHTML = `<table><thead><tr><th style="width:150px">Mechanic</th>${days.map((d) => `<th class="${isoDate(d) === t ? 'today' : ''}">${d.toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}</th>`).join('')}</tr></thead><tbody>
      ${mechs.map((m) => `<tr><td class="mech">${avatar(m.name, m.color)} ${esc(m.name)}<div class="small muted" style="font-weight:400;margin-top:4px">${fmt.num(hoursFor(m.id))} h planned</div></td>${days.map((d) => {
        const ds = isoDate(d);
        const list = appts.filter((a) => a.user_id === m.id && a.start.slice(0, 10) <= ds && a.end.slice(0, 10) >= ds);
        return `<td class="cell ${ds === t ? 'today' : ''} ${d.getDay() % 6 === 0 ? 'weekend' : ''}" data-u="${m.id}" data-d="${ds}">${list.map((a) => apptHtml(a)).join('')}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table>`;
    $$('#board td.cell').forEach((td) => {
      td.ondblclick = () => appointmentDialog({ user_id: Number(td.dataset.u), start: `${td.dataset.d}T08:00`, end: `${td.dataset.d}T12:00` }, load);
      dropTarget(td, async (data) => {
        const u = Number(td.dataset.u), ds = td.dataset.d;
        if (data.wo) {
          const w = pool.find((x) => x.id === data.wo);
          return appointmentDialog({ workorder_id: data.wo, user_id: u, title: w?.title, start: `${ds}T08:00`, end: `${ds}T12:00` }, load);
        }
        if (data.ap) {
          const a = appts.find((x) => x.id === data.ap);
          const dayShift = Math.round((new Date(ds + 'T12:00') - new Date(a.start.slice(0, 10) + 'T12:00')) / 864e5);
          const ns = addDays(new Date(a.start), dayShift), ne = addDays(new Date(a.end), dayShift);
          const r = await api.put('/api/appointments/' + a.id, { user_id: u, start: isoLocal(ns), end: isoLocal(ne) });
          if (r.conflicts?.length) toast('Overlaps with another appointment', 'error');
          load();
        }
      });
    });
    bindAppts($('#board'));
  };
  const hoursFor = (uid) => appts.filter((a) => a.user_id === uid).reduce((s, a) => s + (new Date(a.end) - new Date(a.start)) / 3600e3, 0);
  const drawDay = (s) => {
    const [sh, sm] = (SETTINGS.workday_start || '07:00').split(':').map(Number), [eh, em] = (SETTINGS.workday_end || '18:00').split(':').map(Number);
    const startMin = sh * 60 + sm, endMin = eh * 60 + em, span = endMin - startMin;
    const pct = (d) => ((d.getHours() * 60 + d.getMinutes() - startMin) / span) * 100;
    const hours = []; for (let h = Math.ceil(startMin / 60); h <= Math.floor(endMin / 60); h++) hours.push(h);
    const ds = isoDate(s);
    const now = new Date(); const showNow = ds === todayIso() && pct(now) >= 0 && pct(now) <= 100;
    $('#board').innerHTML = `<div class="timeline"><div class="tl-head"><div style="padding:6px 8px">Mechanic</div><div class="hours">${hours.map((h) => `<span style="left:${((h * 60 - startMin) / span) * 100}%">${pad(h)}:00</span>`).join('')}</div></div>
      ${mechs.map((m) => `<div class="tl-row"><div class="mech">${avatar(m.name, m.color)} ${esc(m.name)}</div><div class="tl-track" data-u="${m.id}" style="background-size:${(60 / span) * 100}% 100%;background-position-x:${(((60 - (startMin % 60)) % 60) / span) * 100}%">
        ${showNow ? `<div class="now-line" style="left:${pct(now)}%"></div>` : ''}
        ${appts.filter((a) => a.user_id === m.id).map((a) => { const as = new Date(a.start) < s ? new Date(ds + 'T' + SETTINGS.workday_start) : new Date(a.start); const ae = new Date(a.end); const l = Math.max(0, pct(as)), r = Math.min(100, ae.toDateString() === s.toDateString() ? pct(ae) : 100); return apptHtml(a, `left:${l}%;width:${Math.max(2, r - l)}%`); }).join('')}
      </div></div>`).join('')}</div>`;
    const timeAt = (track, clientX) => {
      const r = track.getBoundingClientRect(); let min = startMin + ((clientX - r.left) / r.width) * span;
      min = Math.round(min / 15) * 15; min = Math.max(startMin, Math.min(endMin - 15, min));
      const d = new Date(s); d.setHours(0, min, 0, 0); return d;
    };
    $$('#board .tl-track').forEach((tr) => {
      tr.ondblclick = (e) => { const st = timeAt(tr, e.clientX); appointmentDialog({ user_id: Number(tr.dataset.u), start: isoLocal(st), end: isoLocal(new Date(st.getTime() + 2 * 3600e3)) }, load); };
      dropTarget(tr, async (data, e) => {
        const u = Number(tr.dataset.u);
        if (data.wo) { const st = timeAt(tr, e.clientX); const w = pool.find((x) => x.id === data.wo); return appointmentDialog({ workorder_id: data.wo, user_id: u, title: w?.title, start: isoLocal(st), end: isoLocal(new Date(st.getTime() + 2 * 3600e3)) }, load); }
        if (data.ap) {
          const a = appts.find((x) => x.id === data.ap); const dur = new Date(a.end) - new Date(a.start);
          const st = timeAt(tr, e.clientX - (data.offsetX || 0));
          const r = await api.put('/api/appointments/' + a.id, { user_id: u, start: isoLocal(st), end: isoLocal(new Date(st.getTime() + dur)) });
          if (r.conflicts?.length) toast('Overlaps with another appointment', 'error');
          load();
        }
      });
    });
    bindAppts($('#board'));
  };
  const step = (n) => { planState.anchor = addDays(planState.anchor, planState.view === 'day' ? n : 7 * n); load(); };
  $('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1); $('#tod').onclick = () => { planState.anchor = new Date(); load(); };
  $$('[data-v]').forEach((b) => (b.onclick = () => { planState.view = b.dataset.v; load(); }));
  $('#wkend').onchange = (e) => { planState.weekend = e.target.checked; load(); };
  $('#pq').oninput = drawPool;
  $('#newAp').onclick = () => appointmentDialog({}, load);
  await load();
  const timer = setInterval(() => { if (!userBusy()) load().catch(() => {}); }, 60000);
  onCleanup(() => clearInterval(timer));
});
function weekNo(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y) / 864e5 + 1) / 7); }

// Office view of what each mechanic sees in their personal agenda
route(/^#\/agenda-preview$/, async () => {
  const mechs = await api.get('/api/mechanics');
  const el = page('Mechanic agendas', `<select id="ms" style="width:auto">${mechs.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>`);
  const anchor = { d: new Date() };
  const load = async () => {
    const s = startOfWeek(anchor.d), e = addDays(s, 7);
    const appts = await api.get(`/api/appointments?user_id=${$('#ms').value}&from=${isoLocal(s)}&to=${isoLocal(e)}`);
    el.innerHTML = `<div class="flex" style="margin-bottom:10px"><button class="btn" id="p">◀</button><b>Week ${weekNo(s)}</b><button class="btn" id="n">▶</button></div><div style="max-width:700px">${agendaListHtml(appts, s, '#/workorders/')}</div>`;
    $('#p').onclick = () => { anchor.d = addDays(anchor.d, -7); load(); }; $('#n').onclick = () => { anchor.d = addDays(anchor.d, 7); load(); };
  };
  $('#ms').onchange = load; load();
});
function agendaListHtml(appts, weekStart, woHref) {
  const t = todayIso();
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
    const ds = isoDate(d);
    const list = appts.filter((a) => a.start.slice(0, 10) <= ds && a.end.slice(0, 10) >= ds);
    if (!list.length && (d.getDay() === 0 || d.getDay() === 6)) return '';
    return `<div class="m-day ${ds === t ? 'today' : ''}">${ds === t ? 'Today · ' : ''}${fmt.dayName(d)}</div>
      ${list.map((a) => `<a class="m-card link" ${a.workorder_id ? `href="${woHref}${a.workorder_id}"` : ''} style="border-left-color:${a.kind === 'absence' ? '#8a96a3' : esc(a.user_color || 'var(--accent)')}">
        <div class="flex"><b>${fmt.time(a.start)} – ${fmt.time(a.end)}</b><span class="grow"></span>${a.wo_status ? badge(a.wo_status) : `<span class="badge">${esc(a.kind)}</span>`}</div>
        <div style="font-size:15px;margin:4px 0"><b>${esc(a.wo_number || '')}</b> ${esc(a.title || a.wo_title || '')}</div>
        ${a.customer_name ? `<div class="muted">${esc(a.customer_name)}</div>` : ''}${a.object_address ? `<div class="muted">📍 ${esc(a.object_address)}, ${esc(a.object_city)}</div>` : ''}
        ${a.notes ? `<div class="small" style="margin-top:4px">📝 ${nl2br(a.notes)}</div>` : ''}${a.planner_note ? `<div class="small note-planner" style="margin-top:4px">📌 ${nl2br(a.planner_note)}${a.note_to_mechanic ? '' : ` <span class="muted">(${tr('office only')})</span>`}</div>` : ''}</a>`).join('') || '<div class="muted small" style="padding:0 4px 6px">No appointments</div>'}`;
  }).join('');
}
