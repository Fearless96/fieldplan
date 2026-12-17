/* FieldPlan — import, payment holds, backups, remote access, measurements */
'use strict';

// ---------- data sheets / measurements (shared by office + mechanic) ----------
let _forms = null;
async function measurementForms(force) { if (!_forms || force) _forms = await api.get('/api/measurement-forms'); return _forms; }
const formFields = (f) => parseJson(f?.fields_json, []);
const FIELD_TYPES = [['text', 'Text'], ['number', 'Number'], ['select', 'Choice list'], ['checkbox', 'Yes / no'], ['date', 'Date'], ['textarea', 'Long text'], ['heading', '— Section heading —'], ['note', '— Fixed text / instruction —']];
const WIDTHS = [['full', 'Full width'], ['twothirds', '2/3'], ['half', '1/2'], ['third', '1/3']];
const SPAN = { full: 6, twothirds: 4, half: 3, third: 2 };

function measurementView(m, forms) {
  const f = forms.find((x) => x.id === m.form_id);
  const data = parseJson(m.data_json);
  const fields = f ? formFields(f) : Object.keys(data).map((k) => ({ key: k, label: k }));
  const rows = fields.map((x) => {
    if (x.type === 'heading') return `<div class="kv-h">${esc(x.label)}</div>`;
    if (x.type === 'note') return '';
    const v = data[x.key];
    if (v === undefined || v === '' || v === false || v === null) return '';
    return `<div>${esc(x.label)}</div><div><b>${x.type === 'checkbox' ? '✓' : nl2br(String(v))}</b>${x.unit ? ' ' + esc(x.unit) : ''}</div>`;
  }).join('').replace(/(<div class="kv-h">[^<]*<\/div>)(?=<div class="kv-h">|$)/g, '');
  return `<div class="m-card meas" data-mid="${m.id}" style="border-left:5px solid ${esc(f?.color || 'var(--accent-2)')}"><div class="flex wrap"><b>📋 ${esc(m.form_name)}</b>${m.label ? `<span>— ${esc(m.label)}</span>` : ''}<span class="grow"></span>
    ${m.customer_visible ? '<span class="badge sent">on customer copy</span>' : '<span class="badge">internal</span>'}<span class="small muted">${esc(m.user_name || '')} · ${fmt.dt(m.updated_at)}${m.wo_number ? ' · ' + esc(m.wo_number) : ''}</span></div>
    <div class="kv small" style="margin-top:6px">${rows || '<div class="muted">No values</div>'}</div><div class="flex wrap" style="margin-top:6px" data-acts><a class="btn sm" target="_blank" href="/print/datasheet/${m.id}">🖨 Print / PDF</a></div></div>`;
}
// Form for filling in a data sheet. Layout follows the designer (sections, widths).
function sheetFieldsHtml(fields, data) {
  return fields.map((x) => {
    const v = data[x.key]; const name = `mf:${x.key}`; const span = `grid-column:span ${SPAN[x.width] || 6}`;
    const req = x.required ? ' *' : '';
    if (x.type === 'heading') return `<h3 class="sheet-h" style="grid-column:span 6">${esc(x.label)}</h3>`;
    if (x.type === 'note') return `<div class="small muted" style="grid-column:span 6;margin-bottom:8px">${esc(x.label)}</div>`;
    if (x.type === 'checkbox') return `<label class="check" style="${span};margin:8px 0"><input type="checkbox" name="${name}" ${v ? 'checked' : ''}> ${esc(x.label)}</label>`;
    if (x.type === 'select') return `<label class="f" style="${span}"><span>${esc(x.label)}${req}</span><select name="${name}" ${x.required ? 'required' : ''}><option value=""></option>${(x.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    if (x.type === 'textarea') return `<label class="f" style="${span}"><span>${esc(x.label)}${req}</span><textarea name="${name}" rows="2" ${x.required ? 'required' : ''}>${esc(v)}</textarea></label>`;
    return `<label class="f" style="${span}"><span>${esc(x.label)}${x.unit ? ` (${esc(x.unit)})` : ''}${req}</span><input name="${name}" ${x.required ? 'required' : ''} type="${x.type === 'number' ? 'number' : x.type === 'date' ? 'date' : 'text'}" ${x.type === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(v)}"></label>`;
  }).join('');
}
function measurementDialog({ m = null, forms, onSave, onDelete }) {
  let form = m ? forms.find((f) => f.id === m.form_id) : forms[0];
  const data = m ? parseJson(m.data_json) : {};
  const drawFields = (el) => { $('#mf', el).innerHTML = form && form.sheet_type === 'scan' ? scanSheetHtml(form, data) : sheetFieldsHtml(formFields(form), data); };
  modal({ title: m?.id ? 'Edit data sheet' : 'New data sheet / measurement', wide: true,
    body: `<div class="form-grid"><label class="f"><span>Data sheet</span><select id="mfForm" ${m?.id ? 'disabled' : ''}>${forms.map((f) => `<option value="${f.id}" ${f.id === form?.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
      <label class="f"><span>Label (e.g. room, façade, window no.)</span><input id="mfLabel" value="${esc(m?.label || '')}"></label>
      <label class="check wide"><input type="checkbox" id="mfVis" ${m?.customer_visible ? 'checked' : ''}> Show on the customer's copy of the work order</label></div>
      <div class="sheet-grid" id="mf"></div>`,
    onOpen: (el) => { drawFields(el); $('#mfForm', el).onchange = (e) => { form = forms.find((f) => f.id == e.target.value); drawFields(el); }; },
    buttons: [...(m?.id && onDelete ? [{ label: 'Delete', cls: 'danger', onClick: async (c) => { if (await confirmBox('Delete this data sheet?', 'Delete', 'danger')) { await onDelete(); c(); } } }] : []), { label: 'Cancel' },
      { label: 'Save', cls: 'primary', onClick: async (c, el) => {
        readForm($('#mf', el)); // checks required fields and points at the missing one
        const out = {};
        for (const i of $$('[name^="mf:"]', el)) { const k = i.name.slice(3); out[k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value; }
        await onSave({ form_id: form?.id, label: $('#mfLabel', el).value, customer_visible: $('#mfVis', el).checked ? 1 : 0, data: out });
        c(); toast('Saved', 'ok');
      } }] });
}
async function measurementsPanel(el, { list, woId, objectId, canAdd, canEditFn, reload }) {
  const forms = await measurementForms();
  el.innerHTML = `${canAdd ? '<button class="btn primary" id="mAdd" style="margin-bottom:10px">📋 Fill in data sheet / measurement</button>' : ''}
    ${list.length ? list.map((m) => measurementView(m, forms)).join('') : '<div class="empty">No data sheets or measurements recorded yet</div>'}`;
  if ($('#mAdd', el)) $('#mAdd', el).onclick = () => measurementDialog({ forms, onSave: async (d) => { await api.post(woId ? `/api/workorders/${woId}/measurements` : `/api/objects/${objectId}/measurements`, d); reload(); } });
  $$('.meas', el).forEach((card) => {
    const m = list.find((x) => x.id == card.dataset.mid);
    if (canEditFn(m)) {
      $('[data-acts]', card).insertAdjacentHTML('afterbegin', `<button class="btn sm" data-edit>Edit</button>${woId ? '<button class="btn sm" data-copy>Copy</button>' : ''}`);
      $('[data-edit]', card).onclick = () => measurementDialog({ m, forms, onSave: async (d) => { await api.put('/api/measurements/' + m.id, d); reload(); }, onDelete: async () => { await api.del('/api/measurements/' + m.id); reload(); } });
      if ($('[data-copy]', card)) $('[data-copy]', card).onclick = () => measurementDialog({ m: { ...m, id: null, label: m.label + ' (copy)' }, forms, onSave: async (d) => { await api.post(`/api/workorders/${woId}/measurements`, { ...d, form_id: m.form_id }); reload(); } });
    }
  });
}

// ---------- data sheet designer ----------
route(/^#\/measurement-forms$/, () => go('#/datasheets'));
route(/^#\/datasheets$/, async () => {
  const el = page('Data sheets & forms', '<button class="btn" id="imp">📷 Import document</button><button class="btn primary" id="nf">+ New data sheet</button>');
  const forms = await api.get('/api/measurement-forms?all=1');
  el.innerHTML = `<p class="muted">Design your own data sheets: sections, fields, units and column widths. Mechanics fill them in on the phone (e.g. measurements and settings of sunblind systems); every filled sheet is stored with the location and can be printed or saved as PDF. Or <b>import a blank or scanned document</b> (a photo or scan of a paper form) and drop fill-in fields onto it.</p>
    <div class="panel flush"><table class="list"><tbody>${forms.map((f) => `<tr class="click" data-id="${f.id}"><td style="width:8px;background:${esc(f.color || 'var(--accent-2)')}"></td><td><b>${f.sheet_type === 'scan' ? '📷 ' : ''}${esc(f.name)}</b>${f.description ? `<div class="small muted">${esc(f.description)}</div>` : ''}</td><td>${formFields(f).filter((x) => !['heading', 'note'].includes(x.type)).length} fields</td><td>${f.active ? '' : '<span class="badge">inactive</span>'}</td><td>${f.sheet_type === 'scan' ? '<span class="badge">scanned</span>' : `<a class="btn sm" target="_blank" href="/print/datasheet-blank/${f.id}" onclick="event.stopPropagation()">🖨 Empty sheet</a>`}</td></tr>`).join('')}</tbody></table></div>
    <input type="file" id="impFile" accept="image/*" hidden>`;
  $$('tr[data-id]', el).forEach((tr) => (tr.onclick = () => go('#/datasheets/' + tr.dataset.id)));
  $('#nf').onclick = async () => {
    const r = await api.post('/api/measurement-forms', { name: 'New data sheet', fields: [{ label: 'General', type: 'heading' }, { label: 'Brand', type: 'text', width: 'half' }, { label: 'Type / model', type: 'text', width: 'half' }] });
    _forms = null; go('#/datasheets/' + r.id);
  };
  // Import a blank/scanned document → create a scan data sheet with that image as its background
  $('#imp').onclick = () => $('#impFile', el).click();
  $('#impFile', el).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      toast('Uploading document…');
      const r = await api.post('/api/measurement-forms', { name: file.name.replace(/\.[^.]+$/, '') || 'Scanned data sheet', sheet_type: 'scan', fields: [] });
      const fd = new FormData(); fd.append('file', file);
      const up = await fetch(`/api/measurement-forms/${r.id}/background`, { method: 'POST', body: fd }).then((x) => x.json());
      if (!up.attachment_id) throw new Error(up.error || 'Upload failed');
      _forms = null; go('#/datasheets/' + r.id);
    } catch (err) { fail(err); }
  };
});
route(/^#\/datasheets\/(\d+)$/, async (id) => {
  const f = (await api.get('/api/measurement-forms?all=1')).find((x) => x.id == id);
  if (!f) throw new Error('Data sheet not found');
  if (f.sheet_type === 'scan') return scanDesigner(f);
  let fields = formFields(f).map((x) => ({ ...x }));
  const el = page(`Data sheet: ${esc(f.name)}`, `<a class="btn" target="_blank" href="/print/datasheet-blank/${f.id}">🖨 Print empty sheet</a><button class="btn primary" id="save">💾 Save</button>`, '<a href="#/datasheets">Data sheets</a>');
  el.innerHTML = `<div class="tpl-editor"><div>
    <div class="panel"><div class="form-grid">
      <label class="f"><span>Name (shown to mechanics) *</span><input id="fn" value="${esc(f.name)}"></label>
      <label class="f"><span>Title on the printed sheet</span><input id="ft" value="${esc(f.sheet_title || '')}" placeholder="${esc(f.name)}"></label>
      <label class="f wide"><span>Description / instruction</span><input id="fd" value="${esc(f.description || '')}"></label>
      <label class="f"><span>Colour</span><input type="color" id="fc" value="${esc(f.color || '#1f4e8c')}"></label>
      <label class="f"><span>Text at the bottom</span><input id="ff" value="${esc(f.footer_note || '')}"></label>
      <label class="check"><input type="checkbox" id="fs" ${f.signature_lines ? 'checked' : ''}> Signature lines</label>
      <label class="check"><input type="checkbox" id="fa" ${f.active !== 0 ? 'checked' : ''}> Active (mechanics can use it)</label></div></div>
    <div class="panel"><div class="panel-head"><h2>Fields</h2><div class="actions"><button class="btn sm" id="addH">+ Section</button><button class="btn sm primary" id="addF">+ Field</button></div></div><div id="fl"></div></div>
  </div><div><iframe id="pv"></iframe></div></div>`;
  const body = () => ({ name: $('#fn').value.trim(), sheet_title: $('#ft').value, description: $('#fd').value, color: $('#fc').value, footer_note: $('#ff').value, signature_lines: $('#fs').checked ? 1 : 0, active: $('#fa').checked ? 1 : 0, fields });
  const preview = debounce(async () => { if (!$('#fn') || !$('#pv')) return; /* page was left */ const r = await fetch('/print/datasheet-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) }); { const html = await r.text(); if ($('#pv')) $('#pv').srcdoc = html; } }, 350);
  const draw = () => {
    $('#fl').innerHTML = fields.map((x, i) => {
      const deco = x.type === 'heading' || x.type === 'note';
      return `<div class="ds-row ${x.type === 'heading' ? 'is-h' : ''}" data-i="${i}">
        <div class="flex"><button class="btn icon sm" data-up title="Move up">▲</button><button class="btn icon sm" data-down title="Move down">▼</button>
        <input data-k="label" value="${esc(x.label)}" placeholder="${x.type === 'heading' ? 'Section title' : x.type === 'note' ? 'Instruction text' : 'Field name'}" class="grow">
        <button class="btn icon sm danger" data-del title="Remove">✕</button></div>
        <div class="flex wrap" style="margin-top:5px"><select data-k="type" style="width:auto">${FIELD_TYPES.map(([v, l]) => `<option value="${v}" ${v === (x.type || 'text') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${deco ? '' : `<select data-k="width" style="width:auto" title="Width on the sheet">${WIDTHS.map(([v, l]) => `<option value="${v}" ${v === (x.width || 'full') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input data-k="unit" value="${esc(x.unit || '')}" placeholder="unit (mm, °…)" style="width:110px">
        <label class="check small"><input type="checkbox" data-k="required" ${x.required ? 'checked' : ''}> required</label>`}
        ${x.type === 'select' ? `<input data-k="options" value="${esc((x.options || []).join(', '))}" placeholder="choices: A, B, C" class="grow">` : ''}</div></div>`;
    }).join('') || '<div class="empty">No fields yet</div>';
    $$('#fl .ds-row').forEach((row) => {
      const i = Number(row.dataset.i);
      $$('[data-k]', row).forEach((inp) => {
        inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => {
          const k = inp.dataset.k;
          fields[i][k] = k === 'options' ? inp.value.split(',').map((s) => s.trim()).filter(Boolean) : inp.type === 'checkbox' ? inp.checked : inp.value;
          if (k === 'type') draw();
          preview();
        });
      });
      $('[data-del]', row).onclick = () => { fields.splice(i, 1); draw(); preview(); };
      $('[data-up]', row).onclick = () => { if (i) { [fields[i - 1], fields[i]] = [fields[i], fields[i - 1]]; draw(); preview(); } };
      $('[data-down]', row).onclick = () => { if (i < fields.length - 1) { [fields[i + 1], fields[i]] = [fields[i], fields[i + 1]]; draw(); preview(); } };
    });
  };
  draw(); preview();
  for (const sel of ['#fn', '#ft', '#fd', '#fc', '#ff', '#fs', '#fa']) $(sel).addEventListener('input', preview), $(sel).addEventListener('change', preview);
  $('#addF').onclick = () => { fields.push({ label: '', type: 'text', width: 'half' }); draw(); preview(); $$('#fl [data-k=label]').pop()?.focus(); };
  $('#addH').onclick = () => { fields.push({ label: '', type: 'heading' }); draw(); preview(); $$('#fl [data-k=label]').pop()?.focus(); };
  $('#save').onclick = async () => {
    if (!$('#fn').value.trim()) return fail(Object.assign(new Error('"Name" is required'), { field: 'fn' }));
    const empty = fields.findIndex((x) => !String(x.label || '').trim());
    if (empty >= 0) { const inp = $$('#fl [data-k=label]')[empty]; inp.name = 'emptyfield'; return fail(Object.assign(new Error('Give every field a name (or remove it)'), { field: 'emptyfield' })); }
    await api.put('/api/measurement-forms/' + f.id, body()); _forms = null; toast('Data sheet saved', 'ok');
  };
  $('#fn').name = 'fn';
});

// ---------- scanned / blank-document data sheets (fields placed on an uploaded image) ----------
function injectScanCss() {
  if (document.getElementById('scan-css')) return;
  const s = document.createElement('style'); s.id = 'scan-css';
  s.textContent = `
  .scan-editor{display:grid;grid-template-columns:360px 1fr;gap:16px;align-items:start}
  @media(max-width:820px){.scan-editor{grid-template-columns:1fr}}
  .scan-wrap{position:relative;display:inline-block;max-width:100%;border:1px solid var(--border,#ccc);background:#fff}
  .scan-bg{display:block;max-width:100%;height:auto;-webkit-user-drag:none;user-select:none}
  .scan-layer{position:absolute;inset:0}
  .scan-box{position:absolute;box-sizing:border-box;border:2px solid var(--accent,#2f6fb3);background:rgba(47,111,179,.12);cursor:move;min-height:22px;border-radius:3px;display:flex;align-items:center;overflow:hidden;touch-action:none}
  .scan-box .lbl{font-size:11px;padding:1px 4px;color:var(--accent,#2f6fb3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
  .scan-box.sel{border-color:#c33;background:rgba(200,50,50,.15)}
  .scan-box .rz{position:absolute;right:-7px;bottom:-7px;width:15px;height:15px;background:var(--accent,#2f6fb3);border:2px solid #fff;border-radius:50%;cursor:nwse-resize}
  .scan-f{position:absolute;box-sizing:border-box;font-size:13px;padding:2px 4px;border:1px solid var(--accent,#2f6fb3);background:rgba(255,255,255,.92);border-radius:3px}
  .scan-f.chk{display:flex;align-items:center;justify-content:center;background:transparent;border:none}
  .scan-f.chk input{width:20px;height:20px}
  textarea.scan-f{resize:none}`;
  document.head.appendChild(s);
}
// Render an uploaded document with fill-in inputs positioned on it (used by the fill dialog).
function scanSheetHtml(form, data) {
  injectScanCss();
  const bg = form.background_attachment_id;
  if (!bg) return '<div class="muted">This data sheet has no document image yet.</div>';
  const inputs = formFields(form).map((x) => {
    const v = data[x.key]; const name = `mf:${x.key}`;
    const pos = `left:${x.x ?? 2}%;top:${x.y ?? 2}%;width:${x.w ?? 25}%;`;
    if (x.type === 'checkbox') return `<label class="scan-f chk" style="${pos}" title="${esc(x.label)}"><input type="checkbox" name="${name}" ${v ? 'checked' : ''}></label>`;
    if (x.type === 'select') return `<select class="scan-f" style="${pos}" name="${name}"><option value=""></option>${(x.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (x.type === 'textarea') return `<textarea class="scan-f" style="${pos}height:${x.h ?? 10}%" name="${name}" placeholder="${esc(x.label)}">${esc(v)}</textarea>`;
    return `<input class="scan-f" style="${pos}" name="${name}" type="${x.type === 'number' ? 'number' : x.type === 'date' ? 'date' : 'text'}" ${x.type === 'number' ? 'step="any" inputmode="decimal"' : ''} placeholder="${esc(x.label)}" value="${esc(v)}">`;
  }).join('');
  return `<div class="scan-wrap"><img class="scan-bg" src="/files/${bg}" alt=""><div class="scan-layer">${inputs}</div></div>`;
}
// Designer: place / move / resize fields on the uploaded document.
function scanDesigner(f) {
  injectScanCss();
  let fields = formFields(f).map((x) => ({ ...x })).filter((x) => !['heading', 'note'].includes(x.type));
  let sel = -1;
  const el = page(`Scanned data sheet: ${esc(f.name)}`, '<button class="btn primary" id="save">💾 Save</button>', '<a href="#/datasheets">Data sheets</a>');
  el.innerHTML = `<div class="scan-editor"><div>
    <div class="panel"><div class="form-grid">
      <label class="f wide"><span>Name (shown to mechanics) *</span><input id="sn" value="${esc(f.name)}"></label>
      <label class="check wide"><input type="checkbox" id="sa" ${f.active !== 0 ? 'checked' : ''}> Active (workers can fill it in)</label>
      <div class="wide small muted">Press <b>➕ Add field</b>, then drag the field onto the right spot on the document and drag its corner to resize. Click a field to rename, change its type or remove it. Workers fill these in live from the work order.</div>
    </div></div>
    <div style="margin:8px 0"><button class="btn sm primary" id="addf">➕ Add field</button></div>
    <div id="editor"></div></div>
    <div>${f.background_attachment_id ? `<div class="scan-wrap" id="canvas"><img class="scan-bg" src="/files/${f.background_attachment_id}" alt=""><div class="scan-layer" id="layer"></div></div>` : '<div class="empty">No document image was uploaded for this data sheet.</div>'}</div>
  </div>`;
  const layer = $('#layer', el); const canvas = $('#canvas', el);
  const TYPES = [['text', 'Text'], ['number', 'Number'], ['select', 'Choice list'], ['checkbox', 'Yes / no'], ['date', 'Date'], ['textarea', 'Long text']];
  const drawEditor = () => {
    const x = fields[sel];
    $('#editor', el).innerHTML = !x ? '<div class="panel"><div class="small muted">No field selected. Add a field or click one on the document.</div></div>' : `<div class="panel"><div class="form-grid">
      <label class="f wide"><span>Field label</span><input id="el" value="${esc(x.label)}"></label>
      <label class="f"><span>Type</span><select id="et">${TYPES.map(([v, l]) => `<option value="${v}" ${v === x.type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="er" ${x.required ? 'checked' : ''}> Required</label>
      ${x.type === 'select' ? `<label class="f wide"><span>Choices (comma separated)</span><input id="eo" value="${esc((x.options || []).join(', '))}"></label>` : ''}
      <button class="btn sm danger wide" id="edel">✕ Remove this field</button></div></div>`;
    if (x) {
      $('#el', el).oninput = (e) => { x.label = e.target.value; drawBoxes(); };
      $('#et', el).onchange = (e) => { x.type = e.target.value; drawEditor(); drawBoxes(); };
      $('#er', el).onchange = (e) => { x.required = e.target.checked; };
      if ($('#eo', el)) $('#eo', el).oninput = (e) => { x.options = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); };
      $('#edel', el).onclick = () => { fields.splice(sel, 1); sel = -1; drawBoxes(); drawEditor(); };
    }
  };
  const drawBoxes = () => {
    if (!layer) return;
    layer.innerHTML = fields.map((x, i) => `<div class="scan-box ${i === sel ? 'sel' : ''}" data-i="${i}" style="left:${x.x ?? 2}%;top:${x.y ?? 2}%;width:${x.w ?? 25}%;${x.type === 'textarea' ? `height:${x.h ?? 10}%;` : ''}"><span class="lbl">${esc(x.label || '(field)')}</span><span class="rz" data-rz></span></div>`).join('');
    $$('.scan-box', layer).forEach((box) => {
      const i = Number(box.dataset.i);
      box.onpointerdown = (e) => {
        if (e.target.hasAttribute('data-rz')) return startResize(e, i, box);
        sel = i; drawEditor(); drawBoxes(); startDrag(e, i, $(`.scan-box[data-i="${i}"]`, layer) || box);
      };
    });
  };
  const rectPct = (e) => { const r = canvas.getBoundingClientRect(); return { px: (e.clientX - r.left) / r.width * 100, py: (e.clientY - r.top) / r.height * 100 }; };
  function startDrag(e, i, box) {
    const start = rectPct(e); const x0 = fields[i].x || 0, y0 = fields[i].y || 0;
    const move = (ev) => { const p = rectPct(ev); fields[i].x = Math.max(0, Math.min(97, x0 + (p.px - start.px))); fields[i].y = Math.max(0, Math.min(99, y0 + (p.py - start.py))); box.style.left = fields[i].x + '%'; box.style.top = fields[i].y + '%'; };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); e.preventDefault();
  }
  function startResize(e, i, box) {
    e.stopPropagation(); const start = rectPct(e); const w0 = fields[i].w || 25, h0 = fields[i].h || 10;
    const move = (ev) => { const p = rectPct(ev); fields[i].w = Math.max(5, Math.min(100 - (fields[i].x || 0), w0 + (p.px - start.px))); box.style.width = fields[i].w + '%'; if (fields[i].type === 'textarea') { fields[i].h = Math.max(4, Math.min(70, h0 + (p.py - start.py))); box.style.height = fields[i].h + '%'; } };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); e.preventDefault();
  }
  if ($('#addf', el)) $('#addf', el).onclick = () => { if (!canvas) return toast('Upload a document image first', 'err'); fields.push({ label: 'New field', type: 'text', x: 35, y: 35, w: 25 }); sel = fields.length - 1; drawBoxes(); drawEditor(); };
  drawBoxes(); drawEditor();
  $('#save', el).onclick = async () => {
    const name = $('#sn', el).value.trim(); if (!name) return fail(Object.assign(new Error('"Name" is required'), { field: 'sn' }));
    await api.put('/api/measurement-forms/' + f.id, { name, active: $('#sa', el).checked ? 1 : 0, sheet_type: 'scan', background_attachment_id: f.background_attachment_id, fields });
    _forms = null; toast('Data sheet saved', 'ok');
  };
  $('#sn', el).name = 'sn';
}

// ---------- payment holds ----------
async function holdDialog(c, reload) {
  modal({ title: c.on_hold ? `Release payment hold — ${c.name}` : `Put ${c.name} on payment hold`,
    body: c.on_hold ? `<p>On hold since ${fmt.dt(c.hold_since)}${c.hold_reason ? `: <b>${esc(c.hold_reason)}</b>` : ''}.</p><p>Release the hold so new work can be planned again?</p>`
      : `<p>While on hold, no new work orders or appointments can be planned for this customer${SETTINGS.hold_blocks_quotes === '1' ? ' and no quotations made' : ''}. Mechanics see a warning on existing work orders.</p>
        <label class="f"><span>Reason</span><input id="hr" value="Unpaid invoices"></label>`,
    buttons: [{ label: 'Cancel' }, { label: c.on_hold ? 'Release hold' : 'Put on hold', cls: c.on_hold ? 'ok' : 'danger', onClick: async (cl, m) => {
      await api.post(`/api/customers/${c.id}/hold`, { on_hold: !c.on_hold, reason: $('#hr', m)?.value }); cl(); toast(c.on_hold ? 'Hold released' : 'Customer is on hold', 'ok'); reload();
    } }] });
}
const holdBanner = (h, name) => (h && h.on_hold ? `<div class="hold-banner">⛔ <b>${esc(name || 'Customer')} is on payment hold</b>${h.hold_reason ? ' — ' + esc(h.hold_reason) : ''}. Do not start new work before contacting the administration.</div>` : '');
route(/^#\/holds$/, async () => {
  const el = page('Payment holds', '<button class="btn" id="rerun">↻ Check now</button>');
  const load = async () => {
    const d = await api.get('/api/holds');
    el.innerHTML = `<div class="panel"><h2>On hold (${d.on_hold.length})</h2>${d.on_hold.length ? `<table class="list"><thead><tr><th>Customer</th><th>Reason</th><th>Since</th><th class="r">Overdue</th><th></th></tr></thead><tbody>${d.on_hold.map((c) => `<tr><td><a href="#/customers/${c.id}"><b>${esc(c.name)}</b></a><div class="small muted">${esc(c.number)} ${esc(c.city || '')}</div></td><td>${esc(c.hold_reason)}${c.hold_auto ? ' <span class="badge">automatic</span>' : c.hold_by_name ? `<div class="small muted">by ${esc(c.hold_by_name)}</div>` : ''}</td><td>${fmt.dt(c.hold_since)}</td><td class="r">${c.overdue ? fmt.money(c.overdue.amount) : '—'}</td><td>${can('customers.hold') ? `<button class="btn sm ok" data-rel="${c.id}">Release</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No customers on hold</div>'}</div>
      <div class="panel"><h2>Customers with overdue invoices</h2><p class="small muted">${Number(SETTINGS.auto_hold_days) ? `Customers are put on hold automatically after ${SETTINGS.auto_hold_days} days overdue (Settings).` : 'Automatic hold is off — you can switch it on under Settings.'}</p>
      ${d.candidates.length ? `<table class="list"><thead><tr><th>Customer</th><th>Invoices</th><th class="r">Days overdue</th><th class="r">Open</th><th></th></tr></thead><tbody>${d.candidates.map((c) => `<tr><td><a href="#/customers/${c.id}"><b>${esc(c.name)}</b></a></td><td class="small">${c.overdue.invoices.map(esc).join(', ')}</td><td class="r">${c.overdue.max_days}</td><td class="r">${fmt.money(c.overdue.amount)}</td><td>${can('customers.hold') ? `<button class="btn sm danger" data-hold="${c.id}">Put on hold</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No overdue invoices 🎉</div>'}</div>`;
    const all = [...d.on_hold, ...d.candidates];
    $$('[data-rel],[data-hold]', el).forEach((b) => (b.onclick = () => holdDialog(all.find((c) => c.id == (b.dataset.rel || b.dataset.hold)), load)));
  };
  $('#rerun').onclick = async () => { await api.post('/api/holds/run'); load(); };
  load();
});

// ---------- import ----------
route(/^#\/import(?:\?(.*))?$/, async (query) => {
  const el = page('Import data', '');
  const LABEL = { customers: 'Customers / relations', objects: 'Objects / locations', items: 'Items / articles', workorders: 'Work orders' };
  const forced = LABEL[qs(query).entity] ? qs(query).entity : null;
  el.innerHTML = `<div class="panel"><h2>1. Choose a file</h2><p class="small muted">Excel (.xlsx) or CSV exported from your current system (for example Admicom, Admicon, Excel lists, other planning software). Use one file per type: customers, objects, items or work orders. Import customers first, so objects and work orders can be linked to them.</p>
    <div class="dropzone" id="idz">📥 <b>Drop an .xlsx or .csv file here</b> or click to choose<input type="file" id="iin" class="hidden" accept=".xlsx,.csv,.txt"></div>
    ${forced ? `<p class="small" id="ifHint"><b>Importing ${esc(LABEL[forced].toLowerCase())}.</b> Drop your ${esc(LABEL[forced].toLowerCase())} file above — you can change the type in the next step if needed.</p>` : ''}
    <p class="small">Empty templates: ${Object.entries(LABEL).map(([k, l]) => `<a href="/api/import/template/${k}">${l}</a>`).join(' · ')}</p></div><div id="step2"></div>`;
  let pv = null;
  const show = () => {
    const entity = $('#ient')?.value || pv.entity;
    const fields = pv.fields[entity]; const sug = pv.suggestions[entity];
    $('#step2').innerHTML = `<div class="panel"><h2>2. What is in “${esc(pv.name)}”? <span class="muted small">${pv.total} rows</span></h2>
      <label class="f" style="max-width:320px"><span>Import as</span><select id="ient">${Object.entries(LABEL).map(([k, l]) => `<option value="${k}" ${k === entity ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <h3>3. Match the columns</h3><p class="small muted">Recognised columns are filled in automatically. Check them and change where needed.</p>
      <div class="form-grid" id="imap">${fields.map((f) => `<label class="f"><span>${esc(f.label)}</span><select data-f="${f.key}"><option value="">— not imported —</option>${pv.headers.map((h, i) => `<option value="${i}" ${sug[f.key] === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`).join('')}</div>
      <label class="check"><input type="checkbox" id="iupd" checked> Update existing records (matched on number / code)</label>
      <h3 style="margin-top:14px">Preview</h3><div style="overflow:auto;max-height:300px"><table class="list"><thead><tr>${pv.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${pv.sample.map((r) => `<tr>${pv.headers.map((_, i) => `<td class="small">${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="flex" style="margin-top:12px"><button class="btn" id="itest">Test run (nothing is saved)</button><button class="btn primary" id="igo">Import ${pv.total} rows</button></div><div id="ires"></div></div>`;
    $('#ient').onchange = show;
    const body = (dry) => ({ token: pv.token, entity: $('#ient').value, dry_run: dry, update_existing: $('#iupd').checked, mapping: Object.fromEntries($$('#imap select').filter((s) => s.value !== '').map((s) => [s.dataset.f, Number(s.value)])) });
    const result = (r) => { $('#ires').innerHTML = `<div class="panel" style="margin:12px 0 0;border-color:${r.dry_run ? 'var(--accent)' : 'var(--ok)'}"><b>${r.dry_run ? 'Test run' : 'Imported'}:</b> ${r.created} new, ${r.updated} updated, ${r.skipped} skipped.${r.errors.length ? `<div class="small" style="margin-top:6px;color:var(--bad)">${r.errors.map(esc).join('<br>')}</div>` : ''}</div>`; };
    $('#itest').onclick = async () => result(await api.post('/api/import/run', body(true)).catch(fail));
    $('#igo').onclick = async () => { if (await confirmBox(`Import ${pv.total} rows as ${LABEL[$('#ient').value].toLowerCase()}?`, 'Import')) { const r = await api.post('/api/import/run', body(false)).catch(fail); if (r) { result(r); toast('Import finished', 'ok'); invalidate('customers'); } } };
  };
  const upload = async (file) => { const fd = new FormData(); fd.append('file', file); pv = await api('POST', '/api/import/preview', fd); if (forced) pv.entity = forced; show(); };
  const dz = $('#idz'), inp = $('#iin');
  dz.onclick = () => inp.click(); inp.onchange = () => upload(inp.files[0]).catch(fail);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); upload(e.dataTransfer.files[0]).catch(fail); };
});

// ---------- backups ----------
route(/^#\/backups$/, async () => {
  const el = page('Backups', '<button class="btn primary" id="bnow">Make backup now</button>');
  const load = async () => {
    const d = await api.get('/api/backups');
    const st = d.status;
    const ageMin = st.last ? Math.round((Date.now() - new Date(st.last.created)) / 60000) : null;
    el.innerHTML = `<div class="grid2"><div class="panel"><h2>Status</h2>
      ${st.last_error ? `<div class="hold-banner">⚠ Last backup failed: ${esc(st.last_error)}</div>` : ''}
      <div class="kv"><div>Last backup</div><div><b>${st.last ? fmt.dt(st.last.created) + ` (${ageMin < 60 ? ageMin + ' min' : Math.round(ageMin / 60) + ' h'} ago)` : 'none yet'}</b></div>
      <div>Schedule</div><div><select id="bfreq" style="width:auto">${BACKUP_FREQ.map(([k, l]) => `<option value="${k}" ${String(SETTINGS.backup_interval_minutes || 1440) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <div class="small muted"><span>Kept: everything from the last 24 h, one per day for</span> ${esc(SETTINGS.backup_keep_days || 30)} <span>days, one per week for 6 months.</span> <span>Before every update a backup is always made.</span></div></div>
      <div>Backup folder</div><div class="code small">${esc(d.folder)}</div>
      <div>Second location</div><div>${d.extra ? `<span class="code small">${esc(d.extra)}</span>${st.extra_error ? `<div style="color:var(--bad)">⚠ ${esc(st.extra_error)}</div>` : st.extra_last ? `<div class="small muted">last copy ${fmt.dt(st.extra_last)}</div>` : ''}` : '<span style="color:var(--bad)">⚠ not set</span>'}</div></div></div>
      <div class="panel"><h2>Second backup location</h2><p class="small">Backups on the same computer don't help if that computer breaks or is stolen. Choose a second location: an external USB disk, a NAS (\\\\server\\share) or a OneDrive / Dropbox / Google Drive folder. Every backup is copied there too.</p>
        <div class="flex"><input id="bx" value="${esc(d.extra)}" placeholder="e.g. D:\\Backups or C:\\Users\\Office\\OneDrive\\FieldPlan">${window.fieldplanDesktop ? '<button class="btn" id="bpick">Browse…</button>' : ''}<button class="btn primary" id="bxs">Save</button></div></div></div>
      <div class="panel flush"><table class="list"><thead><tr><th>Backup</th><th>Type</th><th>Contents</th><th class="r">Size</th><th></th></tr></thead><tbody>
      ${d.backups.map((b) => `<tr><td>${fmt.dt(b.created)}</td><td><span class="badge">${esc(b.reason)}</span></td><td class="small">${b.counts.customers} customers · ${b.counts.workorders} work orders · ${b.counts.invoices} invoices · ${b.counts.attachments} files</td><td class="r">${fmt.size(b.size)}</td>
        <td class="nowrap"><a class="btn sm" href="/api/backups/${encodeURIComponent(b.name)}/download">Download</a> <button class="btn sm danger" data-restore="${esc(b.name)}">Restore…</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No backups yet</td></tr>'}</tbody></table></div>
      <div class="panel"><h2>Restore from another location</h2><p class="small">After a crash or on a new computer: point to a backup folder (a folder containing <span class="code">fieldplan.db</span>, e.g. on your USB disk or NAS under FieldPlan-backups\\snapshots\\…).</p>
        <div class="flex"><input id="rp" placeholder="Folder of the backup">${window.fieldplanDesktop ? '<button class="btn" id="rpick">Browse…</button>' : ''}<button class="btn danger" id="rgo">Restore</button></div></div>`;
    const restore = async (body, label) => {
      if (!(await confirmBox(`Restore ${label}? All changes made after that backup are replaced. A backup of the current situation is made first.`, 'Restore', 'danger'))) return;
      const r = await api.post('/api/backups/restore', body); toast(r.message, 'ok');
      if (r.restarting) setTimeout(() => location.reload(), 6000);
    };
    $$('[data-restore]', el).forEach((b) => (b.onclick = () => restore({ name: b.dataset.restore }, 'the backup of ' + fmt.dt(d.backups.find((x) => x.name === b.dataset.restore).created))));
    $('#rgo').onclick = () => $('#rp').value && restore({ path: $('#rp').value }, 'from ' + $('#rp').value);
    $('#bfreq').onchange = async (e) => { SETTINGS = await api.put('/api/settings', { backup_interval_minutes: e.target.value }); toast('Backup schedule saved: ' + tr(backupFreqLabel(e.target.value)), 'ok'); };
    $('#bxs').onclick = async () => { SETTINGS = await api.put('/api/settings', { backup_extra_dir: $('#bx').value.trim() }); await api.post('/api/backups'); toast('Saved — backup copied', 'ok'); load(); };
    if ($('#bpick')) $('#bpick').onclick = async () => { const p = await window.fieldplanDesktop.pickFolder(); if (p) $('#bx').value = p; };
    if ($('#rpick')) $('#rpick').onclick = async () => { const p = await window.fieldplanDesktop.pickFolder(); if (p) $('#rp').value = p; };
  };
  $('#bnow').onclick = async () => { await api.post('/api/backups'); toast('Backup made', 'ok'); load(); };
  load();
});

// ---------- remote access ----------
function remoteDur(ms) { const s = Math.round(ms / 1000); if (s < 60) return s + 's'; const m = Math.round(s / 60); if (m < 60) return m + ' min'; const h = Math.floor(m / 60); return h + 'h ' + (m % 60) + 'm'; }
route(/^#\/remote$/, async () => {
  const el = page('Remote access', '');
  const r = await api.get('/api/remote');
  // The settings form is drawn once; only the status panel refreshes, so open dropdowns and typed text are never lost.
  el.innerHTML = `<div class="grid2"><div class="panel"><h2>How to reach FieldPlan outside the office</h2>
    <p class="small">FieldPlan runs on your office computer. To use it on 4G/5G or at a customer's Wi-Fi, FieldPlan opens a secure, encrypted connection. No router or firewall settings needed, and nothing to pay. The office computer must be on and FieldPlan running.</p>
    <p class="small"><b>Everyone</b> can use this address: <b>mechanics</b> get their agenda and work orders, and <b>office staff</b> (planner, administration, administrator) sign in with their own account and get the full office screen — planning, invoices, everything — just as at the office. Each person only sees what their account is allowed to.</p>
    <label class="f"><span>Mode</span><select id="rm"><option value="off" ${r.mode === 'off' ? 'selected' : ''}>Off — only on the office network</option>
      <option value="tailscale" ${r.mode === 'tailscale' ? 'selected' : ''}>Free permanent address via Tailscale (recommended — no domain, no costs)</option>
      <option value="tunnel" ${r.mode === 'tunnel' ? 'selected' : ''}>Permanent address on your own domain via Cloudflare</option>
      <option value="quick" ${r.mode === 'quick' ? 'selected' : ''}>Quick test address (changes on every restart)</option></select></label>
    <div id="rts" class="${r.mode === 'tailscale' ? '' : 'hidden'}">
      <ol class="small" style="padding-left:18px;line-height:1.7">
        <li>On <b>this</b> computer, install <b>Tailscale</b> (free): <a href="https://tailscale.com/download" target="_blank" rel="noopener">tailscale.com/download</a>.</li>
        <li>Sign in with a free account (e.g. your Google, Microsoft or GitHub account). The free plan is enough.</li>
        <li>Press <b>Save & connect</b> below. If Tailscale asks for permission once, a button appears on the right — click it and choose <b>Enable</b>, then press <b>Save & connect</b> again.</li>
        <li>Done: your fixed address (like <span class="code">https://office-pc.tail1234.ts.net</span>) and a QR code appear on the right.</li></ol>
      <p class="small muted">Mechanics need <b>nothing</b> extra: no Tailscale app and no account — just the address in their browser.</p></div>
    <div id="rtun" class="${r.mode === 'tunnel' ? '' : 'hidden'}">
      <ol class="small" style="padding-left:18px;line-height:1.6"><li>Create a free account at <b>dash.cloudflare.com</b> and add your domain (or buy one there, ±€10/year).</li><li>Go to <b>Zero Trust → Networks → Tunnels → Create a tunnel</b> (type “Cloudflared”), name it “FieldPlan”.</li>
      <li>Copy the <b>token</b> shown in the install command and paste it below (pasting the whole command is fine too).</li><li>Under <b>Public hostname</b> add e.g. <span class="code">planning.yourcompany.nl</span> → service <span class="code">HTTP</span> → <span class="code">localhost:${location.port || 80}</span>.</li><li>Enter that address below and save.</li></ol>
      <label class="f"><span>Tunnel token ${r.has_token ? '(saved — paste a new one to replace it)' : ''}</span><input id="rt" placeholder="eyJhIjoi…"></label>
      <label class="f"><span>Public address</span><input id="ru" value="${esc(r.public_url)}" placeholder="https://planning.yourcompany.nl"></label></div>
    <button class="btn primary" id="rs">Save & connect</button>
    <details class="small" style="margin-top:12px"><summary>Locked out? Supplier recovery</summary><p class="small muted">If the administrator forgets their password and nobody can reset it, the supplier can — over this same remote address — enter the recovery password on the sign-in screen. That does not log in; it only resets the <b>admin</b> account to the standard (username <span class="code">admin</span>, password <span class="code">admin123</span>) and forces a new password at the next sign-in. Every use is written to the log.</p></details></div>
    <div class="panel" id="rstat"></div></div>
    <div class="panel" id="rlan"><h2>Workstations on the office network</h2><p class="small muted">Loading this computer's network address…</p></div>`;
  // Local-network address, so office workstations and phones on the same Wi-Fi/LAN can connect directly.
  (async () => {
    const box = $('#rlan'); if (!box) return;
    let n; try { n = await api.get('/api/network'); } catch { box.innerHTML = ''; return; }
    const urls = (n.urls || []);
    box.innerHTML = `<h2>Workstations on the office network</h2>
      <p class="small">This computer is the <b>main computer (server)</b>. Install FieldPlan on other office computers, choose <b>Workstation</b> in the setup, and they connect here — staff sign in with their own account and see the full office screen. Mechanics' phones on the same Wi-Fi can use the address too. No data is stored on a workstation.</p>
      <div class="kv"><div>This computer</div><div><b>${esc(n.hostname || '')}</b> · port ${n.port}</div>
        <div>Network address${urls.length > 1 ? 'es' : ''}</div><div>${urls.length ? urls.map((u) => `<div style="margin-bottom:4px"><a class="code" href="${esc(u)}" target="_blank" rel="noopener" style="word-break:break-all">${esc(u)}</a> <button class="btn sm" onclick="copyText('${esc(u)}','Address copied')">Copy</button></div>`).join('') : '—'}</div></div>
      <p class="small muted">On a workstation, FieldPlan usually finds this computer automatically. If not, type the address above into the workstation's setup screen. Keep this computer switched on and FieldPlan running.</p>`;
  })();
  const drawStatus = (r) => {
    const box = $('#rstat'); if (!box) return;
    const openLog = box.querySelector('details')?.open;
    box.innerHTML = `<h2>Status</h2><div class="kv"><div>Connection</div><div>${r.mode === 'off' ? 'off' : r.connected ? '<b style="color:var(--ok)">● connected</b>' : r.downloading ? 'downloading connector…' : r.running ? 'connecting…' : '<span style="color:var(--bad)">not connected</span>'}</div>
      <div>Address</div><div>${r.active_url ? `<a href="${esc(r.active_url)}" target="_blank"><b>${esc(r.active_url)}</b></a> <button class="btn sm" onclick="copyText('${esc(r.active_url)}','Address copied')">Copy</button>` : '—'}</div></div>${r.active_url ? '<p class="small muted">Open this address in any browser to sign in. Office staff get the full office screen; mechanics get the mechanic app.</p>' : ''}
      ${r.mode !== 'off' && r.mode !== 'tailscale' ? `<div class="kv"><div>Stability</div><div>${r.connected_since ? 'up ' + remoteDur(Date.now() - r.connected_since) : (r.last_connected ? 'last connected ' + remoteDur(Date.now() - r.last_connected) + ' ago' : '—')}${r.restarts ? ` · ${r.restarts} reconnect${r.restarts > 1 ? 's' : ''}` : ''}</div>${r.last_latency_ms != null ? `<div>Last test</div><div>${r.last_latency_ms} ms</div>` : ''}</div>` : ''}
      ${r.error ? `<div class="hold-banner" style="margin-top:8px">${esc(r.error)}</div>` : ''}
      ${r.mode !== 'off' ? `<div class="flex wrap" style="gap:6px;margin-top:8px"><button class="btn sm" id="rRecon">↻ Reconnect now</button>${r.active_url ? '<button class="btn sm" id="rTest">✓ Test connection</button>' : ''}<span id="rTestOut" class="small muted"></span></div>` : ''}
      ${r.action_url ? `<p><a class="btn primary" href="${esc(r.action_url)}" target="_blank" rel="noopener">${esc(r.action_label || 'Open')} ↗</a></p>` : ''}
      ${r.qr ? `<div class="flex" style="margin-top:12px;align-items:flex-start;gap:14px"><img src="${r.qr}" style="width:180px;background:#fff;padding:6px;border-radius:6px">
        <div class="small"><p style="margin:0 0 8px">Mechanics scan this QR code with their phone camera, sign in once and choose <b>“Add to Home screen”</b>. FieldPlan then opens like an app, without the browser bar, and stays signed in for ${esc(SETTINGS.session_days_mechanic)} days.</p>
        <div class="remote-link"><span class="small muted">Or use this link:</span><br><a href="${esc(r.active_url)}" target="_blank" rel="noopener" class="code" style="word-break:break-all">${esc(r.active_url)}</a></div>
        <div class="flex wrap" style="gap:6px;margin-top:6px"><button class="btn sm" onclick="copyText('${esc(r.active_url)}','Link copied')">📋 Copy link</button><a class="btn sm" href="${esc(r.active_url)}" target="_blank" rel="noopener">↗ Open</a><button class="btn sm" onclick="shareLink('${esc(r.active_url)}','${esc((SETTINGS.company_name || 'FieldPlan'))} — remote access')">✉ Send</button></div></div></div>` : ''}
      <details style="margin-top:10px" ${openLog ? 'open' : ''}><summary class="small muted">Connection log</summary><pre class="small code" style="white-space:pre-wrap">${esc(r.log.join('\n'))}</pre></details>`;
    if ($('#rRecon', box)) $('#rRecon', box).onclick = async () => { $('#rRecon', box).disabled = true; toast('Reconnecting…'); try { await api.post('/api/remote/reconnect'); } catch (e) { toast(e.message, 'error'); } setTimeout(async () => drawStatus(await api.get('/api/remote')), 3500); };
    if ($('#rTest', box)) $('#rTest', box).onclick = async () => { const out = $('#rTestOut', box); out.textContent = 'Testing…'; const t = await api.get('/api/remote/selftest').catch((e) => ({ ok: false, error: e.message })); out.innerHTML = t.ok ? `<b style="color:var(--ok)">✓ reachable (${t.latency_ms} ms)</b>` : `<b style="color:var(--bad)">✗ ${esc(t.error || 'not reachable')}</b>`; };
  };
  drawStatus(r);
  $('#rm').onchange = () => { $('#rtun').classList.toggle('hidden', $('#rm').value !== 'tunnel'); $('#rts').classList.toggle('hidden', $('#rm').value !== 'tailscale'); };
  $('#rs').onclick = async () => {
    await api.put('/api/remote', { mode: $('#rm').value, token: $('#rt')?.value || undefined, public_url: $('#ru')?.value });
    if ($('#rt')) $('#rt').value = '';
    toast('Saved — connecting…', 'ok');
    setTimeout(async () => drawStatus(await api.get('/api/remote')), 3000);
  };
  const t = setInterval(async () => { const fresh = await api.get('/api/remote').catch(() => null); if (fresh) drawStatus(fresh); }, 8000);
  onCleanup(() => clearInterval(t));
});

// ---------- add-ons ----------
route(/^#\/addons$/, async () => {
  const el = page('Add-ons', '', '<a href="#/settings">Settings</a>');
  const render = async () => {
    const list = await api.get('/api/addons');
    el.innerHTML = `<div class="panel"><p class="small muted">Optional modules you can switch on for this FieldPlan. Some are ready now; others are reserved and become active in a future update — turning one on changes nothing until then.</p></div>
    ${list.map((a) => `<div class="panel"><div class="row between"><div><h2 style="margin:0">${esc(a.name)} ${a.installed ? '<span class="badge ok">on</span>' : ''} ${!a.implemented ? '<span class="badge">preview</span>' : ''}</h2>
      <p class="small" style="margin:4px 0">${esc(a.summary)}</p></div>
      <div>${a.installed ? `<button class="btn sm" data-off="${esc(a.key)}">Turn off</button>` : `<button class="btn sm primary" data-on="${esc(a.key)}">Turn on</button>`}</div></div>
      ${a.details ? `<details class="small"><summary>What it does</summary><div style="margin-top:6px;white-space:pre-wrap">${esc(a.details)}</div></details>` : ''}
      ${a.installed && !a.implemented ? '<p class="small muted" style="margin:6px 0 0">Reserved — it will become active in a future FieldPlan update. Nothing changes in the meantime.</p>' : ''}</div>`).join('')}`;
    $$('[data-on]', el).forEach((b) => { b.onclick = async () => { b.disabled = true; try { const r = await api.post('/api/addons/' + b.dataset.on + '/install'); toast(r.message || 'Turned on', 'ok'); } catch (e) { fail(e); } await render(); }; });
    $$('[data-off]', el).forEach((b) => { b.onclick = async () => { if (!await confirmBox('Turn this add-on off?')) return; b.disabled = true; try { await api.post('/api/addons/' + b.dataset.off + '/uninstall'); toast('Turned off', 'ok'); } catch (e) { fail(e); } await render(); }; });
  };
  await render();
});
