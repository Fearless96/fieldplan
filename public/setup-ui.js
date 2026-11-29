/* FieldPlan — first-time company setup (only once, by the administrator) and company language in Settings */
'use strict';
const INDUSTRY_ICON = { landscaping: '🌳', installer: '🔧', it: '💻', sunblind: '🪟', other: '⚙️' };
async function companySetupIfNeeded() {
  if (!ME || ME.role !== 'admin' || SETTINGS.industry_applied === '1' || document.querySelector('.company-setup')) return;
  const st = await api.get('/api/setup/status').catch(() => null);
  if (!st || st.done) return;
  let chosen = null;
  modal({ title: 'Welcome to FieldPlan', wide: true,
    body: `<div class="company-setup"><h3>What kind of company do you have?</h3>
      <p class="small muted">FieldPlan fills in suitable work order types, object types, item categories, a starter item list and data sheets. You can change everything afterwards. This choice is made only once.</p>
      <div class="ind-grid">${st.industries.map((i) => `<button type="button" class="ind-card" data-ind="${i.key}"><span class="ind-ico">${INDUSTRY_ICON[i.key] || '•'}</span><span>${esc(i.label)}</span></button>`).join('')}</div>
      <label class="f" style="max-width:280px;margin-top:14px"><span>Language</span><select id="csLang" class="notr">${LANGS.map(([v, l]) => `<option value="${v}" ${(SETTINGS.language || LANG) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`,
    onOpen: (el) => {
      const x = $('.x', el); if (x) x.style.display = 'none'; // this choice has to be made
      $$('.ind-card', el).forEach((b) => (b.onclick = () => { chosen = b.dataset.ind; $$('.ind-card', el).forEach((y) => y.classList.toggle('sel', y === b)); }));
    },
    buttons: [{ label: 'Start using FieldPlan', cls: 'primary', onClick: async (c, el) => {
      if (!chosen) throw new Error('Choose the type of company');
      const lang = $('#csLang', el).value;
      await api.post('/api/setup/company', { industry: chosen, language: lang });
      SETTINGS.industry_applied = '1';
      c(); setLang(lang);
    } }] });
}
setInterval(() => { if (ME && ME.role === 'admin' && SETTINGS && SETTINGS.industry_applied !== '1' && !document.querySelector('.modal-bg')) companySetupIfNeeded(); }, 2500);

// Settings: company type (read-only once chosen) + company language
new MutationObserver(() => {
  const form = document.getElementById('sf');
  if (!form || !location.hash.startsWith('#/settings') || document.getElementById('companyBox')) return;
  const box = document.createElement('div');
  box.className = 'panel'; box.id = 'companyBox';
  api.get('/api/setup/status').then((st) => {
    const ind = st.industries.find((i) => i.key === st.industry);
    box.innerHTML = `<h2>Company</h2><div class="form-grid">
      <label class="f"><span>Type of company</span><div style="padding:7px 0"><b>${ind ? (INDUSTRY_ICON[ind.key] || '') + ' ' + esc(ind.label) : '—'}</b> <span class="small muted">Chosen once during the first setup.</span></div></label>
      <label class="f"><span>Company language</span><select id="coLang" class="notr">${LANGS.map(([v, l]) => `<option value="${v}" ${(st.language || 'en') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="small muted">Used for printed quotations, invoices and work orders, and as default for new users.</div></label></div>`;
    $('#coLang', box).onchange = async (e) => { await api.put('/api/setup/language', { language: e.target.value }); SETTINGS.language = e.target.value; toast('Saved', 'ok'); };
  });
  form.parentNode.insertBefore(box, form);
}).observe(document.documentElement, { childList: true, subtree: true });
