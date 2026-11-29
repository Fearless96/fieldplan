/* Integration with the FieldPlan desktop app (only active inside the Windows app) */
'use strict';
(function () {
  const D = window.fieldplanDesktop;
  if (!D) return;
  document.documentElement.classList.add('is-desktop');
  let state = { status: 'idle' };
  function render() {
    let bar = document.getElementById('updateBar');
    const show = ['available', 'downloading', 'downloaded', 'backup', 'error', 'checking', 'latest'].includes(state.status);
    if (!show) { bar?.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'updateBar'; bar.className = 'update-bar'; bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:90;box-shadow:0 -2px 10px rgba(0,0,0,.12)'; document.body.appendChild(bar); }
    const notes = state.notes ? `<details style="max-width:520px"><summary>What's new</summary><div class="small" style="white-space:pre-wrap;max-height:160px;overflow:auto">${esc(String(state.notes).replace(/<[^>]+>/g, ''))}</div></details>` : '';
    const close = '<button class="btn sm" data-u="close">✕</button>';
    if (state.status === 'available') bar.innerHTML = `🎁 <b>FieldPlan ${esc(state.version)} is available</b> (you have ${esc(state.current)}). ${notes}<span class="grow"></span><button class="btn sm primary" data-u="install">Install now</button><button class="btn sm" data-u="later">Later</button><button class="btn sm" data-u="skip">Skip this version</button>`;
    else if (state.status === 'downloading') bar.innerHTML = `⬇ Downloading update ${esc(state.version || '')}… <b>${state.percent || 0}%</b><span class="grow"></span>`;
    else if (state.status === 'backup') bar.innerHTML = '💾 Making a backup before the update…';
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
  if ($('#uss')) $('#uss').onclick = async () => { await api.put('/api/settings', { update_source: $('#us').value.trim() }); toast('Saved — applies after restarting FieldPlan', 'ok'); };
});
