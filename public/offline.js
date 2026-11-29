/* Offline support + "install as app" for mechanics' phones */
'use strict';
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
function updateOnlineBar() {
  let bar = document.getElementById('offlineBar');
  if (navigator.onLine) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'offlineBar'; bar.className = 'offline-bar'; document.body.appendChild(bar); }
  bar.textContent = 'No connection — you see the last downloaded agenda and work orders. Changes can be saved again once you are back online.';
}
window.addEventListener('online', () => { updateOnlineBar(); if (ME) router(); });
window.addEventListener('offline', updateOnlineBar);
updateOnlineBar();

// Download the coming two weeks of work for mechanics so it is available without connection
async function prefetchForOffline() {
  if (!ME || ME.role !== 'mechanic' || !navigator.onLine) return;
  try {
    const s = startOfWeek(new Date()), e = addDays(s, 14);
    const appts = await api.get(`/api/appointments?from=${isoLocal(s)}&to=${isoLocal(e)}`);
    await api.get('/api/workorders');
    await api.get('/api/measurement-forms');
    for (const id of [...new Set(appts.map((a) => a.workorder_id).filter(Boolean))]) {
      const w = await api.get('/api/workorders/' + id).catch(() => null);
      if (w?.object_id && can('m.history')) await api.get(`/api/objects/${w.object_id}/history`).catch(() => {});
    }
  } catch {}
  await prefetchManuals();
}
// Manuals are always available to mechanics — also without connection: all articles and their PDF/photo attachments are stored on the phone
async function prefetchManuals() {
  try {
    await api.get('/api/manual-folders').catch(() => []);
    const list = await api.get('/api/manuals');
    for (const a of list) {
      const art = await api.get('/api/manuals/' + a.id).catch(() => null);
      for (const f of art?.attachments || []) if (/^(image\/|application\/pdf)/.test(f.mime || '') && f.size < 30 * 1024 * 1024) await fetch('/files/' + f.id).catch(() => {});
    }
  } catch {}
}
setTimeout(prefetchForOffline, 4000);
setInterval(prefetchForOffline, 15 * 60e3);

// clear cached data on logout (privacy on shared devices)
const _logout = logout;
logout = async function () { try { navigator.serviceWorker?.controller?.postMessage('logout'); } catch {} return _logout(); };

// "Install as app" hint for phones (Android shows a real install button)
let _installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _installEvt = e; });
async function installApp() {
  if (_installEvt) { _installEvt.prompt(); _installEvt = null; return; }
  modal({ title: 'Install FieldPlan on your phone', body: `<p><b>iPhone / iPad (Safari):</b> tap the share button <span style="font-size:18px">⬆︎</span> and choose <b>“Add to Home Screen”</b>.</p><p><b>Android (Chrome):</b> tap the menu <b>⋮</b> and choose <b>“Install app”</b> or “Add to Home screen”.</p><p class="muted small">FieldPlan then opens like a normal app, without the browser address bar.</p>`, buttons: [{ label: 'OK', cls: 'primary' }] });
}
