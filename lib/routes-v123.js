// FieldPlan v1.23 features:
//  - layout/template background document (letterhead) upload
//  - live work timer (quarter-hour rounded, auto-stopped on signing)
//  - "copied by customer" flag on a work order
//  - booking-year close (lock invoices/quotes dated in a closed year)
'use strict';
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');

module.exports = function register(app, c) {
  const { all, get, run, insert, update, wrap, need, role, can, isOffice, log, today, localNow, mechanicCanSeeWO, touch, FieldError } = c;

  // ===================== layout/template background (letterhead) =====================
  const bgUpload = multer({
    storage: multer.diskStorage({ destination: c.UPLOAD_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(f.originalname).toLowerCase().replace(/[^.\w]/g, '')) }),
    limits: { fileSize: 25 * 1024 * 1024 }
  });
  app.post('/api/templates/:id/background', need('templates.edit'), bgUpload.single('file'), wrap((req, res) => {
    const t = get('SELECT * FROM templates WHERE id=?', req.params.id);
    if (!t) return res.status(404).json({ error: 'Layout not found' });
    if (!req.file || !/^image\//.test(req.file.mimetype)) return res.status(400).json({ error: 'Please choose an image (photo or scan) of the document' });
    const attId = insert('attachments', { entity_type: 'template', entity_id: t.id, stored_name: req.file.filename, original_name: req.file.originalname, mime: req.file.mimetype, size: req.file.size, kind: 'file', uploaded_by: req.user.id });
    update('templates', t.id, { background_attachment_id: attId });
    res.json({ attachment_id: attId });
  }));
  app.delete('/api/templates/:id/background', need('templates.edit'), wrap((req, res) => { update('templates', req.params.id, { background_attachment_id: null }); res.json({ ok: true }); }));

  // ===================== live work timer =====================
  // Round elapsed minutes up to the next quarter hour, minimum one quarter (15 min).
  const toHours = (minutes) => Math.max(0.25, Math.ceil(Math.max(0, minutes) / 15) / 4);
  const parseLocal = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);

  // Roll one running timer into a work entry (adds to today's entry for that user, or creates one).
  function rollTimer(timer) {
    const start = parseLocal(timer.started_at);
    const minutes = start ? (Date.now() - start.getTime()) / 60000 : 0;
    const add = toHours(minutes);
    const wd = today();
    const existing = get('SELECT * FROM wo_entries WHERE workorder_id=? AND user_id=? AND work_date=? ORDER BY id LIMIT 1', timer.workorder_id, timer.user_id, wd);
    let entryId;
    if (existing) {
      run('UPDATE wo_entries SET hours=ROUND(COALESCE(hours,0)+?,2), end_time=?, updated_at=? WHERE id=?', add, localNow().slice(11, 16), localNow(), existing.id);
      entryId = existing.id;
    } else {
      entryId = insert('wo_entries', { workorder_id: timer.workorder_id, user_id: timer.user_id, work_date: wd, start_time: timer.started_at.slice(11, 16), end_time: localNow().slice(11, 16), hours: add });
      run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', timer.workorder_id, timer.user_id);
    }
    run('DELETE FROM active_timers WHERE user_id=?', timer.user_id);
    return { entry_id: entryId, hours_added: add };
  }

  app.post('/api/workorders/:id/timer/start', wrap((req, res) => {
    const woId = Number(req.params.id);
    if (!mechanicCanSeeWO(req.user, woId)) return res.status(403).json({ error: 'No permission' });
    // One running timer per user: if another work order is running, roll it in first.
    const running = get('SELECT * FROM active_timers WHERE user_id=?', req.user.id);
    let rolled = null;
    if (running && running.workorder_id !== woId) rolled = { workorder_id: running.workorder_id, ...rollTimer(running) };
    run('INSERT INTO active_timers (user_id, workorder_id, started_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET workorder_id=excluded.workorder_id, started_at=excluded.started_at', req.user.id, woId, localNow());
    run("UPDATE workorders SET status='in_progress' WHERE id=? AND status IN ('new','planned')", woId);
    run('INSERT OR IGNORE INTO workorder_mechanics VALUES (?,?)', woId, req.user.id);
    log('workorder', woId, req.user.id, 'timer started');
    touch('workorders', woId);
    res.json({ started_at: localNow(), rolled });
  }));

  app.post('/api/workorders/:id/timer/stop', wrap((req, res) => {
    const woId = Number(req.params.id);
    if (!mechanicCanSeeWO(req.user, woId)) return res.status(403).json({ error: 'No permission' });
    const timer = get('SELECT * FROM active_timers WHERE user_id=? AND workorder_id=?', req.user.id, woId);
    if (!timer) return res.status(400).json({ error: 'No timer is running for this work order' });
    const r = rollTimer(timer);
    log('workorder', woId, req.user.id, 'timer stopped', r.hours_added + ' h');
    touch('workorders', woId);
    res.json(r);
  }));

  // Stop and roll in every running timer on a work order (used when the order is signed / sent in).
  c.stopWoTimers = (woId) => {
    for (const t of all('SELECT * FROM active_timers WHERE workorder_id=?', woId)) rollTimer(t);
  };

  // ===================== copied by customer =====================
  app.post('/api/workorders/:id/copied', wrap((req, res) => {
    const woId = Number(req.params.id);
    if (!mechanicCanSeeWO(req.user, woId) || !can(req.user, isOffice(req.user) ? 'workorders.edit' : 'm.sign')) return res.status(403).json({ error: 'No permission' });
    const on = req.body.value === undefined ? true : !!req.body.value;
    update('workorders', woId, { copied_by_customer: on ? 1 : 0, copied_at: on ? localNow() : null, copied_by: on ? req.user.id : null });
    log('workorder', woId, req.user.id, on ? 'marked copied by customer' : 'unmarked copied by customer');
    touch('workorders', woId);
    res.json({ ok: true, copied_by_customer: on ? 1 : 0 });
  }));

  // ===================== booking-year close =====================
  app.get('/api/year-closes', need('invoices.view', 'bookkeeping'), (req, res) => {
    const rows = all('SELECT y.*, u.name closed_by_name FROM year_closes y LEFT JOIN users u ON u.id=y.closed_by ORDER BY y.year DESC');
    const earliest = get("SELECT MIN(substr(invoice_date,1,4)) y FROM invoices WHERE invoice_date IS NOT NULL AND invoice_date!=''")?.y;
    res.json({ rows, current_year: new Date().getFullYear(), earliest_invoice_year: earliest ? Number(earliest) : null });
  });
  app.post('/api/year-closes', role('admin'), wrap((req, res) => {
    const year = Number(req.body.year);
    if (!year || year < 2000 || year > new Date().getFullYear() + 1) throw new FieldError('year', 'Choose a valid year to close');
    run('INSERT INTO year_closes (year, closed_at, closed_by, note) VALUES (?,?,?,?) ON CONFLICT(year) DO UPDATE SET closed_at=excluded.closed_at, closed_by=excluded.closed_by, note=excluded.note',
      year, localNow(), req.user.id, req.body.note || null);
    log('year_close', year, req.user.id, 'booking year closed');
    res.json({ ok: true, year });
  }));
  app.delete('/api/year-closes/:year', role('admin'), wrap((req, res) => {
    run('DELETE FROM year_closes WHERE year=?', Number(req.params.year));
    log('year_close', Number(req.params.year), req.user.id, 'booking year reopened');
    res.json({ ok: true });
  }));
};
