/* Integration with the FieldPlan desktop app (only active inside the Windows app) */
'use strict';
(function () {
  const D = window.fieldplanDesktop;
  if (!D) return;
  document.documentElement.classList.add('is-desktop');
  let state = { status: 'idle' };
  function render() {
    let bar = document.getElementById('updateBar');
    const show = ['available', 'downloading', 'downloaded', 'backup', 'error', 'checking', 'latest', 'rollback-backup', 'rollback-download', 'rollback-install'].includes(state.status);
    if (!show) { bar?.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'updateBar'; bar.className = 'update-bar'; bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:90;box-shadow:0 -2px 10px rgba(0,0,0,.12)'; document.body.appendChild(bar); }
    const notes = state.notes ? `<details style="max-width:520px"><summary>What's new</summary><div class="small" style="white-space:pre-wrap;max-height:160px;overflow:auto">${esc(String(state.notes).replace(/<[^>]+>/g, ''))}</div></details>` : '';
    const close = '<button class="btn sm" data-u="close">✕</button>';
    if (state.status === 'available') bar.innerHTML = `🎁 <b>FieldPlan ${esc(state.version)} is available</b> (you have ${esc(state.current)}). ${notes}<span class="grow"></span><button class="btn sm primary" data-u="install">Install now</button><button class="btn sm" data-u="later">Later</button><button class="btn sm" data-u="skip">Skip this version</button>`;
    else if (state.status === 'downloading') bar.innerHTML = `⬇ Downloading update ${esc(state.version || '')}… <b>${state.percent || 0}%</b><span class="grow"></span>`;
    else if (state.status === 'backup') bar.innerHTML = '💾 Making a backup before the update…';
    else if (state.status === 'rollback-backup') bar.innerHTML = `⏪ <span>Going back to version</span> ${esc(state.version)} — <span>making a safety backup…</span>`;
    else if (state.status === 'rollback-download') bar.innerHTML = `⏪ <span>Going back to version</span> ${esc(state.version)} — <span>downloading and checking the installer…</span> <b>${state.percent || 0}%</b>`;
    else if (state.status === 'rollback-install') bar.innerHTML = `⏪ <span>Installing version</span> ${esc(state.version)} — <span>FieldPlan restarts in a moment…</span>`;
    else if (state.status === 'downloaded') bar.innerHTML = '🔄 Installing update — FieldPlan restarts in a moment…';
    else if (state.status === 'checking') bar.innerHTML = `🔎 Checking for updates…<span class="grow"></span>${close}`;
    else if (state.status === 'latest') bar.innerHTML = `✓ You have the latest version (${esc(state.current)}).<span class="grow"></span>${close}`;
    else if (state.status === 'error') bar.innerHTML = `⚠ ${esc(state.error || 'Update failed')}<span class="grow"></span>${close}`;
    bar.querySelectorAll('[data-u]').forEach((b) => (b.onclick = () => {
      const a = b.dataset.u;
      if (a === 'install') D.installUpdate();
      if (a === 'skip') D.skipUpdate();
      if (a === 'later' || a === 'close') { state = { ...state, status: a === 'later' ? 'later' : 'idle' }; bar.remove(); }
    }));
  }
  D.onUpdate((s) => { state = s; render(); });
  D.updateState().then((s) => { state = s; render(); });
  // extra buttons in the top bar: new window / sign in as someone else
  const addButtons = () => {
    const u = document.querySelector('.topbar .user');
    if (!u || u.querySelector('[data-newwin]')) return;
    u.insertAdjacentHTML('afterbegin', '<button class="btn sm" data-newwin title="Open a second window, e.g. for another department or user">＋ Window</button>');
    if (D.minimize) { u.insertAdjacentHTML('beforeend', '<button class="btn sm min-btn" data-minimize title="Minimize to the taskbar — click FieldPlan in the taskbar to return in full screen">▁ Minimize</button>'); u.querySelector('[data-minimize]').onclick = () => D.minimize(); }
    u.querySelector('[data-newwin]').onclick = () => modal({ title: 'Open another window', body: '<p>Open a second FieldPlan window. You can sign in there as another user (for example the planner and the administration on the same computer).</p>',
      buttons: [{ label: 'Same user', onClick: (c) => { c(); D.newWindow(false); } }, { label: 'Sign in as another user', cls: 'primary', onClick: (c) => { c(); D.newWindow(true); } }] });
  };
  new MutationObserver(addButtons).observe(document.documentElement, { childList: true, subtree: true });
})();

// Settings → updates section (works in browser too; the install button only in the desktop app)
route(/^#\/updates$/, async () => {
  const el = page('Updates', '');
  const v = await api.get('/api/version');
  const D = window.fieldplanDesktop;
  const info = D ? await D.info() : null;
  el.innerHTML = `<div class="panel"><h2>Version</h2><div class="kv"><div>FieldPlan on the main computer</div><div><b>${esc(v.version)}</b></div>${info ? `<div>This computer</div><div><b>${esc(info.version)}</b> (${info.mode === 'server' ? 'main computer' : 'workstation'})</div>` : ''}</div>
      ${D ? '<p><button class="btn primary" id="chk">Check for updates now</button></p>' : '<p class="small muted">Updates are installed through the FieldPlan desktop app. Phones and browsers always get the latest version automatically from the main computer.</p>'}
      <p class="small muted">FieldPlan checks for updates when it starts and every 12 hours. When a new version is available, everyone using the desktop app sees a message and chooses when to install it. On the main computer a backup is made automatically before installing.</p></div>
    ${ME.role === 'admin' ? `<div class="panel"><h2>Update source</h2><p class="small">Where FieldPlan looks for new versions. Normally this is set already; only change it if your supplier tells you to.</p>
      <div class="flex"><input id="us" value="${esc(v.update_source || '')}" placeholder="e.g. github:yourcompany/fieldplan or https://updates.example.com/fieldplan"><button class="btn" id="uss">Save</button></div></div>` : ''}`;
  if ($('#chk')) $('#chk').onclick = () => D.checkUpdates();
  if (D && ME.role === 'admin') versionHistoryPanel(el, D, info, v);
  if ($('#uss')) $('#uss').onclick = async () => { await api.put('/api/settings', { update_source: $('#us').value.trim() }); toast('Saved — applies after restarting FieldPlan', 'ok'); };
});

// ---------- version history & going back to an earlier version ----------
async function versionHistoryPanel(el, D, info, v) {
  const box = document.createElement('div'); box.className = 'panel'; box.id = 'rollbackBox'; el.appendChild(box);
  const isServer = info.mode === 'server';
  const r = await D.releases();
  const vi = isServer ? await api.get('/api/version-info').catch(() => null) : null;
  const backups = isServer ? (await api.get('/api/backups').catch(() => ({ backups: [] }))).backups : [];
  box.innerHTML = `<h2>⏪ Version history & going back</h2>
    ${r.held ? `<div class="internal" style="margin-bottom:10px">⏸ <span>Automatic updates are paused at version</span> <b>${esc(r.held)}</b>. <button class="btn sm primary" id="rbResume">Resume updates</button></div>` : ''}
    ${vi && vi.data_newer ? `<div class="internal" style="margin-bottom:10px">ℹ <span>The data was also used by a newer version</span> (${esc(vi.newest_used)}). <span>That is safe: newer information is kept and comes back when you update again.</span></div>` : ''}
    <p class="small muted">A new version not working as it should? Go back to an earlier version here. ${isServer ? 'A safety backup is made first and your data is kept.' : 'This computer only installs the program; the data stays on the main computer.'} The installer is downloaded from the official release and checked before installing, and automatic updates are paused until you resume them.</p>
    ${r.ok ? `<table class="list"><thead><tr><th>Version</th><th>Released</th><th></th></tr></thead><tbody>${r.releases.map((x) => `<tr><td><b>${esc(x.version)}</b> ${x.current ? '<span class="badge accepted">installed</span>' : x.newer ? '<span class="badge sent">newer</span>' : ''}${x.notes ? `<details class="small"><summary>What changed</summary><div style="white-space:pre-wrap;max-height:160px;overflow:auto">${esc(x.notes.replace(/<[^>]+>/g, '').slice(0, 3000))}</div></details>` : ''}</td>
      <td class="small">${x.date ? fmt.date(x.date.slice(0, 10)) : ''}</td>
      <td class="nowrap">${x.current ? '' : !x.complete ? '<span class="small muted">not installable</span>' : `<button class="btn sm ${x.newer ? '' : 'danger'}" data-rb="${esc(x.version)}">${x.newer ? 'Install this version' : '⏪ Go back to this version'}</button>`}</td></tr>`).join('')}</tbody></table>`
      : `<div class="small" style="color:var(--bad)">${esc(r.error)}</div>`}`;
  if ($('#rbResume', box)) $('#rbResume', box).onclick = async () => { await D.resumeUpdates(); toast('Automatic updates resumed', 'ok'); box.remove(); versionHistoryPanel(el, D, info, v); };
  $$('[data-rb]', box).forEach((b) => (b.onclick = () => {
    const ver = b.dataset.rb;
    // restore points: backups made right before updates / roll-backs (show the version that made them) and manual ones
    const points = backups.filter((x) => /pre-update|pre-rollback|manual/.test(x.reason)).slice(0, 12);
    modal({ title: `⏪ Version ${ver}`, wide: true,
      body: `<p><span>FieldPlan goes from version</span> <b>${esc(info.version)}</b> <span>to version</span> <b>${esc(ver)}</b>.</p>
        <ol class="small"><li>${isServer ? 'A safety backup of all data is made.' : 'Nothing changes in the data (it is on the main computer).'}</li><li>The installer of version ${esc(ver)} is downloaded from the official release and its checksum is checked. A damaged download is never installed.</li><li>FieldPlan closes, installs version ${esc(ver)} and starts again (Windows may ask for permission).</li><li>Automatic updates are paused at ${esc(ver)} until you resume them under Updates.</li></ol>
        ${isServer ? `<h3>Data</h3><label class="check"><input type="radio" name="rbData" value="keep" checked> <span><b>Keep all data</b> <span class="small muted">(recommended — everything entered stays; information of newer features is kept and comes back after updating again)</span></span></label>
        ${points.length ? `<label class="check"><input type="radio" name="rbData" value="restore"> <span><b>Go back to a backup</b> <span class="small muted">(everything entered after that moment is replaced — the safety backup made now keeps it)</span></span></label>
          <select id="rbBackup" class="notr" style="margin-left:26px;width:auto" disabled>${points.map((x) => `<option value="${esc(x.name)}">${fmt.dt(x.created.replace('T', ' ').slice(0, 16))} — ${esc(x.reason)}${x.version ? ' — v' + esc(x.version) : ''}</option>`).join('')}</select>` : ''}` : ''}
        <p class="small muted" style="margin-top:10px">${isServer ? 'Tip: let the other computers follow — they show a message to install the same version.' : ''}</p>`,
      onOpen: (m) => $$('[name=rbData]', m).forEach((x) => (x.onchange = () => { const s2 = $('#rbBackup', m); if (s2) s2.disabled = $('[name=rbData]:checked', m).value !== 'restore'; })),
      buttons: [{ label: 'Cancel' }, { label: `⏪ Go to version ${ver}`, cls: 'danger', onClick: async (c, m) => {
        const restore = isServer && $('[name=rbData]:checked', m)?.value === 'restore' ? $('#rbBackup', m).value : null;
        if (restore && !(await yesNo('Replace the data by this backup?', 'Everything entered after that backup is replaced. A safety backup of the current data is made first, so it is never lost.'))) return;
        c();
        const res = await D.rollback({ version: ver, restore });
        if (res && !res.ok) toast(res.error, 'error');
      } }] });
  }));
}
// a workstation follows the version of the main computer (e.g. after going back there)
(function () {
  const D = window.fieldplanDesktop; if (!D) return;
  let shown = false;
  const check = async () => {
    if (shown || !ME || ME.role === 'mechanic') return;
    const info = await D.info().catch(() => null); if (!info || info.mode !== 'workstation') return;
    const v = await api.get('/api/version').catch(() => null); if (!v || !v.version || v.version === info.version) return;
    const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
    if (cmp(info.version, v.version) <= 0) return; // older workstation: the normal update offer handles it
    shown = true;
    const bar = document.createElement('div'); bar.className = 'update-bar'; bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:90';
    bar.innerHTML = `⏪ <span>The main computer runs FieldPlan</span> <b>${esc(v.version)}</b>, <span>this computer</span> <b>${esc(info.version)}</b>.<span class="grow"></span><button class="btn sm primary" data-match>Install ${esc(v.version)} here</button><button class="btn sm" data-close>✕</button>`;
    document.body.appendChild(bar);
    bar.querySelector('[data-close]').onclick = () => bar.remove();
    bar.querySelector('[data-match]').onclick = async () => { const r = await D.rollback({ version: v.version }); if (r && !r.ok) toast(r.error, 'error'); };
  };
  setTimeout(check, 4000); setInterval(check, 30 * 60e3);
})();
