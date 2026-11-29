// Folders in the Manuals tab (e.g. per brand, then per type of system), the manufacturer manual library and
// "Save offline copy": the main computer downloads the manufacturer's PDF and keeps it as an attachment.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { LIB, EMPTY, bodyFor } = require('./manual-library');

function register(app, c) {
  const { db, all, get, run, insert, wrap, need, getSettings, log, nowStr, FieldError } = c;
  db.exec(`CREATE TABLE IF NOT EXISTS manual_folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES manual_folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL, note TEXT, sort INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
  );`);
  const cols = db.prepare('PRAGMA table_info(manual_articles)').all().map((x) => x.name);
  if (!cols.includes('folder_id')) db.exec('ALTER TABLE manual_articles ADD COLUMN folder_id INTEGER');
  if (!cols.includes('source_url')) db.exec('ALTER TABLE manual_articles ADD COLUMN source_url TEXT');
  // once: the old categories become folders
  if (!get("SELECT 1 FROM settings WHERE key='manual_folders_v1'")) {
    for (const r of all("SELECT DISTINCT category FROM manual_articles WHERE folder_id IS NULL AND category IS NOT NULL AND category!=''")) {
      const id = get('SELECT id FROM manual_folders WHERE parent_id IS NULL AND name=?', r.category)?.id || insert('manual_folders', { name: r.category, parent_id: null });
      run('UPDATE manual_articles SET folder_id=? WHERE folder_id IS NULL AND category=?', id, r.category);
    }
    run("INSERT INTO settings (key,value) VALUES ('manual_folders_v1','1')");
  }

  // articles added later by other modules (built-in help) go into the folder named after their category
  setImmediate(() => { try { run("UPDATE manual_articles SET folder_id=(SELECT f.id FROM manual_folders f WHERE f.parent_id IS NULL AND f.name=manual_articles.category LIMIT 1) WHERE folder_id IS NULL AND category IS NOT NULL AND category!='' AND EXISTS (SELECT 1 FROM manual_folders f WHERE f.parent_id IS NULL AND f.name=manual_articles.category)"); } catch (e) { console.error('manual folders', e); } });
  const folderPath = (id) => { const out = []; let f = id && get('SELECT * FROM manual_folders WHERE id=?', id); let guard = 0; while (f && guard++ < 20) { out.unshift(f.name); f = f.parent_id && get('SELECT * FROM manual_folders WHERE id=?', f.parent_id); } return out; };
  const subtree = (id) => { const ids = [Number(id)]; for (let i = 0; i < ids.length; i++) for (const ch of all('SELECT id FROM manual_folders WHERE parent_id=?', ids[i])) ids.push(ch.id); return ids; };
  function ensureFolder(names) { let parent = null; for (const n of names) { const ex = get(`SELECT id FROM manual_folders WHERE name=? AND ${parent ? 'parent_id=' + Number(parent) : 'parent_id IS NULL'}`, n); parent = ex ? ex.id : insert('manual_folders', { name: n, parent_id: parent }); } return parent; }

  app.get('/api/manual-folders', (req, res) => res.json(all('SELECT f.*, (SELECT COUNT(*) FROM manual_articles a WHERE a.folder_id=f.id) articles FROM manual_folders f ORDER BY f.sort, f.name')));
  app.post('/api/manual-folders', need('manuals.edit'), wrap((req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 80);
    if (!name) throw new FieldError('name', 'Give the folder a name');
    const parent = Number(req.body.parent_id) || null;
    if (parent && !get('SELECT 1 FROM manual_folders WHERE id=?', parent)) throw new FieldError('parent_id', 'Folder not found');
    if (get(`SELECT 1 FROM manual_folders WHERE lower(name)=lower(?) AND ${parent ? 'parent_id=' + parent : 'parent_id IS NULL'}`, name)) throw new FieldError('name', 'There is already a folder with this name here');
    res.json({ id: insert('manual_folders', { name, parent_id: parent, note: req.body.note || null }) });
  }));
  app.put('/api/manual-folders/:id', need('manuals.edit'), wrap((req, res) => {
    const f = get('SELECT * FROM manual_folders WHERE id=?', req.params.id); if (!f) return res.status(404).json({ error: 'Folder not found' });
    const d = {};
    if (req.body.name !== undefined) { d.name = String(req.body.name || '').trim().slice(0, 80); if (!d.name) throw new FieldError('name', 'Give the folder a name'); }
    if (req.body.parent_id !== undefined) {
      const p = Number(req.body.parent_id) || null;
      if (p && subtree(f.id).includes(p)) throw new FieldError('parent_id', 'A folder cannot be moved into itself or one of its subfolders');
      d.parent_id = p;
    }
    if (req.body.note !== undefined) d.note = req.body.note || null;
    const keys = Object.keys(d);
    if (keys.length) run(`UPDATE manual_folders SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => d[k]), f.id);
    if (d.name) run('UPDATE manual_articles SET category=? WHERE folder_id=?', d.name, f.id);
    res.json({ ok: true });
  }));
  // deleting a folder never deletes manuals: its contents move one level up
  app.delete('/api/manual-folders/:id', need('manuals.edit'), wrap((req, res) => {
    const f = get('SELECT * FROM manual_folders WHERE id=?', req.params.id); if (!f) return res.status(404).json({ error: 'Folder not found' });
    const up = f.parent_id ? get('SELECT name FROM manual_folders WHERE id=?', f.parent_id)?.name : null;
    run('UPDATE manual_articles SET folder_id=?, category=? WHERE folder_id=?', f.parent_id, up, f.id);
    run('UPDATE manual_folders SET parent_id=? WHERE parent_id=?', f.parent_id, f.id);
    run('DELETE FROM manual_folders WHERE id=?', f.id);
    res.json({ ok: true });
  }));
  app.put('/api/manuals/:id/folder', need('manuals.edit'), wrap((req, res) => {
    const fid = Number(req.body.folder_id) || null;
    const name = fid ? get('SELECT name FROM manual_folders WHERE id=?', fid)?.name : null;
    if (fid && !name) throw new FieldError('folder_id', 'Folder not found');
    run('UPDATE manual_articles SET folder_id=?, category=? WHERE id=?', fid, name, req.params.id);
    res.json({ ok: true });
  }));

  // ---------- offline copy of a manufacturer PDF ----------
  async function fetchPdf(article, user) {
    const url = String(article.source_url || '');
    if (!/^https?:\/\//i.test(url)) throw new FieldError(null, 'This manual has no download address');
    const ex = all("SELECT id, meta_json FROM attachments WHERE entity_type='manual' AND entity_id=?", article.id).find((a) => { try { return JSON.parse(a.meta_json || '{}').source_url === url; } catch { return false; } });
    if (ex) return { already: true, attachment_id: ex.id };
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
    let res;
    try { res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'FieldPlan manual download' } }); }
    catch (e) { throw new FieldError(null, 'The manufacturer website could not be reached from the main computer (' + (e.name === 'AbortError' ? 'timeout' : 'no connection') + '). Open the link and save the PDF yourself, then attach it.'); }
    finally { clearTimeout(t); }
    if (!res.ok) throw new FieldError(null, `The manufacturer website answered with error ${res.status}. The manual may have moved: open the link, or search on the manufacturer's site.`);
    const type = String(res.headers.get('content-type') || '');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 50 * 1024 * 1024) throw new FieldError(null, 'The file is larger than 50 MB');
    if (!/pdf/i.test(type) && buf.slice(0, 5).toString() !== '%PDF-') throw new FieldError(null, 'This link is a web page, not a PDF. Open it, download the manual you need and attach it.');
    const stored = crypto.randomBytes(16).toString('hex') + '.pdf';
    fs.writeFileSync(path.join(c.UPLOAD_DIR, stored), buf);
    const name = (decodeURIComponent(url.split('/').pop().split('?')[0]) || article.title).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120).replace(/(\.pdf)?$/i, '.pdf');
    const id = insert('attachments', { entity_type: 'manual', entity_id: article.id, stored_name: stored, original_name: name, mime: 'application/pdf', size: buf.length, kind: 'file', caption: 'Offline copy of the manufacturer manual', meta_json: JSON.stringify({ source_url: url, fetched_at: nowStr() }), uploaded_by: user?.id || null });
    log('manual', article.id, user?.id || null, 'offline copy saved', url);
    return { ok: true, attachment_id: id, size: buf.length };
  }
  app.post('/api/manuals/:id/fetch-pdf', need('manuals.edit'), wrap(async (req, res) => {
    const a = get('SELECT * FROM manual_articles WHERE id=?', req.params.id); if (!a) return res.status(404).json({ error: 'Not found' });
    res.json(await fetchPdf(a, req.user));
  }));
  app.post('/api/manual-folders/:id/fetch-pdfs', need('manuals.edit'), wrap(async (req, res) => {
    const ids = subtree(req.params.id);
    const arts = all(`SELECT * FROM manual_articles WHERE folder_id IN (${ids.map(() => '?').join(',')}) AND source_url LIKE 'http%'`, ...ids).filter((a) => /\.pdf($|\?)/i.test(a.source_url));
    const out = { saved: 0, already: 0, failed: [] };
    for (const a of arts) { try { const r = await fetchPdf(a, req.user); if (r.already) out.already++; else out.saved++; } catch (e) { out.failed.push({ title: a.title, error: e.message }); } }
    res.json(out);
  }));

  // ---------- manufacturer library (Somfy, WAREMA, Vestamatic, Tedsen, Halenco, Zisco, Defa Controls) ----------
  function addLibrary(user) {
    let added = 0;
    const root = ensureFolder(['Manufacturers']);
    for (const item of LIB) {
      const [p, title, url] = item;
      if (get('SELECT 1 FROM manual_articles WHERE source_url=?', url)) continue;
      const fid = ensureFolder(['Manufacturers', ...p]);
      insert('manual_articles', { title, body: bodyFor(item), category: p[p.length - 1], folder_id: fid, source_url: url, audience: 'all', created_by: user?.id || null, updated_by: user?.id || null });
      added++;
    }
    for (const [brand, note] of EMPTY) {
      const fid = ensureFolder(['Manufacturers', brand]);
      const title = brand.startsWith('WAREMA') ? 'About Optisol manuals' : `About ${brand} manuals`;
      if (!get('SELECT 1 FROM manual_articles WHERE folder_id=? AND title=?', fid, title)) { insert('manual_articles', { title, body: note, category: brand, folder_id: fid, audience: 'all', created_by: user?.id || null }); added++; }
    }
    run("INSERT INTO settings (key,value) VALUES ('manual_library_v1','1') ON CONFLICT(key) DO UPDATE SET value='1'");
    return { added, folder_id: root };
  }
  app.post('/api/manuals/library', need('manuals.edit'), wrap((req, res) => res.json(addLibrary(req.user))));
  // sunblind companies get the library right away (once)
  if (getSettings().industry === 'sunblind' && !getSettings().manual_library_v1) { try { addLibrary(null); } catch (e) { console.error('manual library', e); } }
  c.hooks.industryApplied = (ind) => { if (ind === 'sunblind' && !getSettings().manual_library_v1) addLibrary(null); };
  c.folderPath = folderPath;
}
module.exports = { register };
