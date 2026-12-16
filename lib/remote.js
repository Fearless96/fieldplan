// Remote access for mechanics outside the office network. No port forwarding or router configuration needed; always HTTPS.
//  - mode 'tailscale': FREE permanent address https://<computer>.<name>.ts.net via Tailscale Funnel (free account, no domain needed)
//  - mode 'tunnel':    permanent address on your own domain via Cloudflare Tunnel (free Cloudflare account + domain)
//  - mode 'quick':     instant temporary https://xxxx.trycloudflare.com address for testing (changes on every restart)
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const QRCode = require('qrcode');

let ctx, proc = null, stopping = false, restartTimer = null, backoff = 2000, watchTimer = null, stableTimer = null;
const state = { running: false, connected: false, quick_url: null, error: null, log: [], downloading: false, connected_since: null, last_connected: null, restarts: 0, last_check: null, last_latency_ms: null };
const addLog = (l) => { state.log.push(new Date().toISOString().slice(11, 19) + ' ' + l); if (state.log.length > 60) state.log.shift(); };
// mark the connection up; once it stays up for a minute, forget the back-off so the next hiccup recovers fast
function markConnected() {
  if (!state.connected) { state.connected = true; state.connected_since = Date.now(); }
  state.last_connected = Date.now();
  clearTimeout(stableTimer); stableTimer = setTimeout(() => { backoff = 2000; }, 60000);
}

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

// ======================= Tailscale Funnel (free permanent address, no domain, no subscription) =======================
// The office computer runs Tailscale (free account). FieldPlan asks it to publish the FieldPlan port on
// https://<computer>.<tailnet>.ts.net — a fixed public address. Mechanics only need a browser.
const { execFile } = require('child_process');
function findTailscale() {
  const cands = [process.env.FIELDPLAN_TAILSCALE];
  if (process.platform === 'win32') cands.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Tailscale', 'tailscale.exe'));
  else if (process.platform === 'darwin') cands.push('/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale');
  else cands.push('/usr/bin/tailscale', '/usr/local/bin/tailscale', '/usr/sbin/tailscale');
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
// run a tailscale command; "funnel" can wait for confirmation, so it is stopped after `ms` and we read what it printed
function ts(bin, args, ms = 20000) {
  return new Promise((resolve) => {
    const p = execFile(bin, args, { timeout: ms, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: String(stdout || '') + String(stderr || ''), stdout: String(stdout || '') }));
    p.on('error', () => {});
  });
}
const loginLink = (txt) => (String(txt).match(/https:\/\/login\.tailscale\.com\/[^\s"']+/) || [])[0] || null;
let tsTimer = null, tsUrl = null;
async function startTailscale() {
  const bin = findTailscale();
  state.running = true; state.connected = false; state.error = null; state.action_url = null; state.action_label = null;
  if (!bin) {
    state.running = false;
    state.error = 'Tailscale is not installed on this computer yet. Install it for free (step 1), sign in, and press "Save & connect" again.';
    state.action_url = 'https://tailscale.com/download'; state.action_label = 'Download Tailscale (free)';
    addLog('Tailscale not found'); return;
  }
  const st = await ts(bin, ['status', '--json'], 15000);
  let j = null; try { j = JSON.parse(st.stdout); } catch {}
  if (!j) { state.running = false; state.error = 'Tailscale is installed but not running. Start Tailscale (icon near the clock) and press "Save & connect" again.'; addLog(st.out.slice(0, 200)); return; }
  if (j.BackendState !== 'Running') {
    state.running = false;
    state.error = 'Sign in to Tailscale on this computer first (icon near the clock → Log in), then press "Save & connect" again.';
    state.action_url = j.AuthURL || null; state.action_label = j.AuthURL ? 'Sign in to Tailscale' : null;
    addLog('Tailscale state: ' + j.BackendState); return;
  }
  const dns = String(j.Self?.DNSName || '').replace(/\.$/, '');
  if (!dns) { state.running = false; state.error = 'Tailscale did not report a name for this computer. Check that MagicDNS is on in the Tailscale admin console.'; return; }
  tsUrl = `https://${dns}`;
  addLog(`Publishing FieldPlan on ${tsUrl} …`);
  let r = await ts(bin, ['funnel', '--bg', '--yes', String(ctx.PORT())], 25000);
  if (/unknown flag|flag provided but not defined/i.test(r.out)) r = await ts(bin, ['funnel', '--bg', String(ctx.PORT())], 25000);
  const link = loginLink(r.out);
  if (r.code !== 0 || /not enabled|needs to be enabled|enable HTTPS|To enable|visit:/i.test(r.out)) {
    state.running = false;
    state.error = link ? 'Tailscale asks for permission once: click the button, choose "Enable", then press "Save & connect" again.' : 'Tailscale could not publish FieldPlan: ' + r.out.trim().split('\n').slice(-2).join(' ').slice(0, 250);
    state.action_url = link; state.action_label = link ? 'Allow (one time)' : null;
    addLog(r.out.trim().slice(0, 300)); return;
  }
  state.connected = true; backoff = 2000;
  addLog('Connected — address: ' + tsUrl);
  // keep an eye on it: if Tailscale was restarted or signed out, re-publish
  clearInterval(tsTimer);
  tsTimer = setInterval(async () => {
    const s = await ts(bin, ['status', '--json'], 15000);
    let k = null; try { k = JSON.parse(s.stdout); } catch {}
    const ok = k && k.BackendState === 'Running';
    if (!ok && state.connected) { state.connected = false; addLog('Tailscale is not connected anymore — retrying'); }
    if (ok && !state.connected) startTailscale().catch(() => {});
  }, 60000);
  tsTimer.unref?.();
}
async function stopTailscale() {
  clearInterval(tsTimer); tsTimer = null;
  const bin = findTailscale();
  if (bin && tsUrl) await ts(bin, ['funnel', '--https=443', 'off'], 15000).catch(() => {});
  tsUrl = null;
}

async function start() {
  stop(); stopping = false;
  const st = ctx.getSettings();
  const mode = st.remote_mode;
  if (mode === 'tailscale') return startTailscale();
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
      if (m) { state.quick_url = m[0]; markConnected(); addLog('Temporary address: ' + m[0]); }
      if (/Registered tunnel connection|Connection [0-9a-f-]+ registered/i.test(clean)) { if (!state.connected) addLog('Connected to Cloudflare'); markConnected(); backoff = 2000; }
      if (/ERR|error/i.test(clean) && !/Retrying|context canceled/i.test(clean)) { state.error = clean.slice(0, 300); addLog(clean.slice(0, 200)); }
    }
  };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('exit', (code) => { state.running = false; state.connected = false; state.connected_since = null; proc = null; if (!stopping) { state.restarts++; addLog('Connector stopped (code ' + code + '), restarting…'); scheduleRestart(); } });
  proc.on('error', (e) => { state.error = e.message; addLog(e.message); });
}
function scheduleRestart() { clearTimeout(restartTimer); restartTimer = setTimeout(() => start().catch(() => {}), backoff); backoff = Math.min(backoff * 2, 120000); }
function stop() { stopping = true; clearTimeout(restartTimer); clearInterval(tsTimer); if (proc) { try { proc.kill(); } catch {} proc = null; } state.running = false; state.connected = false; state.connected_since = null; }

// Watchdog: if the connector is running but has not reported a live connection for a while, force a clean restart.
function startWatchdog() {
  clearInterval(watchTimer);
  watchTimer = setInterval(() => {
    const mode = ctx.getSettings().remote_mode;
    if (!mode || mode === 'off' || mode === 'tailscale' || stopping) return;
    if (proc && state.running && !state.connected) {
      const downFor = Date.now() - (state.last_connected || 0);
      if (!state.last_connected || downFor > 90000) { addLog('Watchdog: no connection for 90s, restarting connector'); try { proc.kill(); } catch {} }
    } else if (!proc && !restartTimer) { addLog('Watchdog: connector not running, starting'); start().catch(() => {}); }
  }, 30000);
  watchTimer.unref?.();
}

// Check the public address actually answers (end-to-end), measuring round-trip time.
function selftest() {
  return new Promise((resolve) => {
    const url = publicUrl();
    if (!url) return resolve({ ok: false, error: 'No public address yet' });
    const t0 = Date.now();
    const req = https.get(url.replace(/\/+$/, '') + '/api/version', { timeout: 12000 }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; if (body.length > 4000) req.destroy(); });
      res.on('end', () => { const ok = res.statusCode === 200 && /FieldPlan/.test(body); state.last_check = Date.now(); state.last_latency_ms = Date.now() - t0; resolve({ ok, status: res.statusCode, latency_ms: state.last_latency_ms, url }); });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'Timed out — the address did not answer within 12 seconds', url }); });
    req.on('error', (e) => resolve({ ok: false, error: e.message, url }));
  });
}

function publicUrl() {
  const st = ctx.getSettings();
  if (st.remote_mode === 'tailscale') return state.connected ? tsUrl : null;
  if (st.remote_mode === 'quick') return state.quick_url;
  if (st.remote_mode === 'tunnel') return (st.public_url || '').trim() || null;
  return null;
}

function register(app, c) {
  ctx = c;
  // manual article (also added on existing installations)
  try {
    if (c.get("SELECT 1 FROM sqlite_master WHERE name='manual_articles'") && !c.get("SELECT 1 FROM manual_articles WHERE title='Remote access for mechanics (free)'"))
      c.insert('manual_articles', { title: 'Remote access for mechanics (free)', category: 'FieldPlan manual', audience: 'office', body: `# Remote access for mechanics — free
With remote access, mechanics use FieldPlan everywhere (4G/5G, a customer's Wi-Fi). It costs nothing.

## Set up (once, about 10 minutes)
1. On the **main computer**, install **Tailscale** from tailscale.com/download (free).
2. Sign in with a free account (Google, Microsoft or GitHub). The free plan is enough.
3. In FieldPlan open **Remote access**, choose **Free permanent address via Tailscale** and press **Save & connect**.
4. If a button **Allow (one time)** appears, click it and choose **Enable**. Then press **Save & connect** again.
5. A fixed address like \`https://office-pc.tail1234.ts.net\` and a QR code appear.

## Mechanics
Mechanics scan the QR code, sign in once and choose **Add to Home Screen**. They need no Tailscale app and no account.

## Good to know
- The main computer must be switched on and FieldPlan running.
- The address stays the same, also after a restart.
- Prefer your own domain name (e.g. planning.yourcompany.nl)? Choose the Cloudflare option instead.` });
  } catch {}
  const { role, wrap, getSettings } = c;
  app.get('/api/remote', role('admin'), wrap(async (req, res) => {
    const st = getSettings();
    const url = publicUrl();
    res.json({ mode: st.remote_mode || 'off', has_token: !!st.remote_token, public_url: st.public_url || '', active_url: url, ...state, qr: url ? await QRCode.toDataURL(url, { margin: 1, width: 240 }) : null });
  }));
  app.put('/api/remote', role('admin'), wrap(async (req, res) => {
    const set = c.db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    const prevMode = getSettings().remote_mode;
    if (req.body.mode !== undefined) set.run('remote_mode', ['off', 'tailscale', 'tunnel', 'quick'].includes(req.body.mode) ? req.body.mode : 'off');
    if (prevMode === 'tailscale' && getSettings().remote_mode !== 'tailscale') await stopTailscale();
    if (req.body.token) set.run('remote_token', String(req.body.token).trim().replace(/^.*--token\s+/, '').replace(/^cloudflared(\.exe)?\s+service\s+install\s+/, ''));
    if (req.body.public_url !== undefined) { let u = String(req.body.public_url).trim(); if (u && !/^https?:\/\//.test(u)) u = 'https://' + u; set.run('public_url', u.replace(/\/+$/, '')); }
    state.log = []; backoff = 2000;
    if (getSettings().remote_mode === 'off') stop(); else start().catch(() => {});
    res.json({ ok: true });
  }));
  // force an immediate reconnect (clears the back-off and restarts the connector)
  app.post('/api/remote/reconnect', role('admin'), wrap(async (req, res) => {
    backoff = 2000; state.log = []; addLog('Manual reconnect requested');
    if (getSettings().remote_mode === 'off') return res.json({ ok: false, error: 'Remote access is off' });
    await start().catch(() => {});
    res.json({ ok: true });
  }));
  // end-to-end check that the public address actually answers
  app.get('/api/remote/selftest', role('admin'), wrap(async (req, res) => res.json(await selftest())));
  // address shown to everyone who is logged in (e.g. mechanics' "share link" / office info)
  app.get('/api/remote/url', (req, res) => res.json({ url: publicUrl() }));
  setTimeout(() => start().catch(() => {}), 3000);
  startWatchdog();
  process.on('exit', stop);
}

module.exports = { register, stop };
