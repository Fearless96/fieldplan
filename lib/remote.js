// Remote access for mechanics outside the office network, via Cloudflare Tunnel (cloudflared).
// No port forwarding or router configuration needed; traffic is encrypted (HTTPS).
//  - mode 'tunnel': permanent address (e.g. https://planning.yourcompany.nl) using a tunnel token from the free Cloudflare dashboard
//  - mode 'quick':  instant temporary https://xxxx.trycloudflare.com address for testing (changes on every restart)
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const QRCode = require('qrcode');

let ctx, proc = null, stopping = false, restartTimer = null, backoff = 2000;
const state = { running: false, connected: false, quick_url: null, error: null, log: [], downloading: false };
const addLog = (l) => { state.log.push(new Date().toISOString().slice(11, 19) + ' ' + l); if (state.log.length > 60) state.log.shift(); };

const binDir = () => path.join(ctx.DATA_DIR, 'bin');
const binName = () => (process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
const binUrl = () => {
  const base = 'https://github.com/cloudflare/cloudflared/releases/latest/download/';
  if (process.platform === 'win32') return base + (process.arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe');
  if (process.platform === 'linux') return base + (process.arch === 'arm64' ? 'cloudflared-linux-arm64' : 'cloudflared-linux-amd64');
  return null;
};

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'FieldPlan' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 8) { res.resume(); return download(res.headers.location, dest, redirects + 1).then(resolve, reject); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('Download failed: HTTP ' + res.statusCode)); }
      const out = fs.createWriteStream(dest + '.part');
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(dest + '.part', dest); resolve(); }));
      out.on('error', reject);
    }).on('error', reject);
  });
}

async function ensureBinary() {
  // a cloudflared shipped next to the app (installer) is preferred
  const bundled = process.env.FIELDPLAN_CLOUDFLARED;
  if (bundled && fs.existsSync(bundled)) return bundled;
  const f = path.join(binDir(), binName());
  if (fs.existsSync(f)) return f;
  const url = binUrl();
  if (!url) throw new Error('Remote access is not supported on this operating system');
  fs.mkdirSync(binDir(), { recursive: true });
  state.downloading = true; addLog('Downloading Cloudflare connector…');
  try { await download(url, f); } finally { state.downloading = false; }
  if (process.platform !== 'win32') fs.chmodSync(f, 0o755);
  addLog('Connector downloaded');
  return f;
}

async function start() {
  stop(); stopping = false;
  const st = ctx.getSettings();
  const mode = st.remote_mode;
  if (mode !== 'tunnel' && mode !== 'quick') return;
  if (mode === 'tunnel' && !st.remote_token) { state.error = 'Enter the tunnel token first'; return; }
  let bin;
  try { bin = await ensureBinary(); } catch (e) { state.error = e.message; addLog(e.message); scheduleRestart(); return; }
  const args = mode === 'tunnel'
    ? ['tunnel', '--no-autoupdate', 'run', '--token', st.remote_token.trim()]
    : ['tunnel', '--no-autoupdate', '--url', `http://localhost:${ctx.PORT()}`];
  state.error = null; state.connected = false; state.quick_url = null;
  addLog(mode === 'tunnel' ? 'Starting permanent tunnel…' : 'Starting temporary test address…');
  proc = spawn(bin, args, { windowsHide: true });
  state.running = true;
  const onData = (buf) => {
    for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
      const clean = line.replace(/--token\s+\S+/g, '--token ***');
      const m = clean.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { state.quick_url = m[0]; state.connected = true; addLog('Temporary address: ' + m[0]); }
      if (/Registered tunnel connection|Connection [0-9a-f-]+ registered/i.test(clean)) { if (!state.connected) addLog('Connected to Cloudflare'); state.connected = true; backoff = 2000; }
      if (/ERR|error/i.test(clean) && !/Retrying|context canceled/i.test(clean)) { state.error = clean.slice(0, 300); addLog(clean.slice(0, 200)); }
    }
  };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('exit', (code) => { state.running = false; state.connected = false; proc = null; if (!stopping) { addLog('Connector stopped (code ' + code + '), restarting…'); scheduleRestart(); } });
  proc.on('error', (e) => { state.error = e.message; addLog(e.message); });
}
function scheduleRestart() { clearTimeout(restartTimer); restartTimer = setTimeout(() => start().catch(() => {}), backoff); backoff = Math.min(backoff * 2, 120000); }
function stop() { stopping = true; clearTimeout(restartTimer); if (proc) { try { proc.kill(); } catch {} proc = null; } state.running = false; state.connected = false; }

function publicUrl() {
  const st = ctx.getSettings();
  if (st.remote_mode === 'quick') return state.quick_url;
  if (st.remote_mode === 'tunnel') return (st.public_url || '').trim() || null;
  return null;
}

function register(app, c) {
  ctx = c;
  const { role, wrap, getSettings } = c;
  app.get('/api/remote', role('admin'), wrap(async (req, res) => {
    const st = getSettings();
    const url = publicUrl();
    res.json({ mode: st.remote_mode || 'off', has_token: !!st.remote_token, public_url: st.public_url || '', active_url: url, ...state, qr: url ? await QRCode.toDataURL(url, { margin: 1, width: 240 }) : null });
  }));
  app.put('/api/remote', role('admin'), wrap(async (req, res) => {
    const set = c.db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    if (req.body.mode !== undefined) set.run('remote_mode', ['off', 'tunnel', 'quick'].includes(req.body.mode) ? req.body.mode : 'off');
    if (req.body.token) set.run('remote_token', String(req.body.token).trim().replace(/^.*--token\s+/, '').replace(/^cloudflared(\.exe)?\s+service\s+install\s+/, ''));
    if (req.body.public_url !== undefined) { let u = String(req.body.public_url).trim(); if (u && !/^https?:\/\//.test(u)) u = 'https://' + u; set.run('public_url', u.replace(/\/+$/, '')); }
    state.log = []; backoff = 2000;
    if (getSettings().remote_mode === 'off') stop(); else start().catch(() => {});
    res.json({ ok: true });
  }));
  // address shown to everyone who is logged in (e.g. mechanics' "share link" / office info)
  app.get('/api/remote/url', (req, res) => res.json({ url: publicUrl() }));
  setTimeout(() => start().catch(() => {}), 3000);
  process.on('exit', stop);
}

module.exports = { register, stop };
