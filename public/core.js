/* FieldPlan — core helpers, router, shared components */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');
let ME = null, SETTINGS = {};
const can = (...keys) => !!ME && keys.some((k) => (ME.perms || []).includes(k));

// Pop-out windows: open the current (or a given) view in a separate, chrome-less window so it can be
// placed on a second monitor (e.g. e-mail or the planning board). In the desktop app this opens a real
// second window on the same login; in a browser it opens a second window/tab.
const IS_POPOUT = (() => { try { return new URLSearchParams(location.search).get('popout') === '1'; } catch { return false; } })();
if (IS_POPOUT) { document.documentElement.classList.add('popout'); try { document.body && document.body.classList.add('popout'); } catch {} }
function popOut(hash) {
  hash = hash || location.hash || '#/';
  const name = 'fp_' + hash.replace(/[^\w]/g, '_');
  const url = location.origin + location.pathname + '?popout=1' + hash;
  const w = window.open(url, name, 'width=1200,height=850,menubar=no,toolbar=no,location=no');
  if (w) { try { w.focus(); } catch {} } else { toast(tr('Allow pop-up windows to open a second window'), 'error'); }
}
// Open a small create form (new customer / new location) in its own window. When that window saves the record it
// posts the new record back and closes itself; onCreated(record) then runs here so the opener can use it straight
// away (e.g. select the brand-new customer in a work order). Falls back to a modal if pop-ups are blocked.
function popOutForm(hash, onCreated, fallback) {
  const name = 'fp_new_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
  const url = location.origin + location.pathname + '?popout=1&return=1' + hash;
  const w = window.open(url, name, 'width=860,height=900,menubar=no,toolbar=no,location=no');
  if (!w) { if (fallback) fallback(); else toast(tr('Allow pop-up windows to open a second window'), 'error'); return; }
  const handler = (ev) => {
    if (ev.origin !== location.origin || ev.source !== w || !ev.data || ev.data.fp !== 'created') return;
    window.removeEventListener('message', handler);
    try { onCreated && onCreated(ev.data); } catch (e) { fail(e); }
  };
  window.addEventListener('message', handler);
  try { w.focus(); } catch {}
}
// true when this window was opened by popOutForm (so a saved record should be reported back and the window closed)
const IS_RETURN_POPOUT = (() => { try { return IS_POPOUT && new URLSearchParams(location.search).get('return') === '1'; } catch { return false; } })();
// called from a create form in a return-popout after a successful save
function postCreated(data) {
  try { if (window.opener && !window.opener.closed) window.opener.postMessage({ fp: 'created', ...data }, location.origin); } catch {}
  setTimeout(() => { try { window.close(); } catch {} }, 60);
}
// Refresh the current view: re-run the current route so all data on the page is fetched again. Works in any
// window, including pop-outs. Lighter than a full browser reload and keeps you on the same screen.
let _refreshing = false;
async function refreshPage() {
  if (_refreshing || !ME) return;
  _refreshing = true;
  const btn = $('.refresh-btn'); btn && btn.classList.add('spin');
  const started = Date.now();
  try { await router(); toast(tr('Page refreshed'), 'ok'); }
  catch (e) { fail(e); }
  finally {
    // keep the spin visible briefly so a fast refresh is still noticeable
    setTimeout(() => { _refreshing = false; const b = $('.refresh-btn'); b && b.classList.remove('spin'); }, Math.max(0, 300 - (Date.now() - started)));
  }
}

async function api(method, url, body, opts = {}) {
  const init = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  if (res.status === 428 && ME) { forcePasswordChange(); const e = new Error('Choose a new password first'); e.silent = true; throw e; }
  if (res.status === 401 && !opts.noRedirect) { const wasIn = !!ME; ME = null; renderLogin(wasIn ? 'Your session has expired. Please sign in again.' : ''); throw new Error('Not logged in'); }
  if (opts.raw) { if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || res.statusText); } return res; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || res.statusText); err.field = data.field; throw err; }
  return data;
}
api.get = (u) => api('GET', u); api.post = (u, b) => api('POST', u, b ?? {}); api.put = (u, b) => api('PUT', u, b); api.del = (u) => api('DELETE', u);

function toast(msg, type = '') {
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg;
  $('#toast-root').appendChild(t); setTimeout(() => t.remove(), type === 'error' ? 5000 : 2600);
}
// Errors point at the field they belong to: the field is marked red with the message underneath
function showFieldError(field, message) {
  const scope = [...document.querySelectorAll('.modal-bg')].pop() || document.getElementById('main') || document.getElementById('m-body') || document;
  const el = scope.querySelector(`[name="${CSS.escape(field)}"]`) || scope.querySelector(`[name="custom:${CSS.escape(field)}"]`);
  if (!el) return false;
  scope.querySelectorAll('.field-msg').forEach((m) => m.parentNode.removeChild(m));
  el.classList.add('field-error');
  const msg = document.createElement('div'); msg.className = 'field-msg'; msg.textContent = message;
  (el.closest('label') || el.parentElement).appendChild(msg);
  const clear = () => { el.classList.remove('field-error'); if (msg.parentNode) msg.parentNode.removeChild(msg); el.removeEventListener('input', clear); el.removeEventListener('change', clear); };
  el.addEventListener('input', clear); el.addEventListener('change', clear);
  el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => el.focus(), 200);
  return true;
}
const fail = (e) => { if (e?.silent) return; if (e?.field) showFieldError(e.field, e.message); toast(e?.message || String(e), 'error'); };
// Open a website (webmail, a supplier/bank portal, any web app) in a window: inside the FieldPlan
// desktop app it opens an in-app window that stays signed in; in a normal browser it opens a new tab.
function openWebApp(url, title) {
  if (!url) return false;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const D = window.fieldplanDesktop;
  if (D && D.openWeb) { try { D.openWeb(url, title || 'FieldPlan'); return true; } catch (e) {} }
  window.open(url, '_blank', 'noopener');
  return false;
}

function modal({ title, body, wide, buttons = [], onOpen }) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="mh"><h2>${esc(title)}</h2><button class="x" data-x>&times;</button></div>
    <div class="mb">${body}</div>${buttons.length ? `<div class="mf">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-b="${i}">${esc(b.label)}</button>`).join('')}</div>` : ''}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  $('[data-x]', bg).onclick = close;
  buttons.forEach((b, i) => { $(`[data-b="${i}"]`, bg).onclick = async (ev) => { ev.target.disabled = true; try { await b.onClick?.(close, bg); } catch (e) { fail(e); } finally { ev.target.disabled = false; } if (!b.onClick) close(); }; });
  $('#modal-root').appendChild(bg);
  onOpen?.(bg);
  if (typeof showHelp === 'function' && $('.mb input:not([type=hidden]), .mb select, .mb textarea', bg)) { const ib = document.createElement('button'); ib.type = 'button'; ib.className = 'info-btn'; ib.title = 'What do these fields mean?'; ib.textContent = 'i'; ib.onclick = () => showHelp(bg, title); $('.mh h2', bg).appendChild(ib); }
  setTimeout(() => $('input:not([type=hidden]), textarea, select', $('.mb', bg))?.focus(), 30);
  return { el: bg, close };
}
function confirmBox(msg, okLabel = 'OK', cls = 'primary') {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({ title: 'Confirm', body: `<p>${esc(msg)}</p>`, buttons: [{ label: 'Cancel', onClick: (c) => { done = true; c(); resolve(false); } }, { label: okLabel, cls, onClick: (c) => { done = true; c(); resolve(true); } }] });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe($('#modal-root'), { childList: true });
  });
}

// A question with the buttons Yes and No (resolves true only for Yes)
function yesNo(question, detail = '') {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({ title: 'Confirm', body: `<p><b>${esc(question)}</b></p>${detail ? `<p class="small muted">${esc(detail)}</p>` : ''}`,
      buttons: [{ label: 'No', onClick: (c) => { done = true; c(); resolve(false); } }, { label: 'Yes', cls: 'danger', onClick: (c) => { done = true; c(); resolve(true); } }] });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe($('#modal-root'), { childList: true });
  });
}

// ---------- light / dark mode ----------
const THEMES = [['system', '◐ Automatic'], ['light', '☀ Light'], ['dark', '☾ Dark']];
function themePref() { try { return localStorage.getItem('fp-theme') || 'system'; } catch { return 'system'; } }
function applyTheme(pref = themePref()) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0e1a26' : '#1d3b5a');
  $$('.theme-select').forEach((s) => (s.value = pref));
}
function setTheme(pref, save = true) {
  try { localStorage.setItem('fp-theme', pref); } catch {}
  applyTheme(pref);
  if (save && ME) api.put('/api/me/prefs', { theme: pref }).catch(() => {});
}
const themeSelect = (cls = '') => `<select class="theme-select ${cls}" title="Light or dark mode" onchange="setTheme(this.value)">${THEMES.map(([v, l]) => `<option value="${v}" ${themePref() === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());
// the user's own choice follows them to every device
function adoptUserTheme() { if (ME?.prefs?.theme && ME.prefs.theme !== themePref()) setTheme(ME.prefs.theme, false); }

// ---------- text size (5 steps; option 1 = the normal size) ----------
const TEXT_SIZES = [['1', 'Normal', 1], ['2', 'Large', 1.12], ['3', 'Larger', 1.25], ['4', 'Extra large', 1.4], ['5', 'Biggest', 1.6]];
function textSizePref() { try { return Number(localStorage.getItem('fp-textsize')) || 1; } catch { return 1; } }
function applyTextSize(opt = textSizePref()) {
  const row = TEXT_SIZES.find((t) => Number(t[0]) === Number(opt)) || TEXT_SIZES[0];
  try { document.documentElement.style.zoom = row[2]; } catch {}
  $$('.textsize-select').forEach((s) => (s.value = row[0]));
}
function setTextSize(opt, save = true) {
  try { localStorage.setItem('fp-textsize', String(opt)); } catch {}
  applyTextSize(opt);
  if (save && ME) api.put('/api/me/prefs', { text_size: Number(opt) }).catch(() => {});
}
const textSizeSelect = (cls = '') => `<label class="textsize-field"><span class="textsize-label">Character size / scaling</span><select class="textsize-select ${cls}" title="Character size / scaling" onchange="setTextSize(this.value)">${TEXT_SIZES.map(([v, l, s]) => `<option value="${v}" ${textSizePref() == v ? 'selected' : ''}>${esc(v)} — ${esc(l)} (${Math.round(s * 100)}%)</option>`).join('')}</select></label>`;
function adoptUserTextSize() { if (ME?.prefs?.text_size && Number(ME.prefs.text_size) !== textSizePref()) setTextSize(Number(ME.prefs.text_size), false); else applyTextSize(); }

// ---------- formatting ----------
const pad = (n) => String(n).padStart(2, '0');
const fmt = {
  money: (n) => '€ ' + (Number(n) || 0).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  num: (n) => (Number(n) || 0).toLocaleString('nl-NL', { maximumFractionDigits: 2 }),
  date: (s) => { if (!s) return ''; const d = new Date(s.length <= 10 ? s + 'T00:00' : s.replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' }); },
  dt: (s) => { if (!s) return ''; const d = new Date(s.replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleDateString('nl-NL') + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); },
  time: (s) => (s ? s.slice(11, 16) : ''),
  dayName: (d) => d.toLocaleDateString(typeof uiLocale === 'function' ? uiLocale() : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
  size: (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')
};
// "who last worked on it": time in the server's UTC notation → "today 14:05", "yesterday 09:12" or a date
function agoText(s) {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T') + (/[zZ+]/.test(String(s).slice(10)) ? '' : 'Z'));
  if (isNaN(d)) return s;
  const t = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 864e5);
  return diff === 0 ? `${tr('today')} ${t}` : diff === 1 ? `${tr('yesterday')} ${t}` : `${fmt.date(isoDate(d))} ${t}`;
}
const lastCell = (r) => `<td class="small nowrap last-cell">${r.last_by_name ? `<b class="notr">${esc(r.last_by_name)}</b><div class="muted">${esc(agoText(r.last_at))}</div>` : '<span class="muted">—</span>'}</td>`;
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoLocal = (d) => `${isoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const todayIso = () => isoDate(new Date());
const startOfWeek = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (name, color) => `<span class="avatar" style="background:${esc(color || '#888')}">${esc(initials(name))}</span>`;
const ROLE_SHORT = { admin: 'Administrator', office: 'Office', planner: 'Planner', administration: 'Administration', calculator: 'Calculator', viewer: 'Viewer', mechanic: 'Mechanic' };
const empTag = (role) => (role && role !== 'mechanic' ? ` <span class="badge">${esc(tr(ROLE_SHORT[role] || role))}</span>` : '');
const STATUS_LABEL = { new: 'New', planned: 'Planned', in_progress: 'In progress', completed: 'Completed', invoiced: 'Invoiced', cancelled: 'Cancelled', draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected', paid: 'Paid', partial: 'Partly paid', overdue: 'Overdue', expired: 'Expired' };
const badge = (s) => `<span class="badge ${esc(s)}">${esc(STATUS_LABEL[s] || s)}</span>`;
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
// true while the user is busy with a form field or dialog → auto-refresh must wait
const userBusy = () => !!document.querySelector('.modal-bg') || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- forms ----------
function field(f, data = {}) {
  const v = f.value !== undefined ? f.value : data[f.name];
  const attrs = `name="${esc(f.name)}" ${f.required ? 'required' : ''} ${f.readonly ? 'readonly' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.attrs || ''}`;
  let input;
  if (f.type === 'textarea') input = `<textarea ${attrs} class="${f.cls || ''}" style="${f.rows ? `min-height:${f.rows * 22}px` : ''}">${esc(v)}</textarea>`;
  else if (f.type === 'select') {
    const opts = (typeof f.options === 'function' ? f.options() : f.options || []).map((o) => (Array.isArray(o) ? o : [o, o]));
    input = `<select ${attrs}>${f.empty !== false ? `<option value="">${esc(f.empty || '')}</option>` : ''}${opts.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v ?? '') ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
  } else if (f.type === 'checkbox') return `<label class="check ${f.wide ? 'wide' : ''}"><input type="checkbox" ${attrs} ${Number(v) ? 'checked' : ''}> ${esc(f.label)}</label>`;
  else input = `<input type="${f.type || 'text'}" ${attrs} value="${esc(v)}" ${f.type === 'number' ? `step="${f.step || 'any'}"` : ''}>`;
  return `<label class="f ${f.wide ? 'wide' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
}
const formHtml = (defs, data) => `<div class="form-grid">${defs.map((d) => (typeof d === 'string' ? d : field(d, data))).join('')}</div>`;
function readForm(el) {
  const out = {}; const custom = {};
  // required fields are checked before anything is sent
  for (const i of $$('[required]', el)) {
    if (!String(i.value || '').trim()) { const lbl = i.closest('label')?.querySelector('span')?.textContent?.replace(' *', '') || i.name; const e = new Error(`"${lbl}" is required`); e.field = i.name; throw e; }
  }
  for (const i of $$('[name]', el)) {
    let v;
    if (i.type === 'checkbox') v = i.checked ? 1 : 0;
    else if (i.type === 'number') v = i.value === '' ? null : Number(i.value);
    else v = i.value;
    if (i.name.startsWith('custom:')) custom[i.name.slice(7)] = v; else out[i.name] = v;
  }
  if (Object.keys(custom).length) out.custom_json = custom;
  return out;
}
const parseJson = (s, d = {}) => { try { return JSON.parse(s || '') || d; } catch { return d; } };

// ---------- router ----------
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
let cleanups = [], navSeq = 0;
function onCleanup(fn) { cleanups.push(fn); }
async function router() {
  if (!ME) return;
  const seq = ++navSeq;
  for (const fn of cleanups.splice(0)) { try { fn(); } catch {} }
  const h = location.hash || '';
  const isMech = ME.role === 'mechanic';
  // the order-picking station is a shared warehouse terminal: anyone granted "picking" may open it, even a mechanic
  const mechAllowed = (hh) => hh.startsWith('#/m/') || (hh.startsWith('#/picking') && can('picking'));
  if (!h || h === '#/' || (isMech && !mechAllowed(h))) { location.hash = isMech ? '#/m/agenda' : (NAV.find((n) => n.href && (!n.perm || can(...n.perm)) && (!n.roles || n.roles.includes(ME.role)))?.href || '#/m/agenda'); return; }
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      if (h.startsWith('#/m/')) renderMechanicShell(); else renderShell();
      try { await fn(...m.slice(1)); } catch (e) { if (seq === navSeq) fail(e); }
      return;
    }
  }
  renderShell(); $('#main').innerHTML = '<div class="empty">Page not found</div>';
}
window.addEventListener('hashchange', router);
const go = (h) => { location.hash = h; };

// ---------- login ----------
// After the administrator reset a password the user must choose a new one before continuing
let _pwModal = null;
function forcePasswordChange() {
  if (_pwModal && document.body.contains(_pwModal.el)) return;
  _pwModal = modal({ title: 'Choose a new password', body: `<p>Your password was reset by the administrator. Choose your own new password to continue.</p><form>${formHtml([{ name: 'current', label: 'Temporary password', type: 'password' }, { name: 'password', label: 'New password (min. 6 characters)', type: 'password' }, { name: 'password2', label: 'Repeat new password', type: 'password' }])}</form>`,
    buttons: [{ label: 'Log out', onClick: (c) => { c(); logout(); } }, { label: 'Save new password', cls: 'primary', onClick: async (c, m) => {
      const d = readForm($('form', m)); if (d.password !== d.password2) throw new Error('The new passwords are not the same');
      await api.post('/api/me/password', d); ME.must_change_password = 0; c(); toast('Password changed', 'ok'); router();
    } }] });
  $('.x', _pwModal.el).remove();
}
function renderLogin(message = '') {
  $('#app').innerHTML = `<div class="login"><form class="box" id="lf">
    <div class="logo"><img src="/icon.svg" alt=""> FieldPlan</div>${message ? `<div class="internal" style="margin-bottom:12px">${esc(message)}</div>` : ''}
    <label class="f"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" required></label>
    <label class="f"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn primary lg" style="width:100%;justify-content:center">Log in</button>
    <div style="text-align:right;margin-top:10px">${langSelect()}</div>
    <p class="small muted hidden" id="demoHint" style="margin-top:16px">Demo accounts: <b>admin</b>/admin123 · <b>planner</b>/planner123 · <b>boekhouding</b>/admin123 · mechanics <b>jan</b>, <b>piet</b>, <b>sanne</b>/monteur123</p>
  </form></div>`;
  fetch('/api/version').then((r) => r.json()).then((v) => { if (v.demo) $('#demoHint')?.classList.remove('hidden'); if (v.language) adoptLang(v.language); }).catch(() => {});
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/login', readForm(e.target), { noRedirect: true });
      if (r && r.recovered) { modal({ title: 'Administrator password reset', body: `<p>${esc(r.error)}</p>`, buttons: [{ label: 'OK', cls: 'primary' }] }); e.target.reset(); return; }
      ME = await api.get('/api/me'); adoptUserTheme(); adoptUserTextSize(); SETTINGS = await api.get('/api/settings'); adoptLang(); location.hash = ''; router(); if (ME.must_change_password) forcePasswordChange(); else setTimeout(() => window.maybePickCompany?.(), 60);
    } catch (err) { fail(err); }
  };
}
async function logout() { await api.post('/api/logout').catch(() => {}); ME = null; renderLogin(); }

// ---------- office shell ----------
const NAV = [
  { sec: 'Overview' }, { href: '#/dashboard', ico: '▦', label: 'Dashboard', perm: ['dashboard'] }, { href: '#/messages', ico: '💬', label: 'Messages', perm: ['chat'] }, { href: '#/mail', ico: '✉', label: 'Email', perm: ['email.send'] },
  { sec: 'Work' }, { href: '#/workorders', ico: '🛠', label: 'Work orders', perm: ['workorders.view'] },
  { href: '#/planning', ico: '📅', label: 'Planning board', perm: ['planning.edit'] }, { href: '#/agenda-preview', ico: '👁', label: 'Mechanic agendas', perm: ['agendas.view', 'planning.edit'] },
  { sec: 'Relations' }, { href: '#/customers', ico: '👥', label: 'Customers', perm: ['customers.view'] }, { href: '#/objects', ico: '📍', label: 'Objects / locations', perm: ['objects.view'] }, { href: '#/customer-forms', ico: '📨', label: 'Customer forms', perm: ['customer_forms'] },
  { sec: 'Sales & finance' }, { href: '#/calculations', ico: '🧮', label: 'Calculations', perm: ['quotes.view', 'invoices.view'] }, { href: '#/quotes', ico: '📝', label: 'Quotations', perm: ['quotes.view'] }, { href: '#/invoices', ico: '💶', label: 'Invoices', perm: ['invoices.view'] },
  { href: '#/purchasing', ico: '🛒', label: 'Purchasing', perm: ['purchasing'] }, { href: '#/bookkeeping', ico: '📊', label: 'Bookkeeping', perm: ['bookkeeping'] }, { href: '#/year-close', ico: '🔒', label: 'Year-end close', perm: ['bookkeeping', 'invoices.view'] },
  { href: '#/bank', ico: '🏦', label: 'Bank', perm: ['bank'] },
  { href: '#/holds', ico: '⛔', label: 'Payment holds', perm: ['customers.hold'] }, { href: '#/letters', ico: '📄', label: 'Payment letters', perm: ['letters'] },
  { sec: 'Knowledge' }, { href: '#/manuals', ico: '📖', label: 'Manuals' }, { href: '#/vault', ico: '🔐', label: 'Password vault', perm: ['vault.view'] },
  { sec: 'Data' }, { href: '#/items', ico: '📦', label: 'Item database' }, { href: '#/inventory', ico: '🏷', label: 'Inventory', perm: ['inventory', 'items.edit'] }, { href: '#/picking', ico: '📷', label: 'Order picking', perm: ['picking'] }, { href: '#/templates', ico: '🎨', label: 'Layouts & templates', perm: ['templates.edit'] },
  { href: '#/datasheets', ico: '📋', label: 'Data sheets & forms', perm: ['measurements.edit'] }, { href: '#/import', ico: '📥', label: 'Import data', perm: ['import'] }, { href: '#/archive', ico: '🗄', label: 'Archive', perm: ['archive'] },
  { sec: 'System', roles: ['admin'] }, { href: '#/companies', ico: '🏢', label: 'Companies', roles: ['admin'] }, { href: '#/users', ico: '🔑', label: 'Users & permissions', roles: ['admin'] }, { href: '#/backups', ico: '💾', label: 'Backups', roles: ['admin'] }, { href: '#/remote', ico: '🌍', label: 'Remote access', roles: ['admin'] }, { href: '#/updates', ico: '🔄', label: 'Updates', roles: ['admin'] }, { href: '#/settings', ico: '⚙', label: 'Settings', roles: ['admin'] }
];
function renderShell() {
  if ($('#main')) { highlightNav(); return; }
  $('#app').innerHTML = `<div class="shell">
    <header class="topbar"><button class="menu-btn" id="menuBtn">☰</button><div class="brand"><img src="/icon.svg" alt="">FieldPlan</div>
      <div class="search"><input id="gsearch" placeholder="Search customers, objects, work orders, quotations, invoices…" autocomplete="off"><div class="results hidden" id="gresults"></div></div>
      <div class="user"><span id="coSwitch"></span>${langSelect('topbar-theme')}${themeSelect('topbar-theme')}<span>${esc(ME.name)} <span class="muted" style="color:#9fb3c8">(${esc(ME.role)})</span></span>${avatar(ME.name, ME.color)}<button class="btn sm" id="logoutBtn">Log out</button></div></header>
    <nav class="sidebar" id="sidebar">${NAV.filter((n) => (!n.roles || n.roles.includes(ME.role)) && (!n.perm || can(...n.perm))).filter((n, i, arr) => !n.sec || (arr[i + 1] && !arr[i + 1].sec)).map((n) => (n.sec ? `<div class="sec">${esc(n.sec)}</div>` : `<a href="${n.href}"><span class="ico">${n.ico}</span>${esc(n.label)}</a>`)).join('')}
      <div class="side-bottom"><a href="#/account"><span class="ico">👤</span>My account</a><a href="#/feature-request"><span class="ico">💡</span>Request a feature</a><a id="sideLogout" class="side-logout" role="button" style="cursor:pointer"><span class="ico">⏻</span>Sign out</a></div></nav>
    <main class="main" id="main"></main></div>`;
  $('#logoutBtn').onclick = logout;
  $('#sideLogout').onclick = (e) => { e.preventDefault(); logout(); };
  $('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
  const gs = $('#gsearch'), gr = $('#gresults');
  gs.oninput = debounce(async () => {
    if (gs.value.trim().length < 2) return gr.classList.add('hidden');
    const r = await api.get('/api/search?q=' + encodeURIComponent(gs.value.trim()));
    const sec = (t, arr, href, lbl) => (arr.length ? `<div class="grp">${t}</div>` + arr.map((x) => `<a href="${href(x)}">${lbl(x)}</a>`).join('') : '');
    gr.innerHTML = sec('Customers', r.customers, (x) => '#/customers/' + x.id, (x) => `${esc(x.name)} <span class="muted">${esc(x.city)}</span>`)
      + sec('Objects', r.objects, (x) => '#/objects/' + x.id, (x) => `${esc(x.name)} <span class="muted">${esc(x.address)} ${esc(x.city)}</span>`)
      + sec('Work orders', r.workorders, (x) => '#/workorders/' + x.id, (x) => `${esc(x.number)} — ${esc(x.title)}`)
      + sec('Quotations', r.quotes, (x) => '#/quotes/' + x.id, (x) => `${esc(x.number)} — ${esc(x.subject)}`)
      + sec('Invoices', r.invoices, (x) => '#/invoices/' + x.id, (x) => `${esc(x.number)} — ${esc(x.subject)}`) || '<div class="empty">No results</div>';
    gr.classList.remove('hidden');
  });
  gr.onclick = () => { gr.classList.add('hidden'); gs.value = ''; };
  document.addEventListener('click', (e) => { if (!e.target.closest('.search')) gr.classList.add('hidden'); });
  if (typeof loadCompanySwitcher === 'function') loadCompanySwitcher();
  highlightNav();
}
function highlightNav() {
  const h = location.hash;
  $$('#sidebar a').forEach((a) => a.classList.toggle('active', h === a.getAttribute('href') || h.startsWith(a.getAttribute('href') + '/')));
  $('#sidebar')?.classList.remove('open');
}
function page(title, actions = '', crumb = '') {
  const popBtn = IS_POPOUT ? '' : `<button type="button" class="btn sm pop-btn" title="Open this in a separate window — handy for a second monitor" onclick="popOut()">⧉ <span class="pop-lbl">Pop out</span></button>`;
  const refreshBtn = `<button type="button" class="btn sm refresh-btn" title="Refresh — reload all information on this page" onclick="refreshPage()"><span class="refresh-ico">↻</span> <span class="pop-lbl">Refresh</span></button>`;
  $('#main').innerHTML = `${crumb ? `<div class="crumb">${crumb}</div>` : ''}<div class="page-head"><h1>${title}<button type="button" class="info-btn" title="Information about this page" onclick="showHelp()">i</button></h1><div class="actions">${actions}${refreshBtn}${popBtn}</div></div><div id="pc"></div>`;
  $('#main').scrollTop = 0;
  return $('#pc');
}
function tabs(el, defs, active, onChange) {
  el.innerHTML = defs.map(([k, l, c]) => `<a data-k="${k}" class="${k === active ? 'active' : ''}">${l}${c !== undefined && c !== null ? `<span class="count">${c}</span>` : ''}</a>`).join('');
  $$('a', el).forEach((a) => (a.onclick = () => { $$('a', el).forEach((x) => x.classList.toggle('active', x === a)); onChange(a.dataset.k); }));
}

// ---------- attachments (drag & drop from desktop) ----------
const FILE_ICON = (a) => {
  const n = a.original_name.toLowerCase();
  if (/\.(eml|msg)$/.test(n)) return '✉';
  if (/\.pdf$/.test(n)) return '📕';
  if (/\.(docx?|odt|rtf)$/.test(n)) return '📘';
  if (/\.(xlsx?|csv|ods)$/.test(n)) return '📗';
  if (/\.(pptx?|odp)$/.test(n)) return '📙';
  if (/\.(zip|rar|7z)$/.test(n)) return '🗜';
  if (/\.(dwg|dxf)$/.test(n)) return '📐';
  return '📄';
};
async function uploadFiles(type, id, files, kind) {
  if (!files.length) return;
  const fd = new FormData();
  for (const f of files) fd.append('files', f);
  if (kind) fd.append('kind', kind);
  toast(`Uploading ${files.length} file(s)…`);
  await api('POST', `/api/attachments/${type}/${id}`, fd);
  toast('Upload complete', 'ok');
}
function viewFile(a) {
  const lb = document.createElement('div'); lb.className = 'lightbox';
  if (/^image\//.test(a.mime)) lb.innerHTML = `<img src="/files/${a.id}">`;
  else if (a.mime === 'application/pdf') lb.innerHTML = `<iframe src="/files/${a.id}"></iframe>`;
  else { window.open(`/files/${a.id}?download=1`); return; }
  lb.onclick = () => lb.remove(); document.body.appendChild(lb);
}
async function attachmentsPanel(el, type, id, opts = {}) {
  const load = async () => {
    const items = await api.get(`/api/attachments/${type}/${id}`);
    const shown = opts.filter ? items.filter(opts.filter) : items;
    el.innerHTML = `<div class="dropzone" id="dz">📎 <b>Drag files here</b> from your desktop or Outlook (emails, PDF, Word, Excel, images…) or <u>click to browse</u>
      <input type="file" multiple class="hidden" id="dzIn"></div>
      <div class="att-list">${shown.map((a) => {
        const meta = parseJson(a.meta_json);
        const isImg = /^image\//.test(a.mime);
        const ext = (a.original_name.split('.').pop() || '').toUpperCase().slice(0, 5);
        return `<div class="att" data-id="${a.id}"><div class="thumb" data-view style="${isImg ? `background-image:url('/files/${a.id}')` : ''}">${isImg ? '' : `<div style="text-align:center">${FILE_ICON(a)}<div class="ext">${esc(ext)}</div></div>`}</div>
          <div class="meta"><div class="nm">${esc(a.original_name)}</div>${meta.email_subject ? `<div>✉ ${esc(meta.email_subject)}</div><div class="muted">${esc(meta.email_from)}</div>` : ''}
          <div class="muted">${fmt.size(a.size)} · ${fmt.dt(a.created_at)}${a.uploaded_by_name ? ' · ' + esc(a.uploaded_by_name) : ''}</div>${a.caption ? `<div>${esc(a.caption)}</div>` : ''}</div>
          <div class="acts"><a class="btn sm" href="/files/${a.id}?download=1">Download</a>${ME.role !== 'mechanic' || a.uploaded_by === ME.id ? '<button class="btn sm danger" data-del>Delete</button>' : ''}</div></div>`;
      }).join('') || ''}</div>${shown.length ? '' : '<div class="empty">No attachments yet</div>'}`;
    const dz = $('#dz', el), inp = $('#dzIn', el);
    dz.onclick = () => inp.click();
    inp.onchange = async () => { try { await uploadFiles(type, id, inp.files, opts.kind); load(); opts.onChange?.(); } catch (e) { fail(e); } };
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = async (e) => { e.preventDefault(); dz.classList.remove('over'); try { await uploadFiles(type, id, e.dataTransfer.files, opts.kind); load(); opts.onChange?.(); } catch (er) { fail(er); } };
    $$('.att', el).forEach((card) => {
      const a = shown.find((x) => x.id == card.dataset.id);
      $('[data-view]', card).onclick = () => viewFile(a);
      const del = $('[data-del]', card);
      if (del) del.onclick = async () => { if (await confirmBox(`Delete ${a.original_name}?`, 'Delete', 'danger')) { await api.del('/api/attachment/' + a.id); load(); opts.onChange?.(); } };
    });
  };
  await load();
}

// ---------- item picker (from the item database) ----------
function pickItem({ title = 'Add item from database', withQty = true } = {}) {
  return new Promise((resolve) => {
    let items = [], selected = null;
    const m = modal({
      title, wide: true,
      body: `<div class="flex" style="margin-bottom:10px"><input id="ipq" placeholder="Search code, name, category, EAN…"><select id="ipc" style="max-width:200px"><option value="">All categories</option>${list(SETTINGS.item_categories).map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div style="max-height:50vh;overflow:auto"><table class="list"><thead><tr><th></th><th>Code</th><th>Name</th><th>Category</th><th>Unit</th><th class="r">Price</th><th class="r">Stock</th></tr></thead><tbody id="ipb"></tbody></table></div>
        ${withQty ? '<div class="flex" style="margin-top:10px"><span class="grow muted" id="ipsel">Select an item</span><label>Qty <input id="ipqty" type="number" step="any" value="1" style="width:100px"></label></div>' : ''}`,
      buttons: [{ label: 'Cancel', onClick: (c) => { c(); resolve(null); } }, { label: 'Add', cls: 'primary', onClick: (c, el) => { if (!selected) throw new Error('Select an item first'); const qty = withQty ? Number($('#ipqty', el).value) || 1 : 1; c(); resolve({ ...selected, qty }); } }]
    });
    const draw = () => {
      const cat = $('#ipc', m.el).value;
      $('#ipb', m.el).innerHTML = items.filter((i) => !cat || i.category === cat).map((i) => `<tr class="click" data-id="${i.id}" style="${selected?.id === i.id ? 'background:var(--select)' : ''}"><td>${i.favorite ? '★' : ''}</td><td>${esc(i.code)}</td><td>${esc(i.name)}</td><td>${esc(i.category)}</td><td>${esc(i.unit)}</td><td class="r">${i.price !== undefined ? fmt.money(i.price) : ''}</td><td class="r">${i.stock ?? ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No items</td></tr>';
      $$('#ipb tr[data-id]', m.el).forEach((tr) => {
        tr.onclick = () => { selected = items.find((i) => i.id == tr.dataset.id); if ($('#ipsel', m.el)) $('#ipsel', m.el).textContent = selected.name; draw(); };
        tr.ondblclick = () => { selected = items.find((i) => i.id == tr.dataset.id); const qty = withQty ? Number($('#ipqty', m.el)?.value) || 1 : 1; m.close(); resolve({ ...selected, qty }); };
      });
    };
    const load = async () => { items = await api.get('/api/items?q=' + encodeURIComponent($('#ipq', m.el).value)); draw(); };
    $('#ipq', m.el).oninput = debounce(load); $('#ipc', m.el).onchange = draw;
    load();
  });
}

// ---------- simple text import (items / inventory stock) ----------
// A plain .txt file (or pasted text): one item per line (or separated by commas).
// A number after the item name is its stock amount. Used on the item database and inventory screens.
function textImportDialog({ stock = false, reload } = {}) {
  const example = stock
    ? 'Screws 4x40, 250\nWall plugs 8mm, 180\nSilicone white, 24\nLadder 3m, 2'
    : 'Screws 4x40\nWall plugs 8mm\nSilicone white, 24\nMounting labour';
  const m = modal({
    title: stock ? tr('Import stock from a text file') : tr('Import items from a text file'),
    wide: true,
    body: `<p class="muted small">${tr(stock
        ? 'Add or adjust stock in one go. Put one item per line (or separate them with commas). A number after the item is its stock amount — it is booked as a stock count. Unknown items are created.'
        : 'Add items in one go. Put one item per line (or separate them with commas). A number after an item is taken as its stock amount. Items that already exist (by name) are kept, not duplicated.')}</p>
      <textarea id="tiTa" rows="9" style="width:100%;font-family:monospace" placeholder="${esc(example)}"></textarea>
      <div class="flex" style="margin-top:8px"><input type="file" id="tiFile" accept=".txt,.csv,text/plain" class="small"><span class="grow"></span></div>
      <div id="tiRes"></div>`,
    buttons: [{ label: tr('Cancel') }, { label: tr('Import'), cls: 'primary', onClick: async (close, el) => {
      const text = $('#tiTa', el).value.trim();
      if (!text) throw new Error(tr('Paste some items or choose a file first'));
      const res = await fetch('/api/items/import-text', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text });
      const j = await res.json(); if (!res.ok) throw new Error(j.error || 'Import failed');
      close(); toast(`${j.created} ${tr('new')}, ${j.updated} ${tr('updated')}${stock ? `, ${j.stocked} ${tr('with stock')}` : ''}`, 'ok');
      reload && reload();
    } }]
  });
  $('#tiFile', m.el).onchange = async (e) => { const f = e.target.files[0]; if (f) $('#tiTa', m.el).value = await f.text(); };
}

// ---------- signature pad ----------
function signaturePad(canvas) {
  const ctx = canvas.getContext('2d');
  let drawing = false, dirty = false, last = null;
  const resize = () => {
    const r = canvas.getBoundingClientRect(); const ratio = window.devicePixelRatio || 1;
    canvas.width = r.width * ratio; canvas.height = r.height * ratio; ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#102030';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, r.width, r.height); dirty = false;
  };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; dirty = true; e.preventDefault(); });
  const up = () => { drawing = false; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  setTimeout(resize, 0);
  return { clear: resize, isEmpty: () => !dirty, toDataURL: () => canvas.toDataURL('image/png') };
}

// Lookup helpers with caching for selects
const cache = {};
async function cached(key, url, force) { if (!cache[key] || force) cache[key] = await api.get(url); return cache[key]; }
const invalidate = (...keys) => keys.forEach((k) => delete cache[k]);

// Hide anything marked data-perm="a b" (any of) when the user lacks those permissions. The server enforces all rules as well.
function applyPerms(root = document) { $$('[data-perm]', root).forEach((el) => { if (!can(...el.dataset.perm.split(' '))) el.classList.add('hidden'); }); }
new MutationObserver(() => { if (ME) applyPerms(); }).observe(document.documentElement, { childList: true, subtree: true });

// ---------- boot ----------
(async function boot() {
  applyTextSize();
  try { ME = await api('GET', '/api/me', undefined, { noRedirect: true }); adoptUserTheme(); adoptUserTextSize(); SETTINGS = await api.get('/api/settings'); adoptLang(); router(); if (ME.must_change_password) forcePasswordChange(); } catch { renderLogin(); }
})();
