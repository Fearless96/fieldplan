/* FieldPlan — "Last worked on by …" on every record (office pages and the mechanic app) */
'use strict';
const LAST_PAGES = [[/^#\/workorders\/(\d+)/, 'workorder'], [/^#\/customers\/(\d+)/, 'customer'], [/^#\/objects\/(\d+)/, 'object'],
  [/^#\/quotes\/(\d+)/, 'quote'], [/^#\/invoices\/(\d+)/, 'invoice'], [/^#\/m\/wo\/(\d+)/, 'workorder']];
let lastBusy = false;
async function showLastChange() {
  if (!ME || lastBusy) return;
  const h = location.hash;
  const hit = LAST_PAGES.map(([re, t]) => [h.match(re), t]).find(([m]) => m);
  if (!hit) return;
  const [m, type] = hit;
  const mech = h.startsWith('#/m/');
  const anchor = mech ? $('#m-body') : $('#main .page-head');
  if (!anchor || (mech ? $('#m-body .last-line') : $('#main .last-line'))) return;
  lastBusy = true;
  try {
    const r = await api('GET', `/api/last-change/${type}/${m[1]}`, undefined, { noRedirect: true }).catch(() => null);
    if (!r || location.hash !== h) return;
    if (mech ? $('#m-body .last-line') : $('#main .last-line')) return;
    const line = document.createElement('div');
    line.className = 'last-line small';
    line.innerHTML = r.by ? `🕓 <span>Last worked on by</span> ${avatar(r.by, r.color)} <b class="notr">${esc(r.by)}</b> · ${esc(agoText(r.at))}` : '🕓 <span class="muted">No changes recorded yet</span>';
    if (mech) anchor.prepend(line); else anchor.insertAdjacentElement('afterend', line);
  } finally { lastBusy = false; }
}
new MutationObserver(() => { showLastChange(); }).observe(document.documentElement, { childList: true, subtree: true });
// after anything is saved, the line is refreshed (it is rebuilt with the latest name and time)
(function () {
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await orig(input, init);
    try {
      const url = typeof input === 'string' ? input : input.url;
      if (init && init.method && init.method !== 'GET' && /^\/api\//.test(url) && !/\/api\/(login|logout|chat\/|me\/prefs)/.test(url) && res.ok) {
        setTimeout(() => { $$('.last-line').forEach((x) => x.remove()); showLastChange(); }, 250);
      }
    } catch {}
    return res;
  };
})();
