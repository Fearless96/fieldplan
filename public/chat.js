/* FieldPlan — internal messaging (office, desktop app and mechanic app) */
'use strict';

// ---------- live connection, unread badge, notifications ----------
let _es = null, _chatUnread = 0, _openConv = null;
const chatBus = new EventTarget();
function ensureChatStream() {
  if (!ME || !can('chat')) { if (_es) { _es.close(); _es = null; } return; }
  if (_es) return;
  _es = new EventSource('/api/chat/stream');
  _es.onopen = () => loadPresence(); // (re)connected: get everyone's current status
  _es.onmessage = (ev) => {
    let d; try { d = JSON.parse(ev.data); } catch { return; }
    if (d.type === 'presence') { _presence[d.user_id] = { online: d.online, last_seen: d.last_seen }; drawPresence(); }
    chatBus.dispatchEvent(new CustomEvent('chat', { detail: d }));
    if (d.type === 'message' && d.message.user_id !== ME.id) {
      const visible = _openConv === d.message.conversation_id && document.visibilityState === 'visible';
      if (!visible) { refreshChatBadge(); notifyMessage(d); }
    }
  };
  _es.onerror = () => { if (!ME) { _es?.close(); _es = null; } };
}
setInterval(ensureChatStream, 2000);

// ---------- online status ----------
let _presence = {};
async function loadPresence() { try { _presence = await api.get('/api/chat/presence'); drawPresence(); } catch {} }
function lastSeenText(s) {
  if (!s) return 'Offline';
  const d = new Date(s.replace(' ', 'T') + 'Z'), now = new Date();
  const mins = Math.round((now - d) / 60000);
  if (mins < 1) return 'Last seen just now';
  if (mins < 60) return `Last seen ${mins} min ago`;
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `Last seen today at ${hm}`;
  if (d.toDateString() === addDays(now, -1).toDateString()) return `Last seen yesterday at ${hm}`;
  return `Last seen ${d.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit' })} at ${hm}`;
}
const isOnlineUser = (uid) => !!_presence[uid]?.online;
const presenceText = (uid) => (isOnlineUser(uid) ? 'Online' : lastSeenText(_presence[uid]?.last_seen));
// small dot on an avatar; updated live everywhere it appears (data-pres = user id)
const presDot = (uid) => (uid ? `<span class="pres ${isOnlineUser(uid) ? 'on' : ''}" data-pres="${uid}" title="${esc(presenceText(uid))}"></span>` : '');
function drawPresence() {
  for (const el of $$('[data-pres]')) { const uid = Number(el.dataset.pres); el.classList.toggle('on', isOnlineUser(uid)); el.title = presenceText(uid); }
  for (const el of $$('[data-pres-text]')) {
    const uid = Number(el.dataset.presText);
    el.innerHTML = isOnlineUser(uid) ? '<span class="pres on inline"></span> Online' : esc(presenceText(uid));
  }
  for (const el of $$('[data-pres-group]')) {
    const ids = el.dataset.presGroup.split(',').filter(Boolean).map(Number), names = JSON.parse(el.dataset.names || '{}');
    const on = ids.filter(isOnlineUser);
    el.innerHTML = on.length ? `<span class="pres on inline"></span> ${on.length} online: ${on.map((i) => esc(names[i] || '')).join(', ')}` : 'Nobody else online right now';
  }
}
// keep "last seen 5 min ago" up to date
setInterval(drawPresence, 60000);
async function refreshChatBadge() {
  if (!ME || !can('chat')) return;
  try { _chatUnread = (await api.get('/api/chat/unread')).total; } catch { return; }
  drawChatBadges();
}
function drawChatBadges() {
  for (const a of $$('#sidebar a[href="#/messages"], .m-nav a[href="#/m/messages"]')) {
    let b = a.querySelector('.nav-badge');
    if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; a.appendChild(b); }
    b.textContent = _chatUnread > 99 ? '99+' : _chatUnread; b.style.display = _chatUnread ? '' : 'none';
  }
  document.title = (_chatUnread ? `(${_chatUnread}) ` : '') + 'FieldPlan';
}
new MutationObserver(() => { if (ME && $$('#sidebar a[href="#/messages"] .nav-badge, .m-nav a[href="#/m/messages"] .nav-badge').length === 0 && $$('#sidebar a[href="#/messages"], .m-nav a[href="#/m/messages"]').length) drawChatBadges(); }).observe(document.documentElement, { childList: true, subtree: true });
setTimeout(refreshChatBadge, 1500); setInterval(refreshChatBadge, 120000);

function chatSound() {
  try { const ctx = new (window.AudioContext || window.webkitAudioContext)(); const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25); o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.26); } catch {}
}
function notifyMessage(d) {
  const m = d.message, where = d.conversation.kind === 'direct' ? '' : ` in ${d.conversation.name}`;
  const text = m.body || (m.attachment ? '📎 ' + m.attachment.name : '');
  const href = (ME.role === 'mechanic' ? '#/m/messages/' : '#/messages/') + m.conversation_id;
  chatSound();
  if (document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') {
    try { const n = new Notification(`${m.user_name}${where}`, { body: text.slice(0, 140), icon: '/icon-192.png', tag: 'chat-' + m.conversation_id }); n.onclick = () => { window.focus(); go(href); n.close(); }; } catch {}
  }
  const t = document.createElement('div'); t.className = 'toast chat-toast';
  t.innerHTML = `💬 <b>${esc(m.user_name)}</b>${esc(where)}<div class="small">${esc(text.slice(0, 100))}</div>`;
  t.onclick = () => { go(href); t.parentNode && t.parentNode.removeChild(t); };
  $('#toast-root').appendChild(t); setTimeout(() => t.parentNode && t.parentNode.removeChild(t), 6000);
}
// close the live connection on logout
const _chatLogout = logout;
logout = async function () { _es?.close(); _es = null; _chatUnread = 0; document.title = 'FieldPlan'; return _chatLogout(); };

// ---------- conversation list ----------
const convIcon = (c) => (c.everyone ? '📢' : c.kind === 'workorder' ? '🛠' : c.kind === 'group' ? '👥' : '');
function convListHtml(list, activeId, base) {
  return list.map((c) => `<a class="conv ${c.id === activeId ? 'active' : ''}" href="${base}/${c.id}">
    ${c.kind === 'direct' ? `<span class="av-wrap">${avatar(c.name, c.color)}${presDot(c.other_id)}</span>` : `<span class="avatar conv-ico">${convIcon(c)}</span>`}
    <span class="grow" style="min-width:0"><span class="flex"><b class="ell grow">${esc(c.name)}</b><span class="small muted nowrap">${c.last ? chatTime(c.last.created_at) : ''}</span></span>
    <span class="flex"><span class="small muted ell grow">${c.last ? (c.last.user_id === ME.id ? 'You: ' : c.kind === 'direct' ? '' : esc(c.last.user_name.split(' ')[0]) + ': ') + esc(c.last.body || '') : '<i>No messages yet</i>'}</span>${c.unread ? `<span class="unread">${c.unread}</span>` : ''}</span></span></a>`).join('') || '<div class="empty">No conversations yet</div>';
}
function chatTime(s) {
  const d = new Date(s.replace(' ', 'T') + 'Z');
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const y = addDays(today, -1);
  if (d.toDateString() === y.toDateString()) return 'yesterday';
  return d.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit' });
}
async function newConversationDialog(base) {
  const users = (await api.get('/api/chat/users')).sort((a, b) => isOnlineUser(b.id) - isOnlineUser(a.id) || a.name.localeCompare(b.name));
  const ROLE = { admin: 'Administrator', planner: 'Planner', administration: 'Administration', mechanic: 'Mechanic' };
  modal({ title: 'New conversation', wide: true,
    body: `<div class="tabs" id="nct"><a data-k="direct" class="active">Person to person</a>${can('chat.groups') ? '<a data-k="group">Group chat</a>' : ''}</div>
      <div id="ncd"><input id="ncq" placeholder="Search colleague…" style="margin-bottom:8px"><div id="ncl" class="nc-list">${users.map((u) => `<a class="conv" data-uid="${u.id}"><span class="av-wrap">${avatar(u.name, u.color)}${presDot(u.id)}</span><span><b>${esc(u.name)}</b><div class="small muted">${ROLE[u.role] || u.role} · <span data-pres-text="${u.id}">${isOnlineUser(u.id) ? '<span class="pres on inline"></span> Online' : esc(presenceText(u.id))}</span></div></span></a>`).join('')}</div></div>
      <div id="ncg" class="hidden"><label class="f"><span>Group name *</span><input name="name" id="ncn" placeholder="e.g. Planning & mechanics, Sunblind team"></label>
        <div class="small muted" style="margin-bottom:6px">Members</div><div class="nc-list">${users.map((u) => `<label class="check" style="display:flex;margin:5px 0"><input type="checkbox" value="${u.id}"> ${avatar(u.name, u.color)} ${esc(u.name)} <span class="small muted">${ROLE[u.role] || ''}</span></label>`).join('')}</div></div>`,
    onOpen: (m) => {
      $$('#nct a', m).forEach((a) => (a.onclick = () => { $$('#nct a', m).forEach((x) => x.classList.toggle('active', x === a)); $('#ncd', m).classList.toggle('hidden', a.dataset.k !== 'direct'); $('#ncg', m).classList.toggle('hidden', a.dataset.k !== 'group'); $('.mf .btn.primary', m)?.classList.toggle('hidden', a.dataset.k !== 'group'); }));
      $('#ncq', m).oninput = () => { const f = $('#ncq', m).value.toLowerCase(); $$('#ncl .conv', m).forEach((c) => c.classList.toggle('hidden', !c.textContent.toLowerCase().includes(f))); };
      $$('#ncl .conv', m).forEach((a) => (a.onclick = async () => { const r = await api.post('/api/chat/conversations', { kind: 'direct', user_id: Number(a.dataset.uid) }).catch(fail); if (!r) return; $('[data-x]', m).click(); go(`${base}/${r.id}`); }));
      $('.mf .btn.primary', m)?.classList.add('hidden');
    },
    buttons: [{ label: 'Cancel' }, { label: 'Create group', cls: 'primary', onClick: async (c, m) => {
      const r = await api.post('/api/chat/conversations', { kind: 'group', name: $('#ncn', m).value, member_ids: $$('#ncg input[type=checkbox]:checked', m).map((x) => Number(x.value)) });
      c(); go(`${base}/${r.id}`);
    } }] });
}
async function groupSettings(conv, members, after) {
  const users = await api.get('/api/chat/users');
  const mine = conv.created_by === ME.id || ME.role === 'admin';
  modal({ title: conv.name, body: mine
    ? `<label class="f"><span>Group name</span><input name="name" id="gsn" value="${esc(conv.name)}"></label><div class="small muted">Members</div>${users.map((u) => `<label class="check" style="display:flex;margin:5px 0"><input type="checkbox" value="${u.id}" ${members.some((x) => x.user_id === u.id) ? 'checked' : ''}> ${avatar(u.name, u.color)} ${esc(u.name)}</label>`).join('')}`
    : `<p>Members: ${members.map((x) => esc(x.name)).join(', ')}</p>`,
    buttons: [{ label: 'Leave group', cls: 'danger', onClick: async (c) => { if (await confirmBox(`Leave "${conv.name}"?`, 'Leave', 'danger')) { await api.post(`/api/chat/conversations/${conv.id}/leave`); c(); go(ME.role === 'mechanic' ? '#/m/messages' : '#/messages'); } } },
      { label: 'Close' }, ...(mine ? [{ label: 'Save', cls: 'primary', onClick: async (c, m) => { await api.put('/api/chat/conversations/' + conv.id, { name: $('#gsn', m).value, member_ids: $$('input[type=checkbox]:checked', m).map((x) => Number(x.value)) }); c(); after(); } }] : [])] });
}

// ---------- a conversation (used on the messages page, in work orders and in the mechanic app) ----------
async function chatView(el, convId, { onTitle } = {}) {
  if (!Object.keys(_presence).length) await loadPresence();
  let data = await api.get(`/api/chat/conversations/${convId}/messages`);
  let messages = data.messages, replyTo = null, editing = null;
  const conv = data.conversation;
  _openConv = conv.id;
  onTitle?.(conv);
  // online status: the other person, or who of the group is online
  let statusHtml;
  if (conv.kind === 'direct' && conv.other_id) {
    statusHtml = `<div class="chat-status" data-pres-text="${conv.other_id}">${isOnlineUser(conv.other_id) ? '<span class="pres on inline"></span> Online' : esc(presenceText(conv.other_id))}</div>`;
  } else {
    const people = conv.everyone ? await api.get('/api/chat/users').catch(() => []) : data.members.filter((m) => m.user_id !== ME.id).map((m) => ({ id: m.user_id, name: m.name }));
    const names = Object.fromEntries(people.map((p) => [p.id, p.name.split(' ')[0]]));
    statusHtml = `<div class="chat-status" data-pres-group="${people.map((p) => p.id).join(',')}" data-names="${esc(JSON.stringify(names))}"></div>`;
  }
  el.innerHTML = `<div class="chat">${statusHtml}
    <div class="chat-msgs" id="cm">${data.has_more ? '<div style="text-align:center"><button class="btn sm" id="older">Load older messages</button></div>' : ''}<div id="cmList"></div></div>
    <div class="chat-reply hidden" id="crp"></div>
    <form class="chat-compose" id="cf"><label class="btn icon" title="Send photo or file">📎<input type="file" multiple class="hidden" id="cfile"></label>
      <textarea name="body" id="cbody" rows="1" placeholder="Type a message… (Enter = send, Shift+Enter = new line)"></textarea><button class="btn primary" title="Send">➤</button></form></div>`;
  const list = $('#cmList', el), box = $('#cm', el), ta = $('#cbody', el);
  const othersRead = () => Math.max(0, ...data.members.filter((m) => m.user_id !== ME.id).map((m) => m.last_read_id));
  const render = () => {
    let lastDay = '';
    const lastMine = [...messages].reverse().find((m) => m.user_id === ME.id && !m.deleted);
    list.innerHTML = messages.map((m, i) => {
      const day = new Date(m.created_at.replace(' ', 'T') + 'Z').toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
      const sep = day !== lastDay ? `<div class="chat-day">${esc(day)}</div>` : ''; lastDay = day;
      const mine = m.user_id === ME.id, prev = messages[i - 1];
      const showName = !mine && conv.kind !== 'direct' && (!prev || prev.user_id !== m.user_id || sep);
      const att = m.attachment ? (/^image\//.test(m.attachment.mime || '') ? `<img class="chat-img" src="/files/${m.attachment.id}" data-att="${m.attachment.id}" alt="">` : `<a class="chat-file" href="/files/${m.attachment.id}?download=1">${FILE_ICON({ original_name: m.attachment.name })} ${esc(m.attachment.name)} <span class="small muted">${fmt.size(m.attachment.size)}</span></a>`) : '';
      const body = m.deleted ? '<i class="muted">Message deleted</i>' : linkify(m.body || '');
      const seen = conv.kind === 'direct' && mine && lastMine && m.id === lastMine.id && othersRead() >= m.id ? '<div class="chat-seen">✓✓ Read</div>' : '';
      return `${sep}<div class="chat-row ${mine ? 'mine' : ''}" data-id="${m.id}">${!mine && conv.kind !== 'direct' ? (showName ? avatar(m.user_name, m.user_color) : '<span class="avatar-gap"></span>') : ''}
        <div class="chat-bubble">${showName ? `<div class="chat-name" style="color:${esc(m.user_color || 'var(--accent)')}">${esc(m.user_name)}</div>` : ''}
        ${m.reply ? `<div class="chat-quote"><b>${esc(m.reply.user_name || '')}</b> ${esc(m.reply.body)}</div>` : ''}${att}${body ? `<div class="chat-text">${body}</div>` : ''}
        <div class="chat-meta">${m.edited_at && !m.deleted ? 'edited · ' : ''}${chatTime(m.created_at)}</div>
        ${m.deleted ? '' : `<div class="chat-acts"><button data-a="reply" title="Reply">↩</button>${mine && m.body ? '<button data-a="edit" title="Edit">✎</button>' : ''}${mine || ME.role === 'admin' ? '<button data-a="del" title="Delete">🗑</button>' : ''}</div>`}</div></div>${seen}`;
    }).join('') || '<div class="empty">No messages yet — say hello 👋</div>';
    $$('.chat-row', list).forEach((row) => {
      const m = messages.find((x) => x.id == row.dataset.id);
      $$('[data-a]', row).forEach((b) => (b.onclick = async () => {
        if (b.dataset.a === 'reply') { replyTo = m; editing = null; drawReply(); ta.focus(); }
        if (b.dataset.a === 'edit') { editing = m; replyTo = null; ta.value = m.body; drawReply(); ta.focus(); }
        if (b.dataset.a === 'del' && (await confirmBox('Delete this message?', 'Delete', 'danger'))) await api.del('/api/chat/messages/' + m.id).catch(fail);
      }));
    });
    $$('[data-att]', list).forEach((img) => (img.onclick = () => viewFile({ id: img.dataset.att, mime: 'image/jpeg' })));
  };
  const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`)
    .replace(/\b(WB\d{4}-\d{3,})\b/g, '<b>$1</b>').replace(/\n/g, '<br>')
    .replace(new RegExp('@' + ME.name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (x) => `<mark>${x}</mark>`);
  const drawReply = () => {
    const r = $('#crp', el);
    if (!replyTo && !editing) { r.classList.add('hidden'); return; }
    r.classList.remove('hidden');
    r.innerHTML = `<span class="grow">${editing ? '✎ Editing your message' : `↩ Reply to <b>${esc(replyTo.user_name)}</b>: ${esc((replyTo.body || '📎').slice(0, 80))}`}</span><button class="btn sm" id="crx">✕</button>`;
    $('#crx', r).onclick = () => { if (editing) ta.value = ''; replyTo = null; editing = null; drawReply(); };
  };
  const atBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const toBottom = () => { box.scrollTop = box.scrollHeight; };
  const markRead = () => { if (messages.length && document.visibilityState === 'visible' && document.body.contains(el)) api.post(`/api/chat/conversations/${conv.id}/read`, { last_id: messages[messages.length - 1].id }).then(refreshChatBadge).catch(() => {}); };
  render(); toBottom(); markRead(); drawPresence();
  // images load later and change the height
  list.addEventListener('load', (e) => { if (e.target.tagName === 'IMG' && atBottom()) toBottom(); }, true);
  setTimeout(toBottom, 300);

  const send = async () => {
    const body = ta.value.trim();
    if (!body) return;
    try {
      if (editing) { await api.put('/api/chat/messages/' + editing.id, { body }); editing = null; }
      else { await api.post(`/api/chat/conversations/${conv.id}/messages`, { body, reply_to: replyTo?.id }); replyTo = null; }
      ta.value = ''; ta.style.height = ''; drawReply();
    } catch (e) { fail(e); }
  };
  const sendFiles = async (files) => {
    if (!files.length) return;
    const fd = new FormData();
    for (const f of files) fd.append('files', typeof compressImage === 'function' ? await compressImage(f) : f);
    if (ta.value.trim() && !editing) fd.append('body', ta.value.trim());
    if (replyTo) fd.append('reply_to', replyTo.id);
    toast('Sending…');
    try { await api('POST', `/api/chat/conversations/${conv.id}/files`, fd); ta.value = ''; replyTo = null; drawReply(); } catch (e) { fail(e); }
  };
  $('#cf', el).onsubmit = (e) => { e.preventDefault(); send(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window && window.innerWidth < 800)) { e.preventDefault(); send(); } if (e.key === 'Escape') { replyTo = null; editing = null; drawReply(); } };
  ta.oninput = () => { ta.style.height = ''; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
  ta.onpaste = (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); sendFiles(files); } };
  $('#cfile', el).onchange = (e) => sendFiles([...e.target.files]);
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('chat-drop'); };
  el.ondragleave = () => el.classList.remove('chat-drop');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('chat-drop'); sendFiles([...e.dataTransfer.files]); };
  if ($('#older', el)) $('#older', el).onclick = async () => {
    const h = box.scrollHeight;
    const more = await api.get(`/api/chat/conversations/${conv.id}/messages?before=${messages[0].id}`);
    messages = [...more.messages, ...messages]; render();
    if (!more.has_more) $('#older', el)?.parentNode.remove();
    box.scrollTop = box.scrollHeight - h;
  };
  // live updates
  const onEvent = (ev) => {
    const d = ev.detail;
    if (!document.body.contains(el)) { chatBus.removeEventListener('chat', onEvent); if (_openConv === conv.id) _openConv = null; return; }
    if (d.type === 'message' && d.message.conversation_id === conv.id) {
      if (messages.some((m) => m.id === d.message.id)) return;
      const stick = atBottom() || d.message.user_id === ME.id;
      messages.push(d.message); render(); if (stick) toBottom();
      markRead();
    }
    if (d.type === 'update' && d.message.conversation_id === conv.id) { const i = messages.findIndex((m) => m.id === d.message.id); if (i >= 0) { messages[i] = d.message; render(); } }
    if (d.type === 'read' && d.conversation_id === conv.id) { const mm = data.members.find((m) => m.user_id === d.user_id); if (mm) { mm.last_read_id = d.last_read_id; render(); } }
  };
  chatBus.addEventListener('chat', onEvent);
  const onVis = () => { if (document.visibilityState === 'visible') markRead(); };
  document.addEventListener('visibilitychange', onVis);
  onCleanup(() => { chatBus.removeEventListener('chat', onEvent); document.removeEventListener('visibilitychange', onVis); _openConv = null; });
  if (!('ontouchstart' in window)) ta.focus();
  return { conv, members: data.members, reload: async () => { data = await api.get(`/api/chat/conversations/${convId}/messages`); messages = data.messages; render(); } };
}

// ---------- office page ----------
route(/^#\/messages(?:\/(\d+))?$/, async (id) => {
  const el = page('Messages', `<button class="btn primary" id="newConv">+ New conversation</button>${'Notification' in window && Notification.permission === 'default' ? '<button class="btn" id="notif">🔔 Enable notifications</button>' : ''}`);
  el.innerHTML = `<div class="chat-wrap"><div class="panel flush chat-side"><input id="cq" placeholder="Search…" style="margin:8px;width:calc(100% - 16px)"><div id="cl"></div></div><div class="panel flush chat-main" id="cmain"></div></div>`;
  let convs = [];
  const drawList = () => { const f = ($('#cq')?.value || '').toLowerCase(); $('#cl').innerHTML = convListHtml(convs.filter((c) => !f || c.name.toLowerCase().includes(f)), Number(id), '#/messages'); };
  const loadList = async () => { convs = await api.get('/api/chat/conversations'); if ($('#cl')) drawList(); };
  await loadList();
  $('#cq').oninput = drawList;
  if (!id && convs.length) return go('#/messages/' + convs[0].id);
  if (id) {
    const head = document.createElement('div'); head.className = 'chat-head'; $('#cmain').appendChild(head);
    const body = document.createElement('div'); body.className = 'chat-body'; $('#cmain').appendChild(body);
    const v = await chatView(body, Number(id), { onTitle: (c) => {
      head.innerHTML = `<b class="grow">${convIcon(c)} ${esc(c.name)}</b>${c.workorder_id ? `<a class="btn sm" href="#/workorders/${c.workorder_id}">Open work order</a>` : ''}${c.kind === 'group' && !c.everyone ? '<button class="btn sm" id="gset">Members…</button>' : ''}`;
    } });
    if ($('#gset')) $('#gset').onclick = () => groupSettings(v.conv, v.members, () => router());
    drawList();
  } else $('#cmain').innerHTML = '<div class="empty">Start a conversation with a colleague or a group.</div>';
  $('#newConv').onclick = () => newConversationDialog('#/messages');
  if ($('#notif')) $('#notif').onclick = async () => { await Notification.requestPermission(); $('#notif')?.remove(); };
  const onEvent = () => loadList();
  chatBus.addEventListener('chat', onEvent);
  onCleanup(() => chatBus.removeEventListener('chat', onEvent));
});

// ---------- mechanic app ----------
route(/^#\/m\/messages$/, async () => {
  const b = mPage('Messages');
  b.innerHTML = `<div class="m-body"><button class="btn primary" id="newConv" style="width:100%;justify-content:center;margin-bottom:10px">+ New message</button><div class="m-card flush" id="cl"></div></div>`;
  const load = async () => { const convs = await api.get('/api/chat/conversations'); if ($('#cl')) $('#cl').innerHTML = convListHtml(convs, null, '#/m/messages'); };
  await load();
  $('#newConv').onclick = () => newConversationDialog('#/m/messages');
  const onEvent = () => load();
  chatBus.addEventListener('chat', onEvent);
  onCleanup(() => chatBus.removeEventListener('chat', onEvent));
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
});
route(/^#\/m\/messages\/(\d+)$/, async (id) => {
  const b = mPage('Messages', '#/m/messages');
  b.innerHTML = '<div class="m-chat" id="mc"></div>';
  await chatView($('#mc'), Number(id), { onTitle: (c) => { $('#mTitle').textContent = `${convIcon(c)} ${c.name}`; } });
});
