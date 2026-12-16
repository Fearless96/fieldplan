/* FieldPlan — multi-company: topbar switcher, login picker, admin management */
'use strict';
let COMPANIES_STATE = null;

async function fetchCompanies() { try { COMPANIES_STATE = await api.get('/api/companies'); } catch { COMPANIES_STATE = null; } return COMPANIES_STATE; }

async function loadCompanySwitcher() {
  const host = $('#coSwitch'); if (!host) return;
  const st = await fetchCompanies();
  if (!st || !st.multi) { host.innerHTML = ''; return; }
  const cur = st.companies.find((c) => c.id === st.active) || st.companies[0];
  host.innerHTML = `<select id="coSel" class="notr" title="Working company — switch which business you are working in" style="width:auto;padding:4px 8px;max-width:180px">${st.companies.filter((c) => c.active || c.id === st.active).map((c) => `<option value="${c.id}" ${c.id === st.active ? 'selected' : ''}>🏢 ${esc(c.name)}</option>`).join('')}</select>`;
  $('#coSel').onchange = async (e) => { await switchCompany(Number(e.target.value)); };
}

async function switchCompany(id) {
  try { await api.post('/api/companies/switch', { company_id: id }); } catch (err) { return toast(err.message || 'Could not switch company', 'error'); }
  try { sessionStorage.setItem('fp-co-picked', '1'); } catch {}
  toast('Switched company', 'ok');
  location.hash = '#/dashboard';
  location.reload();
}

// Shown once per browser session when there is more than one company
async function maybePickCompany() {
  if (!ME || ME.role === 'mechanic' || !document.getElementById('modal-root')) return;
  let picked = false; try { picked = sessionStorage.getItem('fp-co-picked') === '1'; } catch {}
  if (picked) return;
  const st = await fetchCompanies();
  if (!st || !st.multi || st.companies.length < 2) { try { sessionStorage.setItem('fp-co-picked', '1'); } catch {} return; }
  const active = st.active;
  modal({
    title: 'Which business do you want to work in?',
    body: `<p class="small muted">You have access to several companies with this login. Choose the one you want to work from — you can switch at any time in the top bar.</p>
      <div class="co-pick">${st.companies.filter((c) => c.active || c.id === active).map((c) => `<button type="button" class="btn lg co-pick-btn" data-id="${c.id}" style="display:block;width:100%;text-align:left;margin-bottom:8px;border-left:4px solid ${esc(c.color || '#1f4e8c')}">🏢 <b>${esc(c.name)}</b>${c.city ? ` <span class="muted">— ${esc(c.city)}</span>` : ''}${c.id === active ? ' <span class="badge">current</span>' : ''}</button>`).join('')}</div>`,
    buttons: [{ label: 'Stay here', onClick: (close) => { try { sessionStorage.setItem('fp-co-picked', '1'); } catch {} close(); } }],
    onOpen: (bg) => { $$('.co-pick-btn', bg).forEach((b) => (b.onclick = () => { const id = Number(b.dataset.id); if (id === active) { try { sessionStorage.setItem('fp-co-picked', '1'); } catch {} bg.querySelector('.x')?.click?.(); return; } switchCompany(id); })); }
  });
}
window.maybePickCompany = maybePickCompany;

// ---------- admin: manage companies ----------
const CO_FIELDS = [
  { name: 'name', label: 'Display name *', required: true },
  { name: 'legal_name', label: 'Legal name' },
  { name: 'address', label: 'Address' }, { name: 'zip', label: 'Postcode' }, { name: 'city', label: 'City' },
  { name: 'country', label: 'Country (code)', placeholder: 'NL' }, { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email' }, { name: 'website', label: 'Website' },
  { name: 'vat', label: 'VAT number' }, { name: 'coc', label: 'Chamber of Commerce' },
  { name: 'iban', label: 'IBAN' }, { name: 'bic', label: 'BIC' }, { name: 'sepa_creditor_id', label: 'SEPA creditor ID' },
  { name: 'quote_prefix', label: 'Quote number prefix' }, { name: 'invoice_prefix', label: 'Invoice number prefix' }, { name: 'workorder_prefix', label: 'Work order prefix' }, { name: 'po_prefix', label: 'Purchase order prefix' },
  { name: 'color', label: 'Colour', type: 'color' }
];

route(/^#\/companies$/, async () => {
  if (ME.role !== 'admin') return toast('Administrators only', 'error');
  const el = page('Companies', '<button class="btn primary" id="coNew">+ New company</button>');
  $('#coNew').onclick = () => editCompany(null);
  const render = async () => {
    const st = await api.get('/api/companies');
    el.innerHTML = `<div class="panel"><p class="small muted">Side companies share the same login, the staff, and the item &amp; price database. Each one keeps its own customers, objects, work orders, quotations and invoices, and prints documents with its own name and details.${st.companies.length < 2 ? ' Add a second company to turn on the company picker.' : ''}</p>
      <table class="list"><thead><tr><th>Name</th><th>City</th><th>VAT</th><th>Status</th><th></th></tr></thead><tbody>
      ${st.companies.map((c) => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${esc(c.color || '#1f4e8c')};margin-right:6px"></span><b>${esc(c.name)}</b>${c.is_main ? ' <span class="badge">main</span>' : ''}</td><td>${esc(c.city || '')}</td><td class="small">${esc(c.vat || '')}</td><td>${c.active ? '<span class="badge accepted">active</span>' : '<span class="badge">inactive</span>'}</td>
        <td class="nowrap r"><button class="btn sm" data-edit="${c.id}">Edit</button> ${c.is_main ? '' : `<button class="btn sm danger" data-del="${c.id}">Delete</button>`}</td></tr>`).join('')}
      </tbody></table></div>`;
    $$('[data-edit]', el).forEach((b) => (b.onclick = () => editCompany(Number(b.dataset.edit), render)));
    $$('[data-del]', el).forEach((b) => (b.onclick = async () => {
      const ok = await confirmBox('Delete this company? If it already has data it is set to inactive instead.', 'Delete', 'danger'); if (!ok) return;
      try { await api.del('/api/companies/' + b.dataset.del); toast('Done', 'ok'); render(); loadCompanySwitcher(); } catch (e) { toast(e.message, 'error'); }
    }));
  };
  render();
});

async function editCompany(id, after) {
  const c = id ? await api.get('/api/companies/' + id) : {};
  modal({ title: id ? 'Edit company' : 'New company', wide: true,
    body: `<form id="coF">${formHtml(CO_FIELDS.map((f) => ({ ...f, value: c[f.name] })))}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (close, bg) => {
      const d = readForm($('#coF', bg));
      try { if (id) await api.put('/api/companies/' + id, d); else await api.post('/api/companies', d); } catch (e) { return toast(e.message, 'error'); }
      close(); toast('Saved', 'ok'); after?.(); loadCompanySwitcher();
    } }] });
}
