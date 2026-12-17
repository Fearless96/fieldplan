// Renders printable documents (quotation / invoice / work order) using the customizable templates.
const { docT } = require('./doc-i18n');
let D = docT('en');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');
const money = (n) => '€ ' + (Number(n) || 0).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n) => (Number(n) || 0).toLocaleString('nl-NL', { maximumFractionDigits: 2 });
const fdate = (s) => { if (!s) return ''; const d = new Date(s.length <= 10 ? s + 'T00:00' : s); return isNaN(d) ? s : d.toLocaleDateString('nl-NL'); };

function fillPlaceholders(html, vars) {
  return String(html || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] !== undefined ? esc(vars[k]) : ''));
}

function totals(lines) {
  let net = 0; const vat = {};
  for (const l of lines) {
    if (l.line_type === 'text') continue;
    const amount = (l.qty || 0) * (l.unit_price || 0) * (1 - (l.discount || 0) / 100);
    net += amount;
    vat[l.vat_rate] = (vat[l.vat_rate] || 0) + amount * (l.vat_rate || 0) / 100;
  }
  const vatTotal = Object.values(vat).reduce((a, b) => a + b, 0);
  return { net: round(net), vat, vatTotal: round(vatTotal), gross: round(net + vatTotal) };
}
const round = (n) => Math.round(n * 100) / 100;

function baseCss(t) {
  return `
  @page { size: A4; margin: 14mm 14mm 22mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: ${t.font_family || 'Helvetica, Arial, sans-serif'}; font-size: ${t.font_size || 10}pt; color: #222; margin: 0; background: #e9edf2; }
  .page { background: #fff; width: 210mm; min-height: 297mm; margin: 12px auto; padding: 14mm; position: relative; box-shadow: 0 2px 12px rgba(0,0,0,.15); display:flex; flex-direction:column; }
  .content { flex: 1; }
  .hdr { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; margin-bottom: 18px; }
  .hdr.logo-right { flex-direction: row-reverse; }
  .hdr.logo-center { flex-direction: column; align-items: center; text-align:center; }
  .hdr .hdr-html { flex: 1; }
  .addr-row { display: flex; justify-content: space-between; margin: 18px 0 22px; }
  .addr-row.addr-right { flex-direction: row-reverse; }
  .addr { width: 48%; line-height: 1.45; }
  .meta { width: 44%; }
  .meta td { padding: 1px 6px 1px 0; }
  .meta td:first-child { color: #666; }
  h1 { color: ${t.primary_color}; font-size: 20pt; margin: 0 0 4px; font-weight: 600; }
  h2 { color: ${t.primary_color}; font-size: 12pt; margin: 18px 0 6px; border-bottom: 2px solid ${t.primary_color}; padding-bottom: 3px; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 10px; }
  table.lines th { background: ${t.primary_color}; color: #fff; text-align: left; padding: 5px 6px; font-weight: 600; }
  table.lines td { padding: 5px 6px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
  table.lines .r { text-align: right; white-space: nowrap; }
  table.lines tr.text td { font-style: italic; color: #444; }
  .tot { margin-left: auto; width: 45%; margin-top: 10px; border-collapse: collapse; }
  .tot td { padding: 3px 6px; } .tot td:last-child { text-align: right; }
  .tot tr.grand td { font-weight: bold; font-size: 12pt; border-top: 2px solid ${t.primary_color}; color: ${t.primary_color}; }
  .intro, .outro { margin: 12px 0; line-height: 1.5; }
  .ftr { margin-top: 20px; }
  .sig { display: flex; gap: 40px; margin-top: 30px; }
  .sig > div { flex: 1; border-top: 1px solid #999; padding-top: 4px; color: #555; min-height: 60px; }
  .sig img { max-height: 90px; display:block; }
  .entry { border: 1px solid #e3e3e3; border-left: 4px solid ${t.primary_color}; padding: 8px 10px; margin: 8px 0; page-break-inside: avoid; }
  .entry .who { font-weight: 600; margin-bottom: 4px; } .muted { color: #777; }
  .qr { display:flex; gap: 12px; align-items:center; margin-top: 16px; font-size: 9pt; color:#444; }
  .qr img { width: 110px; height: 110px; }
  .paid-stamp { position:absolute; top: 90mm; right: 25mm; transform: rotate(-18deg); border: 4px solid #2e8b57; color:#2e8b57; font-size: 28pt; font-weight:bold; padding: 4px 14px; opacity:.6; }
  .photos { display:flex; flex-wrap:wrap; gap:6px; } .photos img { width: 120px; height: 90px; object-fit: cover; border:1px solid #ddd; }
  .toolbar { position: sticky; top: 0; background: #23384f; color:#fff; padding: 8px 14px; display:flex; gap:8px; align-items:center; z-index:5; font-family: system-ui, sans-serif; font-size: 14px; }
  .toolbar button { background:#fff; color:#23384f; border:0; padding:6px 14px; border-radius:4px; cursor:pointer; font-weight:600; }
  @media print { body { background: #fff; } .page { box-shadow: none; margin: 0; width: auto; min-height: auto; padding: 0; } .toolbar { display: none; } }
  ${t.background_attachment_id ? `.page { background-image: url(/files/${t.background_attachment_id}); background-size: cover; background-repeat: no-repeat; background-position: top center; }
  @media print { .page { background-image: url(/files/${t.background_attachment_id}); background-size: 100% 100%; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }` : ''}
  ${t.custom_css || ''}`;
}

function shell(title, t, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${baseCss(t)}</style></head>
  <body><div class="toolbar"><span style="flex:1">${esc(title)}</span><button onclick="window.print()">${D('Print / Save as PDF')}</button></div>${body}</body></html>`;
}

function header(t, vars) {
  const logo = t.logo_attachment_id ? `<img src="/files/${t.logo_attachment_id}" style="width:${t.logo_width || 180}px;max-height:100px;object-fit:contain">` : '';
  return `<div class="hdr logo-${t.logo_position || 'left'}">${logo ? `<div>${logo}</div>` : ''}<div class="hdr-html">${fillPlaceholders(t.header_html, vars)}</div></div>`;
}

function addressBlock(c, o) {
  if (!c) return '';
  return `<strong>${esc(c.name)}</strong><br>${c.contact ? D('Attn.') + ' ' + esc(c.contact) + '<br>' : ''}${esc(c.address)}<br>${esc(c.zip)} ${esc(c.city)}`;
}

function linesTable(t, lines) {
  const cols = [];
  if (t.show_item_code) cols.push('code');
  return `<table class="lines"><thead><tr>
    ${t.show_item_code ? `<th>${D('Code')}</th>` : ''}<th>${D('Description')}</th><th class="r">${D('Qty')}</th>${t.show_unit ? `<th>${D('Unit')}</th>` : ''}
    <th class="r">${D('Price')}</th>${t.show_vat_column ? `<th class="r">${D('VAT')}</th>` : ''}<th class="r">${D('Amount')}</th></tr></thead><tbody>
    ${lines.map((l) => {
      if (l.line_type === 'text') return `<tr class="text"><td colspan="${4 + t.show_item_code + t.show_unit + t.show_vat_column}">${nl2br(l.description)}</td></tr>`;
      const amount = l.qty * l.unit_price * (1 - (l.discount || 0) / 100);
      return `<tr>${t.show_item_code ? `<td>${esc(l.code)}</td>` : ''}<td>${nl2br(l.description)}${l.discount ? `<br><span class="muted">${D('discount')} ${qty(l.discount)}%</span>` : ''}</td>
      <td class="r">${qty(l.qty)}</td>${t.show_unit ? `<td>${esc(l.unit)}</td>` : ''}<td class="r">${money(l.unit_price)}</td>
      ${t.show_vat_column ? `<td class="r">${qty(l.vat_rate)}%</td>` : ''}<td class="r">${money(amount)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function totalsTable(tt) {
  return `<table class="tot"><tr><td>${D('Subtotal excl. VAT')}</td><td>${money(tt.net)}</td></tr>
    ${Object.entries(tt.vat).map(([r, v]) => `<tr><td>${D('VAT')} ${qty(r)}%</td><td>${money(v)}</td></tr>`).join('')}
    <tr class="grand"><td>${D('Total incl. VAT')}</td><td>${money(tt.gross)}</td></tr></table>`;
}

function commonVars(settings, doc, customer, extra = {}) {
  const v = {};
  for (const [k, val] of Object.entries(settings)) if (k.startsWith('company_')) v[k] = val;
  Object.assign(v, {
    customer_name: customer?.name || '', customer_contact: customer?.contact || customer?.name || 'Sir/Madam',
    customer_address: customer ? `${customer.address || ''}, ${customer.zip || ''} ${customer.city || ''}` : '',
    number: doc.number || '', subject: doc.subject || doc.title || ''
  }, extra);
  return v;
}

function renderQuote({ settings, quote, customer, object, lines, template, preview }) {
  D = docT(settings.language);
  const t = template;
  const tt = totals(lines);
  const vars = commonVars(settings, quote, customer, { date: fdate(quote.quote_date), valid_until: fdate(quote.valid_until), total: money(tt.gross), object_name: object?.name || '' });
  const body = `<div class="page"><div class="content">${header(t, vars)}
    <div class="addr-row addr-${t.address_position || 'left'}"><div class="addr">${addressBlock(customer)}</div>
    <table class="meta"><tr><td>${D('Number')}</td><td><strong>${esc(quote.number)}</strong></td></tr><tr><td>${D('Date')}</td><td>${fdate(quote.quote_date)}</td></tr>
    <tr><td>${D('Valid until')}</td><td>${fdate(quote.valid_until)}</td></tr>${object ? `<tr><td>${D('Location')}</td><td>${esc(object.name)}<br>${esc(object.address)} ${esc(object.city)}</td></tr>` : ''}
    ${customer?.number ? `<tr><td>${D('Customer no.')}</td><td>${esc(customer.number)}</td></tr>` : ''}</table></div>
    <h1>${esc(quote.title || D('Quotation'))}</h1>${quote.subject ? `<div><strong>${D('Re:')} ${esc(quote.subject)}</strong></div>` : ''}
    <div class="intro">${nl2br(fillRaw(quote.intro, vars))}</div>
    ${linesTable(t, lines)}${totalsTable(tt)}
    <div class="outro">${nl2br(fillRaw(quote.outro, vars))}</div>
    ${t.show_signature_block ? `<div class="sig"><div>${D('For approval (name, date, signature)')}</div><div>${esc(settings.company_name)}</div></div>` : ''}
    </div><div class="ftr">${fillPlaceholders(t.footer_html, vars)}</div></div>`;
  return shell(`${quote.title || D('Quotation')} ${quote.number}${preview ? ' (preview)' : ''}`, t, body);
}

function fillRaw(text, vars) { return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? ''); }

function renderInvoice({ settings, invoice, customer, object, lines, template, qrDataUrl, workorder }) {
  D = docT(settings.language);
  const t = template;
  const tt = totals(lines);
  const vars = commonVars(settings, invoice, customer, { date: fdate(invoice.invoice_date), due_date: fdate(invoice.due_date), total: money(tt.gross), object_name: object?.name || '' });
  const paid = invoice.status === 'paid';
  const body = `<div class="page"><div class="content">${paid ? `<div class="paid-stamp">${D('PAID')}</div>` : ''}${header(t, vars)}
    <div class="addr-row addr-${t.address_position || 'left'}"><div class="addr">${addressBlock(customer)}</div>
    <table class="meta"><tr><td>${D('Number')}</td><td><strong>${esc(invoice.number)}</strong></td></tr><tr><td>${D('Invoice date')}</td><td>${fdate(invoice.invoice_date)}</td></tr>
    <tr><td>${D('Due date')}</td><td>${fdate(invoice.due_date)}</td></tr>${customer?.number ? `<tr><td>${D('Customer no.')}</td><td>${esc(customer.number)}</td></tr>` : ''}
    ${customer?.vat_number ? `<tr><td>${D('Your VAT no.')}</td><td>${esc(customer.vat_number)}</td></tr>` : ''}
    ${workorder ? `<tr><td>${D('Work order')}</td><td>${esc(workorder.number)}</td></tr>` : ''}
    ${object ? `<tr><td>${D('Location')}</td><td>${esc(object.name)}<br>${esc(object.address)} ${esc(object.city)}</td></tr>` : ''}</table></div>
    <h1>${esc(invoice.title || D('Invoice'))}</h1>${invoice.subject ? `<div><strong>${D('Re:')} ${esc(invoice.subject)}</strong></div>` : ''}
    <div class="intro">${nl2br(fillRaw(invoice.intro, vars))}</div>
    ${linesTable(t, lines)}${totalsTable(tt)}
    ${invoice.paid_amount > 0 && !paid ? `<table class="tot"><tr><td>${D('Already paid')}</td><td>${money(invoice.paid_amount)}</td></tr><tr class="grand"><td>${D('Open')}</td><td>${money(tt.gross - invoice.paid_amount)}</td></tr></table>` : ''}
    <div class="outro">${nl2br(fillRaw(invoice.outro, vars))}</div>
    ${invoice.payment_method === 'direct_debit' ? `<p>${D('SEPA', { mandate: esc(customer?.mandate_id), iban: esc(customer?.iban) })}</p>` :
      (qrDataUrl && !paid ? `<div class="qr"><img src="${qrDataUrl}"><div><strong>${D('Pay with your banking app')}</strong><br>${D('QR', { amount: money(tt.gross - (invoice.paid_amount || 0)), iban: esc(settings.company_iban), number: esc(invoice.number) })}</div></div>` : '')}
    </div><div class="ftr">${fillPlaceholders(t.footer_html, vars)}</div></div>`;
  return shell(`${invoice.title || D('Invoice')} ${invoice.number}`, t, body);
}

// Customer-facing work order: never contains internal notes. Uses admin_text where the office edited the text.
function measurementsHtml(measurements, forms) {
  if (!measurements || !measurements.length) return '';
  return `<h2>${D('Measurements & technical data')}</h2>${measurements.map((m) => {
    const form = (forms || []).find((f) => f.id === m.form_id);
    const fields = form ? JSON.parse(form.fields_json || '[]') : [];
    const data = JSON.parse(m.data_json || '{}');
    const rows = (fields.length ? fields : Object.keys(data).map((k) => ({ key: k, label: k }))).filter((f) => data[f.key] !== undefined && data[f.key] !== '' && data[f.key] !== false)
      .map((f) => `<tr><td style="color:#666;width:40%">${esc(f.label)}</td><td>${f.type === 'checkbox' ? (data[f.key] ? '✓ ' + D('yes') : D('no')) : esc(data[f.key])}${f.unit ? ' ' + esc(f.unit) : ''}</td></tr>`).join('');
    return `<div class="entry"><div class="who">${esc(m.form_name)}${m.label ? ' — ' + esc(m.label) : ''}</div><table style="width:100%;border-collapse:collapse">${rows}</table></div>`;
  }).join('')}`;
}
function renderWorkorder({ settings, wo, customer, object, entries, materials, template, photos, measurements, forms }) {
  D = docT(settings.language);
  const t = template;
  const vars = commonVars(settings, wo, customer, { date: fdate(wo.created_at), object_name: object?.name || '' });
  const totalHours = entries.reduce((s, e) => s + (e.hours || 0), 0);
  const travel = entries.reduce((s, e) => s + (e.travel_hours || 0), 0);
  const parking = entries.reduce((s, e) => s + (e.parking_hours || 0), 0);
  const travelItems = entries.reduce((s, e) => s + (e.travel_items || 0), 0);
  const body = `<div class="page"><div class="content">${header(t, vars)}
    <div class="addr-row"><div class="addr">${addressBlock(customer)}</div>
    <table class="meta"><tr><td>${D('Work order')}</td><td><strong>${esc(wo.number)}</strong></td></tr><tr><td>${D('Type')}</td><td>${esc(wo.order_type)}</td></tr>
    ${wo.reference ? `<tr><td>${D('Your reference')}</td><td>${esc(wo.reference)}</td></tr>` : ''}
    ${object ? `<tr><td>${D('Location')}</td><td>${esc(object.name)}<br>${esc(object.address)}, ${esc(object.city)}</td></tr>` : ''}
    ${object?.brand ? `<tr><td>${D('Installation')}</td><td>${esc(object.brand)} ${esc(object.model)} ${object.serial_number ? '(SN ' + esc(object.serial_number) + ')' : ''}</td></tr>` : ''}</table></div>
    <h1>${D('Work order')}</h1><div><strong>${esc(wo.title)}</strong></div>
    ${wo.description ? `<div class="intro muted">${nl2br(wo.description)}</div>` : ''}
    <h2>${D('Work carried out')}</h2>
    ${entries.length ? entries.map((e) => `<div class="entry"><div class="who">${esc(e.user_name)} <span class="muted">· ${fdate(e.work_date)} ${e.start_time ? esc(e.start_time) + '–' + esc(e.end_time || '') : ''} · ${qty(e.hours)} h${e.travel_hours ? ' + ' + qty(e.travel_hours) + ' h ' + D('travel') : ''}</span></div>${nl2br(e.admin_text || e.work_text)}</div>`).join('') : `<p class="muted">${D('No work registered yet.')}</p>`}
    <table class="tot" style="width:50%;margin-left:0"><tr><td>${D('Total working hours')}</td><td>${qty(totalHours)} h</td></tr>${travel ? `<tr><td>${D('Travel time')}</td><td>${qty(travel)} h</td></tr>` : ''}${travelItems ? `<tr><td>${D('Travel')}</td><td>${qty(travelItems)}×</td></tr>` : ''}${parking ? `<tr><td>${D('Parking')}</td><td>${qty(parking)} h</td></tr>` : ''}</table>
    ${materials.length ? `<h2>${D('Materials used')}</h2><table class="lines"><thead><tr><th>${D('Description')}</th><th class="r">${D('Qty')}</th><th>${D('Unit')}</th></tr></thead><tbody>
      ${materials.map((m) => `<tr><td>${esc(m.description)}</td><td class="r">${qty(m.qty)}</td><td>${esc(m.unit)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${measurementsHtml(measurements, forms)}
    ${photos && photos.length ? `<h2>${D('Photos')}</h2><div class="photos">${photos.map((p) => `<img src="/files/${p.id}">`).join('')}</div>` : ''}
    <h2>${D('Customer approval')}</h2>
    <div class="sig"><div>${D('Name')}: <strong>${esc(wo.signed_name || '')}</strong><br>${D('Date')}: ${wo.signed_at ? fdate(wo.signed_at) + ' ' + esc(wo.signed_at.slice(11, 16)) : ''}${wo.signed_remarks ? '<br>' + D('Remarks') + ': ' + nl2br(wo.signed_remarks) : ''}</div>
    <div>${D('Signature')}${wo.signature_data ? `<img src="${wo.signature_data}">` : ''}</div></div>
    </div><div class="ftr">${fillPlaceholders(t.footer_html, vars)}</div></div>`;
  return shell(`Work order ${wo.number}`, t, body);
}

module.exports = { renderQuote, renderInvoice, renderWorkorder, totals, esc, nl2br, money, fdate, header, addressBlock, commonVars, shell, setDocLang: (l) => { D = docT(l); }, docLabel: (k, v) => D(k, v) };
