/* FieldPlan — inventory (Data → Inventory): stock per item with a minimum; what is at or below the minimum is
   shown at the top with how much is left. Book received / issued / counted stock; materials registered on work
   orders are deducted automatically. */
'use strict';
const MOVE_LABEL = { receive: 'Received', issue: 'Issued', count: 'Counted', correction: 'Correction', workorder: 'Work order' };

route(/^#\/inventory(?:\?(.*))?$/, async (query) => {
  const el = page('Inventory', '<button class="btn primary" id="invImp" data-perm="inventory items.edit">Import stock (.txt)</button>');
  const st = { q: '', category: '', tracked: true };
  el.innerHTML = `<div id="invLow"></div>
    <div class="toolbar"><input id="invQ" placeholder="Search item, code, EAN or location…" style="max-width:320px"><select id="invCat" style="max-width:200px"><option value="">All categories</option></select>
      <label class="check"><input type="checkbox" id="invTr" checked> Only items with stock tracking</label><span class="grow"></span><span class="small muted" id="invSum"></span></div>
    <div class="panel flush"><table class="list"><thead><tr><th>Code</th><th>Item</th><th>Location</th><th class="r">In stock</th><th class="r">Minimum</th><th></th><th>Last movement</th><th></th></tr></thead><tbody id="invTb"></tbody></table></div>`;
  let data = null;
  const bar = (i) => {
    if (i.stock == null || !i.min_stock) return '';
    const pct = Math.max(0, Math.min(100, (i.stock / (i.min_stock * 2)) * 100));
    return `<div class="stock-bar"><span style="width:${pct}%;background:${i.stock <= 0 ? 'var(--bad)' : i.stock <= i.min_stock ? 'var(--warn)' : 'var(--ok)'}"></span></div>`;
  };
  const load = async () => {
    data = await api.get(`/api/inventory?q=${encodeURIComponent(st.q)}&category=${encodeURIComponent(st.category)}&filter=${st.tracked ? 'tracked' : ''}`);
    const cs = $('#invCat'); if (cs.options.length === 1) cs.insertAdjacentHTML('beforeend', data.categories.map((c) => `<option>${esc(c)}</option>`).join(''));
    // low stock first: how much is left
    $('#invLow').innerHTML = data.low.length ? `<div class="panel low-panel"><div class="panel-head"><h2>⚠ <span>Low stock — ${data.low.length} item${data.low.length > 1 ? 's' : ''} at or below the minimum</span></h2></div>
      <div class="low-grid">${data.low.map((i) => `<div class="low-card ${i.stock <= 0 ? 'out' : ''}" data-id="${i.id}"><div class="flex"><b class="grow">${esc(i.name)}</b><span class="small muted">${esc(i.code || '')}</span></div>
        <div class="low-left"><span class="n">${fmt.num(i.stock)}</span> ${esc(i.unit || '')} <span>left</span></div>
        <div class="small muted"><span>Minimum</span> ${fmt.num(i.min_stock)} · <span>short</span> ${fmt.num(i.shortage)} · <span>order</span> <b>${fmt.num(i.order_qty)}</b>${i.supplier ? ' · ' + esc(i.supplier) : ''}${i.stock_location ? ' · 📍 ' + esc(i.stock_location) : ''}</div>
        <div class="flex" style="margin-top:6px"><button class="btn sm primary" data-mv="receive">＋ Received</button><button class="btn sm" data-mv="count">Count</button><button class="btn sm" data-hist>History</button></div></div>`).join('')}</div></div>`
      : `<div class="panel ok-panel">✓ <span>No items below their minimum stock</span></div>`;
    $('#invSum').innerHTML = `${data.items.filter((i) => i.stock != null).length} <span>items tracked</span>${data.value != null ? ` · <span>stock value</span> ${fmt.money(data.value)}` : ''}${data.auto_deduct ? ' · <span>used materials are deducted automatically</span>' : ''}`;
    $('#invTb').innerHTML = data.items.map((i) => {
      const low = i.stock != null && i.min_stock != null && i.stock <= i.min_stock;
      return `<tr data-id="${i.id}" class="${low ? 'row-low' : ''}"><td class="small">${esc(i.code || '')}</td><td><b>${esc(i.name)}</b><div class="small muted">${esc(i.category || '')}${i.supplier ? ' · ' + esc(i.supplier) : ''}</div></td>
        <td class="small">${esc(i.stock_location || '')}</td>
        <td class="r nowrap">${i.stock == null ? '<span class="muted small">not tracked</span>' : `<b style="${low ? 'color:var(--bad)' : ''}">${fmt.num(i.stock)}</b> ${esc(i.unit || '')}`}</td>
        <td class="r">${i.min_stock != null ? fmt.num(i.min_stock) : '<span class="muted">—</span>'}</td><td style="width:90px">${bar(i)}</td>
        <td class="small muted">${i.last_move ? fmt.dt(i.last_move) : ''}</td>
        <td class="nowrap">${i.stock == null ? '<button class="btn sm" data-set>Start tracking</button>' : '<button class="btn sm" data-mv="receive" title="Received">＋</button><button class="btn sm" data-mv="issue" title="Issued">−</button><button class="btn sm" data-mv="count">Count</button><button class="btn sm" data-hist>History</button>'}<button class="btn sm" data-set title="Minimum, order quantity and location">⚙</button></td></tr>`;
    }).join('') || '<tr><td colspan="8" class="empty">No items. Untick "Only items with stock tracking" to start tracking an item.</td></tr>';
    const find = (el2) => [...data.low, ...data.items].find((x) => x.id == el2.closest('[data-id]').dataset.id);
    $$('[data-mv]', el).forEach((b) => (b.onclick = () => stockMove(find(b), b.dataset.mv, load)));
    $$('[data-set]', el).forEach((b) => (b.onclick = () => stockSettings(find(b), load)));
    $$('[data-hist]', el).forEach((b) => (b.onclick = () => stockHistory(find(b))));
  };
  $('#invImp').onclick = () => textImportDialog({ stock: true, reload: load });
  $('#invQ').oninput = debounce((e) => { st.q = e.target.value; load(); });
  $('#invCat').onchange = (e) => { st.category = e.target.value; load(); };
  $('#invTr').onchange = (e) => { st.tracked = e.target.checked; load(); };
  await load();
  const id = Number(new URLSearchParams(query || '').get('item'));
  if (id) { const it = [...data.low, ...data.items].find((x) => x.id === id); if (it) stockHistory(it); }
});

function stockMove(it, kind, after) {
  const title = { receive: 'Stock received', issue: 'Stock issued', count: 'Stock count' }[kind];
  modal({ title: `${title} — ${it.name}`, body: `<p class="small muted"><span>In stock now:</span> <b>${fmt.num(it.stock ?? 0)} ${esc(it.unit || '')}</b>${it.min_stock != null ? ` · <span>Minimum</span> ${fmt.num(it.min_stock)}` : ''}</p>
    <form id="smF">${formHtml([{ name: 'qty', label: kind === 'count' ? 'Counted quantity (new stock) *' : 'Quantity *', type: 'number', required: true, value: kind === 'receive' && it.order_qty ? it.order_qty : '' },
      { name: 'note', label: 'Note', placeholder: kind === 'receive' ? 'e.g. supplier delivery, packing slip number' : kind === 'issue' ? 'e.g. used in workshop, damaged' : 'e.g. year-end count', wide: true }])}</form>`,
    buttons: [{ label: 'Cancel' }, { label: 'Book', cls: 'primary', onClick: async (c, m) => { const d = readForm($('#smF', m)); const r = await api.post(`/api/inventory/${it.id}/move`, { kind, ...d }); c(); toast(`${tr('Stock')}: ${fmt.num(r.stock)} ${it.unit || ''}`, 'ok'); after(); } }] });
}
function stockSettings(it, after) {
  modal({ title: `${it.name} — stock settings`, body: `<form id="ssF">${formHtml([
      { name: 'min_stock', label: 'Minimum stock (threshold)', type: 'number', value: it.min_stock ?? '' }, { name: 'reorder_qty', label: 'Order quantity (when below minimum)', type: 'number', value: it.reorder_qty ?? '' },
      { name: 'stock_location', label: 'Location in warehouse / van', value: it.stock_location || '', placeholder: 'e.g. Rack B3, Van 2' },
      ...(it.stock == null ? [{ name: 'start_stock', label: 'Current stock (starts tracking)', type: 'number', required: true }] : [])])}</form>
      <p class="small muted">When the stock reaches the minimum, the item is shown at the top of Inventory and on the dashboard. Leave the minimum empty to never warn.</p>`,
    buttons: [{ label: 'Cancel' }, { label: 'Save', cls: 'primary', onClick: async (c, m) => { await api.put('/api/inventory/' + it.id, readForm($('#ssF', m))); c(); toast('Saved', 'ok'); after(); } }] });
}
async function stockHistory(it) {
  const rows = await api.get(`/api/inventory/${it.id}/moves`);
  modal({ title: `${it.name} — history`, wide: true, body: rows.length ? `<table class="list"><thead><tr><th>Date</th><th>What</th><th class="r">Change</th><th class="r">Stock after</th><th>By</th><th>Note</th></tr></thead><tbody>${rows.map((m) => `<tr><td class="small nowrap">${fmt.dt(m.created_at)}</td><td>${esc(MOVE_LABEL[m.kind] || m.kind)}${m.wo_number ? ` <a href="#/workorders/${m.workorder_id}">${esc(m.wo_number)}</a>` : ''}</td>
      <td class="r" style="color:${m.qty < 0 ? 'var(--bad)' : 'var(--ok)'}">${m.qty > 0 ? '+' : ''}${fmt.num(m.qty)}</td><td class="r"><b>${fmt.num(m.stock_after)}</b></td><td class="small">${esc(m.user_name || '')}</td><td class="small">${esc(m.note || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No stock movements yet</div>',
    buttons: [{ label: 'Close' }] });
}

// Settings: deduct used materials automatically (saved with the normal Save settings button)
new MutationObserver(() => {
  const form = document.getElementById('sf');
  if (!form || !location.hash.startsWith('#/settings') || document.getElementById('invBox')) return;
  const p = document.createElement('div'); p.className = 'panel'; p.id = 'invBox';
  p.innerHTML = `<h2>Inventory</h2>${formHtml([{ name: 'inventory_auto_deduct', label: 'Deduct materials registered on work orders from the stock automatically', type: 'checkbox', wide: true, value: SETTINGS.inventory_auto_deduct === '0' ? 0 : 1 },
    '<div class="wide small muted">Only for items whose stock is tracked (Data → Inventory). Removing a material from a work order puts it back in stock.</div>'])}`;
  form.appendChild(p);
}).observe(document.documentElement, { childList: true, subtree: true });
