// Internal messaging: direct chats, group chats, an "Everyone" channel and a chat per work order.
// New messages are pushed live to everyone involved (Server-Sent Events), with unread counts and read receipts.
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

module.exports = function register(app, c) {
  const { db, all, get, run, insert, wrap, can, isOffice, nowStr } = c;

  db.exec(`
  CREATE TABLE IF NOT EXISTS chat_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'group',          -- direct | group | workorder
    name TEXT, everyone INTEGER DEFAULT 0,
    workorder_id INTEGER REFERENCES workorders(id) ON DELETE CASCADE,
    created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), last_message_at TEXT
  );
  CREATE TABLE IF NOT EXISTS chat_members (
    conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_id INTEGER DEFAULT 0, joined_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (conversation_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id),
    body TEXT, attachment_id INTEGER, reply_to INTEGER,
    edited_at TEXT, deleted INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_chat_msg_conv ON chat_messages(conversation_id, id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_wo ON chat_conversations(workorder_id) WHERE workorder_id IS NOT NULL;`);
  if (!get('SELECT 1 FROM chat_conversations WHERE everyone=1')) insert('chat_conversations', { kind: 'group', name: 'Everyone', everyone: 1 });

  // manual article about messages (also for existing installations)
  try {
    if (get("SELECT 1 FROM sqlite_master WHERE name='manual_articles'") && !get("SELECT 1 FROM manual_articles WHERE title='Messages (chat)'"))
      insert('manual_articles', { title: 'Messages (chat)', category: 'FieldPlan manual', audience: 'all', body: `# Messages
Send messages to colleagues inside FieldPlan — in the office, in the desktop app and on the phone.

## Kinds of conversations
- **Person to person**: tap **+ New conversation** and choose a colleague.
- **Groups**: e.g. "Sunblind team" (the office can create groups).
- **Everyone**: announcements for the whole company.
- **Work order chat**: the **Chat** tab on a work order. The mechanics on the job are always included.

## Tips
- **Enter** sends, **Shift+Enter** starts a new line.
- Send **photos and files** with 📎, by dragging them in, or by pasting a screenshot.
- Hover over a message (or tap it on the phone) to **reply**, **edit** or **delete**.
- **✓✓ Read** shows that your colleague has read your message.
- Allow **notifications** so you also see new messages when FieldPlan is in the background.` });
  } catch {}

  const maxId = () => get('SELECT COALESCE(MAX(id),0) m FROM chat_messages').m;
  const conv = (id) => get('SELECT * FROM chat_conversations WHERE id=?', id);
  const isMember = (cid, uid) => !!get('SELECT 1 FROM chat_members WHERE conversation_id=? AND user_id=?', cid, uid);
  // new members start "up to date" so they are not flooded with old messages
  const ensureMember = (cid, uid, fresh = true) => run('INSERT OR IGNORE INTO chat_members (conversation_id,user_id,last_read_id) VALUES (?,?,?)', cid, uid, fresh ? maxId() : 0);

  function canAccess(user, cv) {
    if (!cv || !can(user, 'chat')) return false;
    if (cv.everyone) return true;
    if (cv.kind === 'workorder') return c.mechanicCanSeeWO(user, cv.workorder_id);
    return isMember(cv.id, user.id);
  }
  c.chatCanAccess = (user, id) => canAccess(user, conv(id));
  const deny = (res) => res.status(403).json({ error: 'You are not part of this conversation' });

  // ---------- live updates (Server-Sent Events) ----------
  const clients = new Map(); // userId → Set(res)
  // ---------- presence: online = FieldPlan is open somewhere (an open live connection) ----------
  // After the last connection closes we wait a little before showing "offline", so a page reload
  // or a short network hiccup on a phone does not make someone flicker offline.
  const OFFLINE_GRACE_MS = Number(process.env.FIELDPLAN_OFFLINE_GRACE_MS) || 20000;
  if (!all('PRAGMA table_info(users)').some((x) => x.name === 'last_seen')) db.exec('ALTER TABLE users ADD COLUMN last_seen TEXT');
  const offlineTimers = new Map();
  const isOnline = (uid) => (clients.get(uid)?.size || 0) > 0 || offlineTimers.has(uid);
  const lastSeen = (uid) => get('SELECT last_seen FROM users WHERE id=?', uid)?.last_seen || null;
  const presenceOf = (uid) => ({ user_id: uid, online: isOnline(uid), last_seen: lastSeen(uid) });
  const sendAll = (payload) => { for (const uid of clients.keys()) send(uid, payload); };
  app.get('/api/chat/stream', (req, res) => {
    if (!can(req.user, 'chat')) return res.status(403).end();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    const uid = req.user.id;
    const wasOnline = isOnline(uid);
    if (offlineTimers.has(uid)) { clearTimeout(offlineTimers.get(uid)); offlineTimers.delete(uid); }
    if (!clients.has(uid)) clients.set(uid, new Set());
    clients.get(uid).add(res);
    run('UPDATE users SET last_seen=? WHERE id=?', nowStr(), uid);
    if (!wasOnline) sendAll({ type: 'presence', ...presenceOf(uid) });
    const ka = setInterval(() => res.write(': keep-alive\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ka);
      clients.get(uid)?.delete(res);
      run('UPDATE users SET last_seen=? WHERE id=?', nowStr(), uid);
      if ((clients.get(uid)?.size || 0) > 0) return;
      offlineTimers.set(uid, setTimeout(() => {
        offlineTimers.delete(uid);
        if ((clients.get(uid)?.size || 0) > 0) return;
        run('UPDATE users SET last_seen=? WHERE id=?', nowStr(), uid);
        sendAll({ type: 'presence', ...presenceOf(uid) });
      }, OFFLINE_GRACE_MS));
    });
  });
  app.get('/api/chat/presence', (req, res) => {
    if (!can(req.user, 'chat')) return res.status(403).json({ error: 'No permission' });
    const out = {};
    for (const u of all('SELECT id, last_seen FROM users WHERE active=1')) out[u.id] = { online: isOnline(u.id), last_seen: u.last_seen };
    res.json(out);
  });
  const send = (uid, payload) => { for (const r of clients.get(uid) || []) r.write(`data: ${JSON.stringify(payload)}\n\n`); };
  function recipients(cv) {
    if (cv.everyone) return all("SELECT id FROM users WHERE active=1").map((u) => u.id);
    return all('SELECT user_id id FROM chat_members WHERE conversation_id=?', cv.id).map((u) => u.id);
  }
  function broadcast(cv, payload) { for (const uid of recipients(cv)) send(uid, payload); }

  // ---------- helpers ----------
  const MSG_SELECT = `SELECT m.*, u.name user_name, u.color user_color, a.original_name att_name, a.mime att_mime, a.size att_size,
    r.body reply_body, ru.name reply_user, r.deleted reply_deleted FROM chat_messages m LEFT JOIN users u ON u.id=m.user_id
    LEFT JOIN attachments a ON a.id=m.attachment_id LEFT JOIN chat_messages r ON r.id=m.reply_to LEFT JOIN users ru ON ru.id=r.user_id`;
  const shape = (m) => ({
    id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, user_name: m.user_name, user_color: m.user_color,
    body: m.deleted ? null : m.body, deleted: !!m.deleted, edited_at: m.edited_at, created_at: m.created_at,
    attachment: m.attachment_id && !m.deleted ? { id: m.attachment_id, name: m.att_name, mime: m.att_mime, size: m.att_size } : null,
    reply: m.reply_to ? { id: m.reply_to, user_name: m.reply_user, body: m.reply_deleted ? '(deleted)' : String(m.reply_body || '📎 file').slice(0, 140) } : null
  });
  const getMsg = (id) => shape(get(`${MSG_SELECT} WHERE m.id=?`, id));
  function title(cv, user) {
    if (cv.kind === 'direct') {
      const other = get('SELECT u.name, u.color, u.id FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.conversation_id=? AND cm.user_id!=? LIMIT 1', cv.id, user.id);
      return { name: other?.name || 'Conversation', color: other?.color, other_id: other?.id };
    }
    if (cv.kind === 'workorder') { const w = get('SELECT number, title FROM workorders WHERE id=?', cv.workorder_id); return { name: w ? `${w.number} — ${w.title}` : 'Work order' }; }
    return { name: cv.name || 'Group' };
  }
  function postMessage(user, cv, { body, attachment_id, reply_to }) {
    const text = String(body || '').trim();
    if (!text && !attachment_id) { const e = new Error('Type a message first'); e.status = 400; e.field = 'body'; throw e; }
    if (text.length > 5000) { const e = new Error('The message is too long (max. 5000 characters)'); e.status = 400; e.field = 'body'; throw e; }
    if (reply_to && !get('SELECT 1 FROM chat_messages WHERE id=? AND conversation_id=?', reply_to, cv.id)) reply_to = null;
    ensureMember(cv.id, user.id);
    // work order chat: the mechanics on the job are always included
    if (cv.kind === 'workorder') for (const m of all('SELECT user_id FROM workorder_mechanics WHERE workorder_id=?', cv.workorder_id)) ensureMember(cv.id, m.user_id, false);
    const id = insert('chat_messages', { conversation_id: cv.id, user_id: user.id, body: text || null, attachment_id: attachment_id || null, reply_to: reply_to || null });
    run('UPDATE chat_conversations SET last_message_at=? WHERE id=?', nowStr(), cv.id);
    run('UPDATE chat_members SET last_read_id=? WHERE conversation_id=? AND user_id=?', id, cv.id, user.id);
    const msg = getMsg(id);
    broadcast(cv, { type: 'message', conversation: { id: cv.id, ...title(cv, user), kind: cv.kind }, message: msg });
    return msg;
  }

  // ---------- API ----------
  app.get('/api/chat/users', (req, res) => {
    if (!can(req.user, 'chat')) return deny(res);
    res.json(all("SELECT id, name, role, color FROM users WHERE active=1 AND id!=? ORDER BY name", req.user.id));
  });
  app.get('/api/chat/conversations', (req, res) => {
    if (!can(req.user, 'chat')) return deny(res);
    const everyone = get('SELECT id FROM chat_conversations WHERE everyone=1');
    if (everyone) ensureMember(everyone.id, req.user.id);
    const rows = all(`SELECT cv.*, cm.last_read_id,
        (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id=cv.id AND m.id>cm.last_read_id AND m.user_id!=? AND m.deleted=0) unread,
        (SELECT id FROM chat_messages m WHERE m.conversation_id=cv.id ORDER BY id DESC LIMIT 1) last_id
      FROM chat_conversations cv JOIN chat_members cm ON cm.conversation_id=cv.id AND cm.user_id=?
      ORDER BY COALESCE(cv.last_message_at, cv.created_at) DESC`, req.user.id, req.user.id).filter((cv) => canAccess(req.user, cv));
    res.json(rows.map((cv) => {
      const last = cv.last_id ? getMsg(cv.last_id) : null;
      return { id: cv.id, kind: cv.kind, everyone: !!cv.everyone, workorder_id: cv.workorder_id, ...title(cv, req.user), unread: cv.unread, last: last && { user_name: last.user_name, user_id: last.user_id, body: last.deleted ? '(deleted)' : last.body || (last.attachment ? '📎 ' + last.attachment.name : ''), created_at: last.created_at },
        members: cv.kind === 'group' && !cv.everyone ? all('SELECT u.id, u.name FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.conversation_id=?', cv.id) : undefined, created_by: cv.created_by };
    }));
  });
  app.get('/api/chat/unread', (req, res) => {
    if (!can(req.user, 'chat')) return res.json({ total: 0 });
    const r = get(`SELECT COUNT(*) n FROM chat_messages m JOIN chat_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=? WHERE m.id>cm.last_read_id AND m.user_id!=? AND m.deleted=0`, req.user.id, req.user.id);
    res.json({ total: r.n });
  });
  // start (or reopen) a conversation
  app.post('/api/chat/conversations', wrap((req, res) => {
    if (!can(req.user, 'chat')) return deny(res);
    if (req.body.kind === 'direct') {
      const other = get('SELECT id FROM users WHERE id=? AND active=1', req.body.user_id);
      if (!other || other.id === req.user.id) return res.status(400).json({ error: 'Choose a colleague', field: 'user_id' });
      const ex = get(`SELECT cv.id FROM chat_conversations cv WHERE cv.kind='direct' AND EXISTS (SELECT 1 FROM chat_members a WHERE a.conversation_id=cv.id AND a.user_id=?) AND EXISTS (SELECT 1 FROM chat_members b WHERE b.conversation_id=cv.id AND b.user_id=?)`, req.user.id, other.id);
      if (ex) return res.json({ id: ex.id });
      const id = insert('chat_conversations', { kind: 'direct', created_by: req.user.id });
      ensureMember(id, req.user.id); ensureMember(id, other.id);
      return res.json({ id });
    }
    if (!can(req.user, 'chat.groups')) return res.status(403).json({ error: 'You may not create group chats' });
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Give the group a name', field: 'name' });
    const id = insert('chat_conversations', { kind: 'group', name: name.slice(0, 80), created_by: req.user.id });
    ensureMember(id, req.user.id);
    for (const uid of req.body.member_ids || []) if (get('SELECT 1 FROM users WHERE id=? AND active=1', uid)) ensureMember(id, uid, false);
    res.json({ id });
  }));
  // group settings: rename, members, leave
  app.put('/api/chat/conversations/:id', wrap((req, res) => {
    const cv = conv(req.params.id);
    if (!canAccess(req.user, cv) || cv.kind !== 'group' || cv.everyone) return deny(res);
    if (cv.created_by !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Only the creator of the group or the administrator can change it' });
    if (req.body.name !== undefined) { const n = String(req.body.name).trim(); if (!n) return res.status(400).json({ error: 'Give the group a name', field: 'name' }); run('UPDATE chat_conversations SET name=? WHERE id=?', n.slice(0, 80), cv.id); }
    if (Array.isArray(req.body.member_ids)) {
      const want = new Set(req.body.member_ids.map(Number)); want.add(cv.created_by);
      for (const m of all('SELECT user_id FROM chat_members WHERE conversation_id=?', cv.id)) if (!want.has(m.user_id)) run('DELETE FROM chat_members WHERE conversation_id=? AND user_id=?', cv.id, m.user_id);
      for (const uid of want) ensureMember(cv.id, uid, false);
    }
    res.json({ ok: true });
  }));
  app.post('/api/chat/conversations/:id/leave', wrap((req, res) => {
    const cv = conv(req.params.id);
    if (!cv || cv.kind !== 'group' || cv.everyone) return res.status(400).json({ error: 'You cannot leave this conversation' });
    run('DELETE FROM chat_members WHERE conversation_id=? AND user_id=?', cv.id, req.user.id);
    res.json({ ok: true });
  }));
  // chat of a work order (created on first use)
  app.post('/api/workorders/:id/chat', wrap((req, res) => {
    if (!can(req.user, 'chat') || !c.mechanicCanSeeWO(req.user, req.params.id)) return deny(res);
    let cv = get('SELECT * FROM chat_conversations WHERE workorder_id=?', req.params.id);
    if (!cv) {
      const id = insert('chat_conversations', { kind: 'workorder', workorder_id: req.params.id, created_by: req.user.id });
      for (const m of all('SELECT user_id FROM workorder_mechanics WHERE workorder_id=?', req.params.id)) ensureMember(id, m.user_id, false);
      cv = conv(id);
    }
    ensureMember(cv.id, req.user.id);
    res.json({ id: cv.id });
  }));
  app.get('/api/chat/conversations/:id/messages', (req, res) => {
    const cv = conv(req.params.id);
    if (!canAccess(req.user, cv)) return deny(res);
    ensureMember(cv.id, req.user.id);
    const before = Number(req.query.before) || 1e15, limit = Math.min(100, Number(req.query.limit) || 50);
    const rows = all(`${MSG_SELECT} WHERE m.conversation_id=? AND m.id<? ORDER BY m.id DESC LIMIT ?`, cv.id, before, limit).reverse().map(shape);
    const members = all('SELECT cm.user_id, cm.last_read_id, u.name FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.conversation_id=?', cv.id);
    res.json({ conversation: { id: cv.id, kind: cv.kind, everyone: !!cv.everyone, workorder_id: cv.workorder_id, created_by: cv.created_by, ...title(cv, req.user) }, messages: rows, members: cv.everyone ? [] : members, has_more: rows.length === limit });
  });
  app.post('/api/chat/conversations/:id/messages', wrap((req, res) => {
    const cv = conv(req.params.id);
    if (!canAccess(req.user, cv)) return deny(res);
    res.json(postMessage(req.user, cv, req.body || {}));
  }));
  // files & photos in a chat
  const upload = multer({
    storage: multer.diskStorage({ destination: c.UPLOAD_DIR, filename: (r, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(f.originalname).toLowerCase().replace(/[^.\w]/g, '')) }),
    limits: { fileSize: 50 * 1024 * 1024, files: 10 }
  });
  app.post('/api/chat/conversations/:id/files', upload.array('files'), wrap((req, res) => {
    const cv = conv(req.params.id);
    if (!canAccess(req.user, cv)) return deny(res);
    const out = [];
    (req.files || []).forEach((f, i) => {
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const attId = insert('attachments', { entity_type: 'chat', entity_id: cv.id, stored_name: f.filename, original_name: name, mime: f.mimetype, size: f.size, kind: /^image\//.test(f.mimetype) ? 'photo' : 'file', uploaded_by: req.user.id });
      out.push(postMessage(req.user, cv, { body: i === 0 ? req.body.body : '', attachment_id: attId, reply_to: i === 0 ? Number(req.body.reply_to) || null : null }));
    });
    res.json(out);
  }));
  app.post('/api/chat/conversations/:id/read', wrap((req, res) => {
    const cv = conv(req.params.id);
    if (!canAccess(req.user, cv)) return deny(res);
    ensureMember(cv.id, req.user.id);
    const last = Math.min(Number(req.body.last_id) || maxId(), maxId());
    run('UPDATE chat_members SET last_read_id=MAX(last_read_id, ?) WHERE conversation_id=? AND user_id=?', last, cv.id, req.user.id);
    if (cv.kind === 'direct') broadcast(cv, { type: 'read', conversation_id: cv.id, user_id: req.user.id, last_read_id: last });
    res.json({ ok: true });
  }));
  app.put('/api/chat/messages/:id', wrap((req, res) => {
    const m = get('SELECT * FROM chat_messages WHERE id=?', req.params.id);
    if (!m || m.user_id !== req.user.id || m.deleted) return res.status(403).json({ error: 'You can only edit your own messages' });
    const text = String(req.body.body || '').trim();
    if (!text && !m.attachment_id) return res.status(400).json({ error: 'The message cannot be empty', field: 'body' });
    run('UPDATE chat_messages SET body=?, edited_at=? WHERE id=?', text, nowStr(), m.id);
    broadcast(conv(m.conversation_id), { type: 'update', message: getMsg(m.id) });
    res.json({ ok: true });
  }));
  app.delete('/api/chat/messages/:id', wrap((req, res) => {
    const m = get('SELECT * FROM chat_messages WHERE id=?', req.params.id);
    if (!m || (m.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(403).json({ error: 'You can only delete your own messages' });
    run('UPDATE chat_messages SET deleted=1 WHERE id=?', m.id);
    broadcast(conv(m.conversation_id), { type: 'update', message: getMsg(m.id) });
    res.json({ ok: true });
  }));
};
