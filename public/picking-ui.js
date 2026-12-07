/* FieldPlan — Order picking station (#/picking).
   A warehouse worker scans their own badge (so FieldPlan knows WHO is picking), scans a work order's code to
   open its picking list, then scans each item's barcode/EAN to pick it off the shelf. Scanning updates the real
   stock. Items can be returned, and every work order can be opened by scanning its QR. Works with any USB /
   Bluetooth "keyboard-wedge" barcode scanner (the scanner types the code and presses Enter) or the device camera. */
'use strict';

// short confirm beep / error buzz for a noisy warehouse (no sound file needed)
let _ac = null;
function beep(okk = true) {
  try {
    _ac = _ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = _ac.createOscillator(), g = _ac.createGain();
    o.connect(g); g.connect(_ac.destination);
    o.frequency.value = okk ? 880 : 220; o.type = okk ? 'sine' : 'square';
    g.gain.value = 0.07; o.start();
    o.stop(_ac.currentTime + (okk ? 0.08 : 0.22));
  } catch {}
}

// Load the bundled ZXing decoder once, on demand (not on every page load). It is in the service-worker
// cache, so this also works offline. Returns the global ZXing object, or rejects if it cannot be loaded.
let _zxingPromise = null;
function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (_zxingPromise) return _zxingPromise;
  _zxingPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/zxing.min.js';
    s.async = true;
    s.onload = () => (window.ZXing ? resolve(window.ZXing) : reject(new Error('ZXing missing')));
    s.onerror = () => { _zxingPromise = null; reject(new Error('ZXing load failed')); };
    document.head.appendChild(s);
  });
  return _zxingPromise;
}

route(/^#\/picking(?:\?(.*))?$/, async (query) => {
  const el = page('Order picking', '<button class="btn sm" id="pkBadge">My scan badge</button><button class="btn sm" id="pkCfg" data-perm="inventory items.edit">Scanner & systems</button>');
  const state = { operator: null, wo: null, mode: 'pick', busy: false };
  const cfg = await api.get('/api/picking/config').catch(() => ({ scanner: 'generic_wedge', scanners: [] }));
  const scanner = (cfg.scanners || []).find((s) => s.id === cfg.scanner) || { name: 'Barcode scanner', wedge: true, hint: '' };

  el.innerHTML = `
    <div class="pk-wrap">
      <div class="pk-op" id="pkOp"></div>
      <div class="panel pk-scan">
        <div class="pk-mode" id="pkMode">
          <button class="pk-m active" data-mode="pick">⬇ <span>Pick</span></button>
          <button class="pk-m" data-mode="return">⬆ <span>Return</span></button>
        </div>
        <div class="pk-box">
          <input id="scanBox" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scan a badge, work order or item — or type a code and press Enter">
          <button class="btn" id="pkCam" title="Use the phone, tablet or webcam camera to scan">📷 <span>Camera</span></button>
        </div>
        <div class="pk-hint small muted">${esc(scanner.name)}${scanner.hint ? ' — ' + esc(scanner.hint) : ''}</div>
        <div id="pkCamWrap" class="pk-cam hidden"><video id="pkVideo" playsinline muted></video><button class="btn sm" id="pkCamStop">Stop camera</button></div>
      </div>
      <div id="pkWo"></div>
    </div>`;

  const scanBox = $('#scanBox', el);
  const focusBox = () => { try { if (!camOn && document.activeElement !== scanBox && !$('.modal')) scanBox.focus(); } catch {} };

  // ---- operator ----
  function renderOp() {
    const o = state.operator;
    $('#pkOp', el).innerHTML = o
      ? `<div class="pk-op-card on"><div class="pk-av">${esc((o.name || '?').slice(0, 1).toUpperCase())}</div><div><div class="small muted">${tr('Picking as')}</div><b>${esc(o.name)}</b></div><button class="btn sm" id="pkOpOut">${tr('Change')}</button></div>`
      : `<div class="pk-op-card"><span class="pk-badge-ico">🪪</span><div><b>${tr('Scan your badge to start')}</b><div class="small muted">${tr('So FieldPlan knows who is picking')}</div></div><button class="btn sm" id="pkOpMe">${tr('It is me')} (${esc(ME.name)})</button></div>`;
    const out = $('#pkOpOut', el); if (out) out.onclick = () => { state.operator = null; renderOp(); focusBox(); };
    const me = $('#pkOpMe', el); if (me) me.onclick = () => { state.operator = { id: ME.id, name: ME.name, role: ME.role }; toast(tr('Picking as') + ' ' + ME.name, 'ok'); renderOp(); focusBox(); };
  }
  renderOp();

  // ---- work order + picking list ----
  let pl = null;
  async function loadWo(id) {
    try { pl = await api.get('/api/workorders/' + id + '/picklist'); } catch (e) { fail(e); return; }
    state.wo = pl.workorder; renderWo();
  }
  function lineRow(l) {
    const done = l.need > 0 && l.picked >= l.need;
    return `<tr data-item="${l.item_id}" class="${done ? 'pk-done' : ''} ${l.extra ? 'pk-extra' : ''}">
      <td><b>${esc(l.name)}</b>${l.location ? `<div class="small pk-loc">📍 ${esc(l.location)}</div>` : ''}<div class="small muted">${esc(l.ean || l.code || l.label)}</div></td>
      <td class="r">${l.need ? fmt.num(l.need) : '<span class="muted">—</span>'} <span class="small muted">${esc(l.unit || '')}</span></td>
      <td class="r"><b class="pk-picked">${fmt.num(l.picked)}</b></td>
      <td class="r small">${l.tracked ? fmt.num(l.stock) : '<span class="muted">' + tr('not tracked') + '</span>'}</td>
      <td class="nowrap r"><button class="btn sm" data-pk="return" title="${tr('Return one')}">−</button><button class="btn sm primary" data-pk="pick" title="${tr('Pick one')}">＋</button></td></tr>`;
  }
  function renderWo() {
    if (!pl) { $('#pkWo', el).innerHTML = ''; return; }
    const w = pl.workorder, lines = pl.lines;
    const toPick = lines.reduce((a, l) => a + (l.need || 0), 0), picked = lines.reduce((a, l) => a + (l.picked || 0), 0);
    $('#pkWo', el).innerHTML = `<div class="panel pk-wo">
      <div class="pk-wo-head"><div><div class="small muted">${tr('Picking for work order')}</div><h2><a href="#/workorders/${w.id}">${esc(w.number)}</a> — ${esc(w.title || '')}</h2>
        <div class="muted">${esc(w.customer?.name || '')}${w.object?.city ? ' · ' + esc(w.object.city) : ''}</div></div>
        <div class="pk-wo-side"><div class="pk-prog">${fmt.num(picked)} / ${fmt.num(toPick)} <span class="small muted">${tr('picked')}</span></div>
          <a class="btn sm" href="/print/picklist/${w.id}" target="_blank">🖨 ${tr('Print list')}</a>
          <button class="btn sm" id="pkClose">${tr('Close')}</button></div></div>
      <table class="list pk-lines"><thead><tr><th>${tr('Item')}</th><th class="r">${tr('To pick')}</th><th class="r">${tr('Picked')}</th><th class="r">${tr('Stock')}</th><th></th></tr></thead>
        <tbody id="pkLines">${lines.map(lineRow).join('') || `<tr><td colspan="5" class="empty">${tr('No materials on this work order yet — scan items to add picks.')}</td></tr>`}</tbody></table>
      <div class="pk-hist" id="pkHist"></div></div>`;
    renderHist();
    $('#pkClose', el).onclick = () => { pl = null; state.wo = null; renderWo(); focusBox(); };
    $$('#pkLines [data-pk]', el).forEach((b) => (b.onclick = () => { const id = b.closest('[data-item]').dataset.item; doScan({ item_id: Number(id), mode: b.dataset.pk }); }));
    focusBox();
  }
  function renderHist() {
    const h = $('#pkHist', el); if (!h) return;
    h.innerHTML = (pl.history && pl.history.length) ? `<div class="small muted pk-hist-h">${tr('Recent scans')}</div>` + pl.history.slice(0, 8).map((p) => `<div class="pk-hist-row"><span class="pk-tag ${p.mode}">${p.mode === 'return' ? '⬆ ' + tr('Return') : '⬇ ' + tr('Pick')}</span> <b>${fmt.num(p.qty)}×</b> ${esc(p.item_name || '')} <span class="small muted">· ${esc(p.operator_name || '')} · ${fmt.dt(p.created_at)}</span> <button class="btn sm pk-undo" data-undo="${p.id}" title="${tr('Undo this scan')}">↩</button></div>`).join('') : '';
    $$('[data-undo]', h).forEach((b) => (b.onclick = async () => { if (!(await confirmBox(tr('Undo this scan and correct the stock?'), tr('Undo')))) return; try { await api.del('/api/picking/line/' + b.dataset.undo); toast(tr('Scan undone'), 'ok'); await loadWo(state.wo.id); } catch (e) { fail(e); } }));
  }

  // ---- the central scan handler ----
  async function doScan({ code, item_id, mode }) {
    if (state.busy) return; state.busy = true;
    try {
      // a direct item action (the +/− buttons) when a work order is open
      if (item_id) {
        if (!state.wo) { toast(tr('Scan a work order first'), 'error'); beep(false); return; }
        const r = await api.post('/api/picking/' + state.wo.id + '/scan', { item_id, mode: mode || state.mode, qty: 1, operator_id: state.operator?.id });
        afterScan(r); await loadWo(state.wo.id); return;
      }
      const res = await api.post('/api/picking/resolve', { code });
      if (res.type === 'operator') { state.operator = res.operator; toast(tr('Picking as') + ' ' + res.operator.name, 'ok'); beep(true); renderOp(); return; }
      if (res.type === 'operator_inactive') { toast(tr('That badge belongs to a disabled account'), 'error'); beep(false); return; }
      if (res.type === 'workorder') { toast(tr('Work order') + ' ' + res.workorder.number, 'ok'); beep(true); await loadWo(res.workorder.id); return; }
      if (res.type === 'item') {
        if (!state.wo) { toast(tr('Scan a work order first, then items'), 'error'); beep(false); return; }
        const r = await api.post('/api/picking/' + state.wo.id + '/scan', { code, mode: state.mode, qty: 1, operator_id: state.operator?.id });
        afterScan(r); await loadWo(state.wo.id); return;
      }
      toast(tr('Unknown code — not a badge, work order or item'), 'error'); beep(false);
    } catch (e) { beep(false); fail(e); }
    finally { state.busy = false; focusBox(); }
  }
  function afterScan(r) {
    const verb = r.mode === 'return' ? tr('Returned') : tr('Picked');
    toast(`${verb} ${fmt.num(r.qty)}× ${r.item.name}` + (r.deducted ? ` · ${tr('stock')} ${fmt.num(r.stock)}` : ''), 'ok');
    beep(true);
  }

  // ---- mode toggle ----
  $$('#pkMode .pk-m', el).forEach((b) => (b.onclick = () => { state.mode = b.dataset.mode; $$('#pkMode .pk-m', el).forEach((x) => x.classList.toggle('active', x === b)); el.querySelector('.pk-scan').classList.toggle('returning', state.mode === 'return'); focusBox(); }));

  // ---- the scan box: a keyboard-wedge scanner types here and presses Enter; manual typing works too ----
  scanBox.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = scanBox.value.trim(); scanBox.value = ''; if (v) doScan({ code: v }); } };
  scanBox.onblur = () => setTimeout(focusBox, 60);
  el.onclick = (e) => { if (!e.target.closest('button,a,input')) focusBox(); };
  focusBox();

  // ---- camera ----
  // Two decoders. On Android Chrome the browser's own fast BarcodeDetector is used. On iPhone/iPad (Safari has
  // no BarcodeDetector) and any other browser, a bundled ZXing decoder is loaded instead, so scanning with the
  // phone camera works everywhere — including offline, because the decoder is cached by the service worker.
  let camOn = false, stream = null, detector = null, rafId = 0, lastCam = { code: '', t: 0 };
  let zxReader = null;
  const gotCode = (code) => { const now = Date.now(); if (code && (code !== lastCam.code || now - lastCam.t > 1500)) { lastCam = { code, t: now }; doScan({ code }); } };
  async function startCam() {
    $('#pkCam', el).disabled = true;
    try {
      if ('BarcodeDetector' in window) {
        detector = detector || new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const v = $('#pkVideo', el); v.srcObject = stream; await v.play();
        camOn = true; $('#pkCamWrap', el).classList.remove('hidden');
        const tick = async () => {
          if (!camOn) return;
          try { const codes = await detector.detect(v); if (codes && codes[0]) gotCode(codes[0].rawValue); } catch {}
          rafId = requestAnimationFrame(tick);
        };
        tick();
      } else {
        // phone camera fallback (iOS Safari and others): bundled ZXing decoder
        const ZX = await loadZXing().catch(() => null);
        if (!ZX) { toast(tr('Could not load the camera scanner. Use a USB scanner or type the code.'), 'error'); return; }
        zxReader = zxReader || new ZX.BrowserMultiFormatReader();
        const v = $('#pkVideo', el);
        camOn = true; $('#pkCamWrap', el).classList.remove('hidden');
        await zxReader.decodeFromConstraints({ video: { facingMode: 'environment' } }, v, (result) => { if (result) gotCode(result.getText ? result.getText() : result.text); });
        stream = v.srcObject || null;
      }
    } catch (e) {
      camOn = false; $('#pkCamWrap', el).classList.add('hidden');
      toast(tr('Could not open the camera') + ': ' + (e && (e.message || e.name) || e), 'error');
    } finally { $('#pkCam', el).disabled = false; }
  }
  function stopCam() {
    camOn = false; cancelAnimationFrame(rafId);
    try { if (zxReader) zxReader.reset(); } catch {}
    const v = $('#pkVideo', el); if (v) { try { if (v.srcObject) v.srcObject.getTracks().forEach((t) => t.stop()); } catch {} v.srcObject = null; }
    if (stream) { try { stream.getTracks().forEach((t) => t.stop()); } catch {} stream = null; }
    $('#pkCamWrap', el).classList.add('hidden'); focusBox();
  }
  $('#pkCam', el).onclick = () => (camOn ? stopCam() : startCam());
  $('#pkCamStop', el).onclick = stopCam;
  onCleanup(stopCam);

  // keep the scan box ready
  const refocus = setInterval(focusBox, 1200); onCleanup(() => clearInterval(refocus));

  // ---- toolbar buttons (these live in the page header, outside #pc) ----
  $('#pkBadge').onclick = () => badgeDialog(ME.id);
  const cfgBtn = $('#pkCfg'); if (cfgBtn) cfgBtn.onclick = () => scannerDialog(cfg);

  // deep link: #/picking?wo=123
  const woId = Number(new URLSearchParams(query || '').get('wo'));
  if (woId) await loadWo(woId);
});

// show/print a user's scan badge (own badge, or admin for anyone)
async function badgeDialog(userId) {
  let b; try { b = await api.get('/api/users/' + userId + '/badge'); } catch (e) { return fail(e); }
  const isAdmin = ME.role === 'admin';
  const m = modal({
    title: tr('Scan badge') + ' — ' + b.name,
    body: `<div class="pk-badge-card"><img src="${b.qr}" alt="badge QR" style="width:200px;height:200px">
      ${b.barcode ? `<img src="${b.barcode}" alt="badge barcode" class="pk-badge-bar">` : ''}
      <div class="pk-badge-code">${esc(b.badge_code)}</div>
      <p class="small muted">${tr('Scan this at the picking station to sign in as the picker. The QR and the barcode both hold the same scanner ID, so the same card works with a phone camera, a 2D scanner or a 1D laser — and in another system that knows this ID.')}</p>
      ${isAdmin ? `<div class="pk-badge-set"><label class="fld"><span>${tr('Scanner ID (use the person’s ID from your other system, or keep the automatic one)')}</span>
        <div class="flex"><input id="pkBadgeCode" value="${esc(b.badge_code)}" maxlength="40" style="flex:1"><button class="btn sm" id="pkBadgeSave">${tr('Save')}</button></div></label></div>` : ''}</div>`,
    buttons: [{ label: tr('Close') }, { label: '🖨 ' + tr('Print badge'), onClick: () => window.open('/print/badge/' + userId, '_blank') },
      ...(isAdmin ? [{ label: tr('New code'), cls: 'danger', onClick: async (c) => { if (!(await confirmBox(tr('Make a new code? The old badge will stop working.'), tr('New code'), 'danger'))) return; await api.post('/api/users/' + userId + '/badge/reset', {}); c(); toast(tr('New badge code made'), 'ok'); badgeDialog(userId); } }] : [])]
  });
  const save = $('#pkBadgeSave', m.el);
  if (save) save.onclick = async () => {
    const code = $('#pkBadgeCode', m.el).value.trim();
    if (code === b.badge_code) { toast(tr('No change'), 'ok'); return; }
    try { await api.put('/api/users/' + userId + '/badge', { badge_code: code }); m.close(); toast(tr('Scanner ID saved'), 'ok'); badgeDialog(userId); } catch (e) { fail(e); }
  };
}

// choose the scanner model + manage external inventory connectors (admin)
async function scannerDialog(cfg) {
  cfg = cfg || await api.get('/api/picking/config');
  const isAdmin = ME.role === 'admin';
  const scanners = cfg.scanners || [];
  const body = `<form id="pkSf">
    <label class="fld wide"><span>${tr('Your barcode scanner')}</span>
      <select name="scanner">${scanners.map((s) => `<option value="${s.id}" ${s.id === cfg.scanner ? 'selected' : ''}>${esc(s.name)} · ${esc(s.conn)}</option>`).join('')}</select></label>
    <div class="wide small muted" id="pkSHint"></div>
    <label class="check wide"><input type="checkbox" name="deduct" ${cfg.deduct ? 'checked' : ''}> ${tr('Scanning updates the stock automatically (recommended)')}</label>
    </form>
    ${isAdmin ? `<hr><h3>${tr('Connect an external inventory system')}</h3><div class="small muted">${tr('Mirror every pick/return to any other inventory or warehouse system by its webhook URL. The API key is stored safely and never shown again.')}</div><div id="pkInteg"></div><button class="btn sm" id="pkAddInteg">＋ ${tr('Add a system')}</button>` : ''}`;
  const m = modal({ title: tr('Scanner & inventory systems'), wide: true, body, buttons: [{ label: tr('Close') }] });
  const hint = () => { const s = scanners.find((x) => x.id === $('[name=scanner]', m.el).value); $('#pkSHint', m.el).textContent = s ? s.hint : ''; };
  $('[name=scanner]', m.el).onchange = async (e) => { hint(); await api.put('/api/picking/config', { scanner: e.target.value }).catch(() => {}); };
  $('[name=deduct]', m.el).onchange = async (e) => { await api.put('/api/picking/config', { deduct: e.target.checked }).catch(fail); };
  hint();
  if (isAdmin) {
    const drawIntegs = async () => {
      const c2 = await api.get('/api/picking/config');
      $('#pkInteg', m.el).innerHTML = (c2.integrations || []).map((i) => `<div class="pk-integ" data-id="${i.id}"><div class="flex"><b class="grow">${esc(i.name)}</b><span class="pill ${i.enabled ? 'on' : ''}">${i.enabled ? tr('On') : tr('Off')}</span></div>
        <div class="small muted">${esc(i.base_url || '')}${i.has_key ? ' · 🔑 ' + tr('key set') : ''}${i.last_status ? ' · ' + esc(i.last_status) : ''}</div>
        <div class="flex" style="margin-top:4px"><button class="btn sm" data-edit>${tr('Edit')}</button><button class="btn sm danger" data-del>${tr('Remove')}</button></div></div>`).join('') || `<div class="empty">${tr('No external systems connected')}</div>`;
      $$('[data-edit]', $('#pkInteg', m.el)).forEach((b) => (b.onclick = () => integDialog((c2.integrations || []).find((x) => x.id == b.closest('[data-id]').dataset.id), drawIntegs)));
      $$('[data-del]', $('#pkInteg', m.el)).forEach((b) => (b.onclick = async () => { if (!(await confirmBox(tr('Remove this connection?'), tr('Remove'), 'danger'))) return; await api.del('/api/picking/integrations/' + b.closest('[data-id]').dataset.id); drawIntegs(); }));
    };
    $('#pkAddInteg', m.el).onclick = () => integDialog(null, drawIntegs);
    drawIntegs();
  }
}

function integDialog(it, after) {
  it = it || {};
  modal({
    title: it.id ? tr('Edit connection') : tr('Add inventory system'),
    body: `<form id="pkIf">${formHtml([
      { name: 'name', label: tr('Name') + ' *', value: it.name || '', placeholder: 'e.g. Our WMS, Exact, Picqer' },
      { name: 'system', label: tr('Type'), value: it.system || 'generic', placeholder: 'generic / exact / picqer / …' },
      { name: 'base_url', label: tr('Webhook URL') + ' (https://…)', value: it.base_url || '', wide: true, placeholder: 'https://example.com/fieldplan/stock' },
      { name: 'api_key', label: tr('API key') + (it.has_key ? ' (' + tr('leave empty to keep the current key') + ')' : ''), value: '', wide: true, placeholder: it.has_key ? '•••••••• (unchanged)' : '' },
      { name: 'enabled', label: tr('Send scans to this system'), type: 'checkbox', wide: true, value: it.enabled ? 1 : 0 }])}
      <p class="small muted">${tr('FieldPlan sends a small JSON message (item, quantity, pick or return, work order, who) to this URL on every scan. The API key is sent as a Bearer token and is never shown again.')}</p></form>`,
    buttons: [{ label: tr('Cancel') }, { label: tr('Save'), cls: 'primary', onClick: async (c, mm) => {
      const d = readForm($('#pkIf', mm));
      if (!d.name) return toast(tr('Name is required'), 'error');
      const payload = { name: d.name, system: d.system, base_url: d.base_url, enabled: !!d.enabled };
      if (d.api_key) payload.api_key = d.api_key;
      try { if (it.id) await api.put('/api/picking/integrations/' + it.id, payload); else await api.post('/api/picking/integrations', payload); c(); toast(tr('Saved'), 'ok'); after && after(); } catch (e) { fail(e); }
    } }]
  });
}
