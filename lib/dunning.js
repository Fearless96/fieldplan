// Overdue invoices: decisions taken in the payment-holds popup, and automatically drafted reminder letters
// (level 1 = payment reminder, 2 = second reminder, 3 = final notice). Drafts are never sent automatically:
// someone checks them and prints or emails them.
const tpl = require('./mail-templates');

function register(app, c) {
  const { db, all, get, run, insert, update, wrap, need, getSettings, log, nowStr, today, FieldError, render } = c;
  db.exec(`
  CREATE TABLE IF NOT EXISTS dunning_letters (
    id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT, customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
    level INTEGER DEFAULT 1, title TEXT, body TEXT, invoice_ids TEXT DEFAULT '[]',
    total_open REAL DEFAULT 0, costs REAL DEFAULT 0, letter_date TEXT, pay_within_days INTEGER DEFAULT 14,
    status TEXT DEFAULT 'draft', auto INTEGER DEFAULT 0, edited INTEGER DEFAULT 0,
    sent_via TEXT, sent_at TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS overdue_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER, customer_id INTEGER, decision TEXT, note TEXT,
    snooze_until TEXT, user_id INTEGER, created_at TEXT DEFAULT (datetime('now'))
  );`);
  if (!db.prepare('PRAGMA table_info(invoices)').all().some((x) => x.name === 'dunning_level')) db.exec('ALTER TABLE invoices ADD COLUMN dunning_level INTEGER DEFAULT 0');
  const defaults = { overdue_popup_days: '14', dunning_auto_draft: '1', dunning_level1_days: '7', dunning_level2_days: '21', dunning_level3_days: '35', dunning_pay_days: '14', dunning_costs: '40' };
  for (const [k, v] of Object.entries(defaults)) run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', k, v);

  const daysLate = (due) => Math.floor((Date.now() - new Date(due + 'T00:00').getTime()) / 864e5);
  const round = (n) => Math.round(n * 100) / 100;
  // all open, overdue invoices (not drafts)
  function overdueInvoices(customerId) {
    return c.openInvoices().filter((i) => i.status !== 'draft' && i.due_date && daysLate(i.due_date) > 0 && (!customerId || i.customer_id === Number(customerId)))
      .map((i) => ({ ...i, days_overdue: daysLate(i.due_date), dunning_level: get('SELECT dunning_level FROM invoices WHERE id=?', i.id)?.dunning_level || 0 }));
  }
  const levelFor = (days, s = getSettings()) => (days >= Number(s.dunning_level3_days || 35) ? 3 : days >= Number(s.dunning_level2_days || 21) ? 2 : days >= Number(s.dunning_level1_days || 7) ? 1 : 0);
  const activeDecision = (invoiceId) => get("SELECT d.*, u.name user_name FROM overdue_decisions d LEFT JOIN users u ON u.id=d.user_id WHERE d.invoice_id=? AND d.snooze_until >= ? ORDER BY d.id DESC LIMIT 1", invoiceId, today());

  // ---------------- popup: overdue payments that need a decision ----------------
  app.get('/api/overdue/attention', need('customers.hold', 'letters'), (req, res) => {
    const s = getSettings(); const min = Number(s.overdue_popup_days) || 14;
    const rows = overdueInvoices().filter((i) => i.days_overdue >= min && !activeDecision(i.id)).sort((a, b) => b.days_overdue - a.days_overdue);
    res.json({ threshold_days: min, items: rows.map((i) => {
      const cu = get('SELECT id, name, contact, email, phone, on_hold, hold_reason FROM customers WHERE id=?', i.customer_id) || {};
      const history = all("SELECT d.decision, d.note, d.created_at, u.name user_name FROM overdue_decisions d LEFT JOIN users u ON u.id=d.user_id WHERE d.invoice_id=? ORDER BY d.id DESC LIMIT 5", i.id);
      const letters = all("SELECT id, level, title, status, sent_at FROM dunning_letters WHERE customer_id=? AND status!='cancelled' ORDER BY id DESC LIMIT 5", i.customer_id);
      const other = overdueInvoices(i.customer_id).filter((x) => x.id !== i.id);
      return { invoice_id: i.id, number: i.number, due_date: i.due_date, days_overdue: i.days_overdue, open_amount: i.open_amount, total: i.total, dunning_level: i.dunning_level, suggested_level: Math.max(1, levelFor(i.days_overdue, s)),
        customer: cu, history, letters, other_overdue: other.map((x) => ({ number: x.number, open_amount: x.open_amount, days_overdue: x.days_overdue })) };
    }) });
  });
  const DECISIONS = { reminder: 14, letter: 14, hold: 30, arrangement: 30, collection: 365, later: 7 };
  app.post('/api/overdue/:invoiceId/decision', need('customers.hold', 'letters'), wrap((req, res) => {
    const inv = get('SELECT id, customer_id, number FROM invoices WHERE id=?', req.params.invoiceId);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });
    const d = String(req.body.decision || '');
    if (!(d in DECISIONS)) throw new FieldError('decision', 'Choose how to continue');
    let until = req.body.snooze_until;
    if (d === 'arrangement' && !until) throw new FieldError('snooze_until', 'Enter the date by which the customer will have paid');
    if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) { const x = new Date(); x.setDate(x.getDate() + (Number(req.body.days) || DECISIONS[d])); until = x.toISOString().slice(0, 10); }
    // one decision covers all overdue invoices of this customer when asked (e.g. "put customer on hold")
    const ids = req.body.all_of_customer ? overdueInvoices(inv.customer_id).map((i) => i.id) : [inv.id];
    for (const id of ids) insert('overdue_decisions', { invoice_id: id, customer_id: inv.customer_id, decision: d, note: req.body.note || null, snooze_until: until, user_id: req.user.id });
    log('invoice', inv.id, req.user.id, 'overdue payment: ' + d, req.body.note || '');
    res.json({ ok: true, snooze_until: until });
  }));

  // ---------------- letters ----------------
  function letterNumber() { const y = new Date().getFullYear(); const n = (get("SELECT COUNT(*) c FROM dunning_letters WHERE number LIKE ?", `L${y}-%`).c || 0) + 1; return `L${y}-${String(n).padStart(4, '0')}`; }
  function draftBody(level) {
    const t = tpl.letterText(level, getSettings().language);
    const parts = t.body.split('\n\n');
    parts.splice(2, 0, '{{invoice_table}}'); // the list of invoices goes after the first paragraph
    return { title: t.title, body: parts.join('\n\n') };
  }
  function createDraft(customerId, { level, user, auto = false } = {}) {
    const inv = overdueInvoices(customerId);
    if (!inv.length) throw new FieldError(null, 'This customer has no overdue invoices');
    const s = getSettings();
    level = Math.min(3, Math.max(1, Number(level) || Math.max(1, ...inv.map((i) => levelFor(i.days_overdue, s))) || 1));
    // a draft is already waiting for this customer: bring it up to date instead of making a second one
    const waiting = get("SELECT * FROM dunning_letters WHERE customer_id=? AND status='draft' ORDER BY id DESC LIMIT 1", customerId);
    if (waiting) {
      const upd = { invoice_ids: JSON.stringify(inv.map((i) => i.id)), total_open: round(inv.reduce((a, i) => a + i.open_amount, 0)) };
      if (level > waiting.level && !waiting.edited) Object.assign(upd, draftBody(level), { level, costs: level === 3 ? Number(s.dunning_costs) || 0 : 0 });
      update('dunning_letters', waiting.id, upd);
      return waiting.id;
    }
    const t = draftBody(level);
    const id = insert('dunning_letters', { number: letterNumber(), customer_id: customerId, level, title: t.title, body: t.body, invoice_ids: JSON.stringify(inv.map((i) => i.id)),
      total_open: round(inv.reduce((a, i) => a + i.open_amount, 0)), costs: level === 3 ? Number(s.dunning_costs) || 0 : 0, letter_date: today(), pay_within_days: Number(s.dunning_pay_days) || 14,
      status: 'draft', auto: auto ? 1 : 0, created_by: user?.id || null });
    log('customer', customerId, user?.id || null, auto ? 'letter drafted automatically' : 'letter drafted', t.title);
    return id;
  }
  // automatic drafts: when an invoice reaches the next level and no draft is waiting yet
  function autoDraft() {
    const s = getSettings();
    // drafts for customers who paid everything in the meantime are withdrawn
    for (const l of all("SELECT id, invoice_ids FROM dunning_letters WHERE status='draft'")) {
      const open = new Set(c.openInvoices().map((i) => i.id));
      if (!JSON.parse(l.invoice_ids || '[]').some((id) => open.has(id))) run("UPDATE dunning_letters SET status='cancelled' WHERE id=?", l.id);
    }
    if (s.dunning_auto_draft !== '1') return 0;
    let n = 0;
    const byCustomer = {};
    for (const i of overdueInvoices()) (byCustomer[i.customer_id] ||= []).push(i);
    for (const [cid, list] of Object.entries(byCustomer)) {
      if (!cid || cid === 'null') continue;
      if (list.some((i) => { const d = activeDecision(i.id); return d && ['collection', 'arrangement'].includes(d.decision); })) continue;
      const target = Math.max(...list.map((i) => (levelFor(i.days_overdue, s) > (i.dunning_level || 0) ? levelFor(i.days_overdue, s) : 0)));
      if (!target) continue;
      const draft = get("SELECT * FROM dunning_letters WHERE customer_id=? AND status='draft' ORDER BY id DESC LIMIT 1", cid);
      if (draft) {
        if (draft.level < target && !draft.edited) {
          const t = draftBody(target);
          update('dunning_letters', draft.id, { level: target, title: t.title, body: t.body, invoice_ids: JSON.stringify(list.map((i) => i.id)), total_open: round(list.reduce((a, i) => a + i.open_amount, 0)), costs: target === 3 ? Number(s.dunning_costs) || 0 : 0, letter_date: today() });
        }
        continue;
      }
      createDraft(Number(cid), { level: target, auto: true }); n++;
    }
    return n;
  }
  setTimeout(() => { try { autoDraft(); } catch (e) { console.error('dunning', e); } }, 8000).unref?.();
  setInterval(() => { try { autoDraft(); } catch (e) { console.error('dunning', e); } }, 3600e3).unref();

  const LCOLS = ['level', 'title', 'body', 'costs', 'letter_date', 'pay_within_days'];
  const pubLetter = (l) => ({ ...l, invoices: JSON.parse(l.invoice_ids || '[]').map((id) => get(`SELECT i.id, i.number, i.invoice_date, i.due_date, i.status, ${c.TOTAL_SQL('invoice', 'i')} total, i.paid_amount FROM invoices i WHERE i.id=?`, id)).filter(Boolean) });
  app.get('/api/letters', need('letters'), (req, res) => {
    const where = req.query.status ? 'WHERE l.status=?' : "WHERE l.status!='cancelled'";
    res.json(all(`SELECT l.*, c.name customer_name, c.email customer_email, u.name created_by_name FROM dunning_letters l LEFT JOIN customers c ON c.id=l.customer_id LEFT JOIN users u ON u.id=l.created_by ${where} ORDER BY CASE l.status WHEN 'draft' THEN 0 ELSE 1 END, l.id DESC LIMIT 500`, ...(req.query.status ? [req.query.status] : [])));
  });
  app.get('/api/letters/:id', need('letters'), (req, res) => {
    const l = get('SELECT l.*, c.name customer_name, c.email customer_email FROM dunning_letters l LEFT JOIN customers c ON c.id=l.customer_id WHERE l.id=?', req.params.id);
    if (!l) return res.status(404).json({ error: 'Not found' });
    res.json(pubLetter(l));
  });
  app.post('/api/letters', need('letters'), wrap((req, res) => {
    const cid = Number(req.body.customer_id);
    if (!cid) throw new FieldError('customer_id', 'Choose a customer');
    res.json({ id: createDraft(cid, { level: req.body.level, user: req.user }) });
  }));
  app.put('/api/letters/:id', need('letters'), wrap((req, res) => {
    const l = get('SELECT * FROM dunning_letters WHERE id=?', req.params.id);
    if (!l) return res.status(404).json({ error: 'Not found' });
    const d = {};
    for (const k of LCOLS) if (req.body[k] !== undefined) d[k] = req.body[k];
    if (d.level !== undefined) { d.level = Math.min(3, Math.max(1, Number(d.level) || 1)); if (d.level !== l.level && req.body.title === undefined && req.body.body === undefined) Object.assign(d, draftBody(d.level)); }
    if (req.body.title !== undefined || req.body.body !== undefined) d.edited = 1;
    if (d.costs !== undefined) d.costs = Number(d.costs) || 0;
    update('dunning_letters', l.id, d);
    res.json({ ok: true });
  }));
  // printed or sent: the invoices move up to this level (so the next level follows later)
  function markSent(id, via, userId) {
    const l = get('SELECT * FROM dunning_letters WHERE id=?', id); if (!l) return;
    run("UPDATE dunning_letters SET status='sent', sent_via=?, sent_at=? WHERE id=?", via, nowStr(), id);
    for (const iid of JSON.parse(l.invoice_ids || '[]')) {
      run('UPDATE invoices SET dunning_level=MAX(COALESCE(dunning_level,0),?) WHERE id=?', l.level, iid);
      insert('overdue_decisions', { invoice_id: iid, customer_id: l.customer_id, decision: 'letter', note: `${l.title} (${via})`, snooze_until: (() => { const x = new Date(); x.setDate(x.getDate() + (Number(l.pay_within_days) || 14)); return x.toISOString().slice(0, 10); })(), user_id: userId || null });
    }
    log('customer', l.customer_id, userId || null, 'letter ' + (via === 'email' ? 'emailed' : 'printed / posted'), l.title);
  }
  app.post('/api/letters/:id/sent', need('letters'), wrap((req, res) => { markSent(Number(req.params.id), req.body.via === 'email' ? 'email' : 'post', req.user.id); res.json({ ok: true }); }));
  app.post('/api/letters/:id/cancel', need('letters'), wrap((req, res) => { run("UPDATE dunning_letters SET status='cancelled' WHERE id=?", req.params.id); res.json({ ok: true }); }));
  app.delete('/api/letters/:id', need('letters'), wrap((req, res) => { run("DELETE FROM dunning_letters WHERE id=? AND status IN ('draft','cancelled')", req.params.id); res.json({ ok: true }); }));
  app.post('/api/letters/run', need('letters'), wrap((req, res) => res.json({ created: autoDraft() })));
  c.mailSentHandlers = c.mailSentHandlers || [];
  c.mailSentHandlers.push((m) => { if (m.entity_type === 'letter' && m.entity_id) markSent(Number(m.entity_id), 'email', m.user?.id); });
  c.mailSentHandlers.push((m) => { if (m.kind === 'reminder' && m.entity_type === 'invoice') insert('overdue_decisions', { invoice_id: Number(m.entity_id), customer_id: m.customer_id || null, decision: 'reminder', note: 'reminder emailed', snooze_until: (() => { const x = new Date(); x.setDate(x.getDate() + 14); return x.toISOString().slice(0, 10); })(), user_id: m.user?.id || null }); });

  // ---------------- printable letter ----------------
  app.get('/print/letter/:id', need('letters', 'invoices.view'), (req, res) => {
    const l = get('SELECT * FROM dunning_letters WHERE id=?', req.params.id);
    if (!l) return res.status(404).send('Not found');
    const s = getSettings(); const L = tpl.letterExtra(s.language);
    render.setDocLang(s.language); const D = render.docLabel;
    const customer = get('SELECT * FROM customers WHERE id=?', l.customer_id);
    const t = get("SELECT * FROM templates WHERE doc_type='invoice' ORDER BY is_default DESC, id LIMIT 1") || { primary_color: '#1f4e8c' };
    const inv = pubLetter(l).invoices.map((i) => ({ ...i, open: round(i.total - (i.paid_amount || 0)), days: i.due_date ? Math.max(0, daysLate(i.due_date)) : 0 })).filter((i) => i.open > 0 || l.status !== 'draft');
    const totalOpen = round(inv.reduce((a, i) => a + i.open, 0));
    const vars = { ...render.commonVars(s, { number: l.number }, customer, {}), contact: customer?.contact || customer?.name || '', total_open: render.money(totalOpen), pay_within_days: l.pay_within_days || 14,
      costs: render.money(l.costs), total_with_costs: render.money(totalOpen + (l.costs || 0)), company_iban: s.company_iban || '', company_name: s.company_name, sender_name: s.company_name };
    vars.costs_text = l.level === 3 && l.costs > 0 ? tpl.fill(L.costs_text, vars) : '';
    vars.invoice_table = '{{invoice_table}}'; // kept as marker, replaced by the table below
    // signed by the person who drafted it; an automatic draft is signed by the company only
    const sender = l.created_by ? get('SELECT name FROM users WHERE id=?', l.created_by)?.name : '';
    const text = String(l.body || '').replace(/\{\{\s*sender_name\s*\}\}\n?/, sender ? sender + '\n' : '');
    const table = `<table class="lines"><thead><tr><th>${L.table[0]}</th><th>${L.table[1]}</th><th>${L.table[2]}</th><th class="r">${L.table[3]}</th><th class="r">${L.table[4]}</th></tr></thead><tbody>
      ${inv.map((i) => `<tr><td>${render.esc(i.number)}</td><td>${render.fdate(i.invoice_date)}</td><td>${render.fdate(i.due_date)}</td><td class="r">${i.days}</td><td class="r">${render.money(i.open)}</td></tr>`).join('')}
      <tr><td colspan="4" style="text-align:right"><b>${L.table[5]}</b></td><td class="r"><b>${render.money(totalOpen)}</b></td></tr></tbody></table>`;
    const paras = tpl.fill(text, vars).split('{{invoice_table}}');
    const bodyHtml = paras.map((p) => render.nl2br(p.trim())).join(`<div style="margin:12px 0">${table}</div>`) + (paras.length === 1 ? `<div style="margin:12px 0">${table}</div>` : '');
    const body = `<div class="page"><div class="content">${render.header(t, vars)}
      <div class="addr-row addr-${t.address_position || 'left'}"><div class="addr">${render.addressBlock(customer)}</div>
      <table class="meta"><tr><td>${D('Date')}</td><td>${render.fdate(l.letter_date)}</td></tr><tr><td>${D('Number')}</td><td>${render.esc(l.number)}</td></tr>${customer?.number ? `<tr><td>${D('Customer no.')}</td><td>${render.esc(customer.number)}</td></tr>` : ''}</table></div>
      <h1>${render.esc(l.title)}</h1><div class="intro" style="line-height:1.55">${bodyHtml}</div>
      </div><div class="ftr">${String(t.footer_html || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => render.esc(vars[k] ?? ''))}</div></div>`;
    res.send(render.shell(`${l.title} ${l.number}`, t, body));
  });
  c.overdueInvoices = overdueInvoices; c.dunningAutoDraft = autoDraft;
}
module.exports = { register };
