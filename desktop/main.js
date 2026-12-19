// FieldPlan desktop app (Windows). Two modes, chosen in the first-run setup:
//  - "server":      the main office computer. Runs the FieldPlan server (database, files, backups, remote access)
//                   and is reachable for workstations and mechanics' phones.
//  - "workstation": other office computers. Connect to the main computer on the network.
// Any number of windows can be open, each optionally signed in as a different user (separate sessions).
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, utilityProcess, shell, nativeImage, Notification, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');

// allows a separate profile (used for testing several instances on one machine)
if (process.env.FIELDPLAN_USERDATA) app.setPath('userData', process.env.FIELDPLAN_USERDATA);
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'public', 'icon-256.png');
const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const INTERNAL_TOKEN = crypto.randomBytes(24).toString('hex');
const startHidden = process.argv.includes('--hidden');

let config = loadConfig();
let serverProc = null, serverReady = false, quitting = false, tray = null, setupWin = null;
let partitionCounter = Date.now();
const windows = new Set();

function loadConfig() { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; } }
function saveConfig() { fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true }); fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2)); }
function log(...a) { try { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.appendFileSync(path.join(LOG_DIR, 'desktop.log'), `[${new Date().toISOString()}] ${a.join(' ')}\n`); } catch {} }
const defaultDataDir = () => (process.platform === 'win32' && process.env.PROGRAMDATA ? path.join(process.env.PROGRAMDATA, 'FieldPlan', 'data') : path.join(app.getPath('userData'), 'data'));
const serverUrl = () => (config.mode === 'server' ? `http://localhost:${config.port || 3000}` : String(config.serverUrl || '').replace(/\/+$/, ''));

// ---------------- single instance ----------------
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (setupWin) return setupWin.focus(); const w = [...windows][0]; if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } else openWindow(); });

// ---------------- server (main computer) ----------------
function getJson(url, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject);
  });
}
function postJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const u = new URL(url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers }, timeout: 120000 }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => (res.statusCode < 300 ? resolve(d) : reject(new Error('HTTP ' + res.statusCode))));
    });
    req.on('error', reject); req.end(data);
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const dataDir = config.dataDir || defaultDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    const cloudflared = path.join(process.resourcesPath || '', 'bin', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
    const env = {
      ...process.env, PORT: String(config.port || 3000), DATA_DIR: dataDir, FIELDPLAN_SUPERVISED: '1', FIELDPLAN_INTERNAL_TOKEN: INTERNAL_TOKEN,
      FIELDPLAN_VERSION: app.getVersion(), FIELDPLAN_CLOUDFLARED: fs.existsSync(cloudflared) ? cloudflared : '',
      FIELDPLAN_INITIAL_SETTINGS: JSON.stringify(config.initialSettings || {}), FIELDPLAN_DEMO: config.demo ? '1' : '0'
    };
    serverReady = false;
    let settled = false;
    serverProc = utilityProcess.fork(path.join(ROOT, 'server.js'), ['--no-browser'], { env, stdio: 'pipe', serviceName: 'FieldPlan server' });
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const out = fs.createWriteStream(path.join(LOG_DIR, 'server.log'), { flags: 'a' });
    serverProc.stdout?.pipe(out); serverProc.stderr?.pipe(out);
    serverProc.on('message', (m) => {
      if (m && m.type === 'ready') { serverReady = true; if (!settled) { settled = true; resolve(); } }
      if (m && m.type === 'pdf') makePdf(m);
    });
    serverProc.on('exit', (code) => {
      log('server exited with code', code);
      serverReady = false; serverProc = null;
      if (!settled) { settled = true; return reject(new Error(code === 1 ? `FieldPlan could not start on port ${config.port || 3000}. Another program may be using it.` : 'The FieldPlan server stopped (code ' + code + ')')); }
      if (quitting) return;
      // 75 = restart requested (e.g. after restoring a backup); otherwise restart after a crash
      setTimeout(() => startServer().then(() => { for (const w of windows) w.reload(); }).catch((e) => dialog.showErrorBox('FieldPlan', e.message)), code === 75 ? 300 : 2000);
    });
    setTimeout(() => { if (!settled) { settled = true; reject(new Error('The FieldPlan server did not start in time. See the log in ' + LOG_DIR)); } }, 45000);
  });
}
// Email attachments as real PDF: render the print view in a hidden window and hand the PDF back to the server
async function makePdf(m) {
  let w = null;
  const reply = (x) => { try { serverProc && serverProc.postMessage({ type: 'pdf-result', id: m.id, ...x }); } catch (e) { log('pdf reply', e.message); } };
  try {
    const part = 'fieldplan-pdf';
    await session.fromPartition(part).cookies.set({ url: serverUrl(), name: 'fp_ptk', value: m.token, httpOnly: true });
    w = new BrowserWindow({ show: false, width: 1000, height: 1400, webPreferences: { partition: part, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true } });
    await w.loadURL(serverUrl() + m.path);
    await new Promise((r) => setTimeout(r, 500)); // let images (logo, photos) finish
    const pdf = await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    reply({ data: Buffer.from(pdf).toString('base64') });
  } catch (e) { reply({ error: String(e && e.message || e) }); }
  finally { if (w && !w.isDestroyed()) w.destroy(); }
}
function stopServer() { return new Promise((resolve) => { if (!serverProc) return resolve(); serverProc.once('exit', () => resolve()); serverProc.kill(); setTimeout(resolve, 5000); }); }

// ---------------- windows ----------------
function openWindow({ newUser = false } = {}) {
  const partition = newUser ? `persist:user-${partitionCounter++}` : 'persist:main';
  const w = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600, show: false, icon: ICON, title: 'FieldPlan', backgroundColor: '#eef2f6', fullscreen: true,
    autoHideMenuBar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), partition, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true }
  });
  windows.add(w);
  w.on('closed', () => windows.delete(w));
  // webmail embedded in the Email page (<webview>): force the shared signed-in partition and no Node access
  w.webContents.on('will-attach-webview', (e, webPreferences, params) => {
    delete webPreferences.preload; webPreferences.nodeIntegration = false; webPreferences.contextIsolation = true;
    params.partition = 'persist:webapps';
  });
  // back from the taskbar after "Minimize": return to full screen
  w.on('restore', () => { if (w.__restoreFullScreen) { w.__restoreFullScreen = false; setTimeout(() => { if (!w.isDestroyed()) w.setFullScreen(true); }, 50); } });
  w.on('focus', () => { if (w.__restoreFullScreen && !w.isMinimized()) { w.__restoreFullScreen = false; w.setFullScreen(true); } });
  w.once('ready-to-show', () => { w.show(); w.setFullScreen(true); if (updateState.status === 'available' || updateState.status === 'downloaded') w.webContents.send('update-state', updateState); });
  w.on('close', (e) => {
    // On the main computer the server keeps running in the tray when the last window closes
    if (!quitting && config.mode === 'server' && windows.size === 1) {
      e.preventDefault(); w.hide();
      if (!config.trayHintShown && Notification.isSupported()) { new Notification({ title: 'FieldPlan keeps running', body: 'FieldPlan stays active in the background (system tray) so mechanics and other computers can keep working.' }).show(); config.trayHintShown = true; saveConfig(); }
    }
  });
  // print views / files open in their own app window; everything else in the normal browser.
  // The Google/Microsoft e-mail sign-in opens in its own window on the SAME session partition,
  // so the account you are already signed in to in FieldPlan is reused (no password re-entry).
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverUrl())) {
      const isOauth = url.includes('/api/mail/oauth/');
      return { action: 'allow', overrideBrowserWindowOptions: { width: isOauth ? 520 : 1000, height: isOauth ? 700 : 900, icon: ICON, autoHideMenuBar: true, title: isOauth ? 'Sign in to your email' : 'FieldPlan', webPreferences: { partition, contextIsolation: true, sandbox: true } } };
    }
    shell.openExternal(url); return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(serverUrl())) { e.preventDefault(); shell.openExternal(url); } });
  w.webContents.on('did-fail-load', (e, code, desc, url) => { if (code !== -3) showOffline(w, desc); });
  w.loadURL(serverUrl() + '/');
  return w;
}
function showOffline(w, reason) {
  const html = `<!doctype html><meta charset="utf-8"><body style="font-family:Segoe UI,sans-serif;background:#eef2f6;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
    <div style="background:#fff;padding:30px;border-radius:10px;max-width:520px;box-shadow:0 4px 20px rgba(0,0,0,.1)"><h2 style="margin-top:0;color:#1d3b5a">Cannot reach FieldPlan</h2>
    <p>${config.mode === 'server' ? 'The FieldPlan server on this computer is not responding.' : `The main computer (<b>${serverUrl()}</b>) cannot be reached. Check that it is switched on, FieldPlan is running on it, and this computer is connected to the office network.`}</p>
    <p style="color:#888;font-size:12px">${String(reason || '').replace(/</g, '&lt;')}</p>
    <button onclick="location.href='${serverUrl()}/'" style="padding:10px 18px;background:#2f7fc1;color:#fff;border:0;border-radius:5px;font-size:14px;cursor:pointer">Try again</button>
    <button onclick="window.fieldplanDesktop && window.fieldplanDesktop.openSetup()" style="padding:10px 18px;margin-left:8px;border:1px solid #ccc;background:#fff;border-radius:5px;font-size:14px;cursor:pointer">Change connection…</button></div></body>`;
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
}

function openSetup() {
  if (setupWin) return setupWin.focus();
  setupWin = new BrowserWindow({ width: 760, height: 720, resizable: true, icon: ICON, title: 'FieldPlan setup', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true } });
  setupWin.on('closed', () => { setupWin = null; if (!config.mode) app.quit(); });
  setupWin.loadFile(path.join(__dirname, 'setup.html'));
}

// ---------------- menu & tray ----------------
function buildMenu() {
  const template = [
    { label: 'FieldPlan', submenu: [
      { label: 'New window', accelerator: 'CmdOrCtrl+N', click: () => openWindow() },
      { label: 'New window — sign in as another user', accelerator: 'CmdOrCtrl+Shift+N', click: () => openWindow({ newUser: true }) },
      { type: 'separator' },
      { label: 'Check for updates…', click: () => checkForUpdates(true) },
      { label: 'Connection & setup of this computer…', click: openSetup },
      ...(config.mode === 'server' ? [{ label: 'Open data folder', click: () => shell.openPath(config.dataDir || defaultDataDir()) }] : []),
      { label: 'Open log folder', click: () => shell.openPath(LOG_DIR) },
      { type: 'separator' },
      { label: `About FieldPlan ${app.getVersion()}`, click: () => dialog.showMessageBox({ type: 'info', title: 'FieldPlan', message: `FieldPlan ${app.getVersion()}`, detail: `Mode: ${config.mode === 'server' ? 'main computer (server)' : 'workstation'}\nServer: ${serverUrl()}\n${config.mode === 'server' ? 'Data: ' + (config.dataDir || defaultDataDir()) : ''}` }) },
      { label: 'Quit FieldPlan', accelerator: 'CmdOrCtrl+Q', click: confirmQuit }
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools', visible: false }] },
    { label: 'Help', submenu: [{ label: 'Mechanics: open on phone (remote access)…', click: () => { const w = [...windows][0] || openWindow(); w.show(); w.webContents.executeJavaScript("location.hash='#/remote'"); } }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
async function confirmQuit() {
  if (config.mode === 'server') {
    const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Keep running', 'Quit anyway'], defaultId: 0, cancelId: 0, title: 'Quit FieldPlan?', message: 'Quit FieldPlan on the main computer?', detail: 'While FieldPlan is closed on this computer, mechanics and other workstations cannot use it. Tip: just close the window — FieldPlan keeps running in the background.' });
    if (r.response !== 1) return;
  }
  quitting = true; app.quit();
}
function buildTray() {
  if (tray || config.mode !== 'server') return;
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('FieldPlan — running');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open FieldPlan', click: () => { const w = [...windows][0]; if (w) { w.show(); w.focus(); } else openWindow(); } },
    { label: 'New window — another user', click: () => openWindow({ newUser: true }) },
    { type: 'separator' },
    { label: serverReady ? `● Server running (port ${config.port || 3000})` : '○ Server starting…', enabled: false },
    { label: 'Check for updates…', click: () => checkForUpdates(true) },
    { type: 'separator' },
    { label: 'Quit FieldPlan', click: confirmQuit }
  ]);
  tray.setContextMenu(menu());
  tray.on('click', () => { const w = [...windows][0]; if (w) { w.show(); w.focus(); } else openWindow(); });
  setInterval(() => tray && tray.setContextMenu(menu()), 15000);
}

// ---------------- updates (the user chooses when to install) ----------------
let autoUpdater = null;
let updateRepo = null; // { owner, repo } of the GitHub update source
const updateState = { status: 'idle', version: null, notes: null, percent: 0, error: null, current: app.getVersion() };
function broadcastUpdate() { for (const w of windows) w.webContents.send('update-state', updateState); }
async function configureUpdater() {
  try { autoUpdater = require('electron-updater').autoUpdater; } catch { return; }
  if (process.env.FIELDPLAN_DEV_UPDATES) autoUpdater.forceDevUpdateConfig = true; // testing only
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: (m) => log('[update]', m), warn: (m) => log('[update]', m), error: (m) => log('[update]', m), debug: () => {} };
  // The update source can be changed centrally in FieldPlan → Settings (stored on the main computer)
  try {
    const v = await getJson(serverUrl() + '/api/version');
    const src = String(v.update_source || '').trim();
    const gh = src.match(/^(?:https?:\/\/github\.com\/|github:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
    if (/^https?:\/\//.test(src) && !/github\.com/.test(src)) autoUpdater.setFeedURL({ provider: 'generic', url: src });
    else if (gh) { autoUpdater.setFeedURL({ provider: 'github', owner: gh[1], repo: gh[2] }); updateRepo = { owner: gh[1], repo: gh[2] }; }
  } catch {}
  autoUpdater.on('update-available', (i) => {
    if (config.skipVersion === i.version) return;
    if (config.holdUpdatesAt) { Object.assign(updateState, { status: 'held', version: i.version, held: config.holdUpdatesAt, error: null }); broadcastUpdate(); return; }
    Object.assign(updateState, { status: 'available', version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes : Array.isArray(i.releaseNotes) ? i.releaseNotes.map((n) => n.note).join('\n') : '', error: null });
    broadcastUpdate();
    if (![...windows].some((w) => w.isVisible()) && tray) tray.displayBalloon?.({ title: 'FieldPlan update available', content: `Version ${i.version} is ready to install. Open FieldPlan to install it.` });
  });
  autoUpdater.on('update-not-available', () => { if (updateState.status === 'checking') { updateState.status = 'latest'; broadcastUpdate(); } });
  autoUpdater.on('download-progress', (p) => { updateState.status = 'downloading'; updateState.percent = Math.round(p.percent); broadcastUpdate(); });
  autoUpdater.on('update-downloaded', () => { updateState.status = 'downloaded'; broadcastUpdate(); installDownloaded(); });
  // "nothing published yet" (404 / missing latest.yml) is not an error for the user: there is simply no newer version
  autoUpdater.on('error', (e) => {
    log('update error', e?.message);
    if (noUpdateYet(e)) { if (updateState.status === 'checking') { updateState.status = 'latest'; broadcastUpdate(); } return; }
    if (['checking', 'downloading'].includes(updateState.status)) { updateState.status = 'error'; updateState.error = 'Could not get the update: ' + (e?.message || '').split('\n')[0]; broadcastUpdate(); }
  });
  setTimeout(() => checkForUpdates(false), process.env.FIELDPLAN_DEV_UPDATES ? 2000 : 15000);
  setInterval(() => checkForUpdates(false), 12 * 3600e3); // every 12 hours
}
const noUpdateYet = (e) => /\b404\b|Cannot find latest|No published versions|Unable to find latest version|latest\.yml/i.test(String(e?.message || e || ''));
async function checkForUpdates(manual) {
  if (!autoUpdater) { if (manual) dialog.showMessageBox({ message: 'Updates are not available in this version.' }); return; }
  if (!app.isPackaged && !process.env.FIELDPLAN_DEV_UPDATES) { if (manual) dialog.showMessageBox({ message: 'Update check only works in the installed app.' }); return; }
  if (manual) { updateState.status = 'checking'; broadcastUpdate(); config.skipVersion = null; saveConfig(); }
  try { await autoUpdater.checkForUpdates(); } catch (e) { log('check failed', e.message); if (manual) { if (noUpdateYet(e)) updateState.status = 'latest'; else { updateState.status = 'error'; updateState.error = e.message.split('\n')[0]; } broadcastUpdate(); } }
}
async function installDownloaded() {
  // On the main computer: back up the data first, then install and restart
  if (config.mode === 'server' && serverReady) {
    updateState.status = 'backup'; broadcastUpdate();
    try { await postJson(serverUrl() + '/internal/backup', { reason: 'pre-update' }, { 'x-internal-token': INTERNAL_TOKEN }); } catch (e) {
      const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Cancel update', 'Install anyway'], defaultId: 0, message: 'The backup before the update failed.', detail: e.message });
      if (r.response !== 1) { updateState.status = 'available'; broadcastUpdate(); return; }
    }
  }
  quitting = true;
  await stopServer();
  autoUpdater.quitAndInstall(false, true);
}

// ---------------- going back to an earlier version (roll-back) ----------------
// Safe by design: (1) a backup is made first, (2) the installer of that version is downloaded from the official
// release and checked against its published SHA-512 checksum, (3) the data is kept (database changes are only ever
// additions, so an older version can work with it) or — if chosen — replaced by a backup from before an update,
// (4) automatic updates are paused at that version until the administrator resumes them.
const semverCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
function repoFromConfig() {
  if (updateRepo) return updateRepo;
  const src = String(process.env.FIELDPLAN_UPDATE_REPO || require('../package.json').fieldplan?.updateSource || '');
  const gh = src.match(/^(?:https?:\/\/github\.com\/|github:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return gh ? { owner: gh[1], repo: gh[2] } : null;
}
async function listReleases() {
  const r = repoFromConfig();
  if (!r) throw new Error('No GitHub update source configured');
  const base = process.env.FIELDPLAN_RELEASES_API || `https://api.github.com/repos/${r.owner}/${r.repo}/releases?per_page=60`;
  const res = await fetch(base, { headers: { 'User-Agent': 'FieldPlan', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('Could not get the list of versions (' + res.status + ')');
  const cur = app.getVersion();
  return (await res.json()).filter((x) => !x.draft && !x.prerelease).map((x) => {
    const version = String(x.tag_name || '').replace(/^v/, '');
    const exe = (x.assets || []).find((a) => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name));
    const yml = (x.assets || []).find((a) => a.name === 'latest.yml');
    return { version, date: x.published_at, notes: x.body || '', installer: exe?.browser_download_url || null, size: exe?.size || 0, checksum_file: yml?.browser_download_url || null, current: version === cur, newer: semverCmp(version, cur) > 0, complete: !!(exe && yml) };
  }).filter((x) => /^\d+\.\d+\.\d+$/.test(x.version)).sort((a, b) => semverCmp(b.version, a.version));
}
async function download(url, file, onProgress) {
  const res = await fetch(url, { headers: { 'User-Agent': 'FieldPlan' }, redirect: 'follow' });
  if (!res.ok) throw new Error('Download failed (' + res.status + ')');
  const total = Number(res.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(file);
  const hash = crypto.createHash('sha512');
  let done = 0;
  for await (const chunk of res.body) { hash.update(chunk); out.write(chunk); done += chunk.length; if (total) onProgress?.(Math.round((done / total) * 100)); }
  await new Promise((r) => out.end(r));
  return hash.digest('base64');
}
function copyRestore(snapshotDir, dataDir) {
  const db = path.join(snapshotDir, 'fieldplan.db');
  if (!fs.existsSync(db)) throw new Error('This backup has no database');
  const target = path.join(dataDir, 'fieldplan.db');
  for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
  fs.copyFileSync(db, target);
  const vk = path.join(snapshotDir, 'vault.key'); if (fs.existsSync(vk)) fs.copyFileSync(vk, path.join(dataDir, 'vault.key'));
  const mirror = path.join(snapshotDir, '..', '..', 'uploads'), up = path.join(dataDir, 'uploads');
  if (fs.existsSync(mirror)) { fs.mkdirSync(up, { recursive: true }); for (const f of fs.readdirSync(mirror)) if (!fs.existsSync(path.join(up, f))) fs.copyFileSync(path.join(mirror, f), path.join(up, f)); }
}
async function rollbackTo({ version, restore = null }) {
  const rel = (await listReleases()).find((x) => x.version === version);
  if (!rel || !rel.complete) throw new Error(`Version ${version} is not available for installation`);
  if (rel.current) throw new Error('This version is already installed');
  const say = (status, extra = {}) => { Object.assign(updateState, { status, version, error: null, ...extra }); broadcastUpdate(); };
  // 1. safety backup of the data as it is now
  if (config.mode === 'server' && serverReady) {
    say('rollback-backup');
    await postJson(serverUrl() + '/internal/backup', { reason: 'pre-rollback' }, { 'x-internal-token': INTERNAL_TOKEN });
  }
  // 2. download + verify the official installer of that version
  say('rollback-download', { percent: 0 });
  const dir = path.join(app.getPath('temp'), 'fieldplan-rollback'); fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, `FieldPlan-Setup-${version}.exe`);
  const yml = await (await fetch(rel.checksum_file, { headers: { 'User-Agent': 'FieldPlan' }, redirect: 'follow' })).text();
  const expected = (yml.match(/^sha512:\s*(\S+)/m) || yml.match(/sha512:\s*(\S+)/) || [])[1];
  if (!expected) throw new Error('The checksum of this version could not be read — nothing was changed');
  const got = await download(rel.installer, exe, (pc) => say('rollback-download', { percent: pc }));
  if (got !== expected) { fs.rmSync(exe, { force: true }); throw new Error('The downloaded installer is damaged or not the official file (checksum mismatch) — nothing was changed'); }
  // 3. pause automatic updates at this version
  config.holdUpdatesAt = version; config.skipVersion = null; saveConfig();
  say('rollback-install');
  log('roll-back to', version, restore ? 'with restore of ' + restore : 'keeping data');
  // 4. stop the server, put back the chosen backup (optional), run the installer and quit
  const dry = !!process.env.FIELDPLAN_ROLLBACK_DRYRUN; // tests: everything except running the installer
  if (!dry) quitting = true;
  if (restore && config.mode === 'server') {
    await stopServer();
    const dataDir = config.dataDir || defaultDataDir();
    const snap = path.join(process.env.BACKUP_DIR || path.join(dataDir, 'backups'), 'snapshots', path.basename(String(restore)));
    copyRestore(snap, dataDir);
  }
  if (dry) return { ok: true, dryRun: true, installer: exe, checksum: got, restored: !!restore };
  await stopServer();
  require('child_process').spawn(exe, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.exit(0), 500);
  return { ok: true };
}
ipcMain.handle('fp:releases', async () => { try { return { ok: true, releases: await listReleases(), held: config.holdUpdatesAt || null, current: app.getVersion() }; } catch (e) { return { ok: false, error: e.message, held: config.holdUpdatesAt || null, current: app.getVersion() }; } });
ipcMain.handle('fp:rollback', async (e, opts) => { try { return await rollbackTo(opts || {}); } catch (err) { Object.assign(updateState, { status: 'error', error: err.message }); broadcastUpdate(); return { ok: false, error: err.message }; } });
ipcMain.handle('fp:resume-updates', async () => { config.holdUpdatesAt = null; saveConfig(); updateState.status = 'idle'; checkForUpdates(true); return true; });

// ---------------- IPC (used by the FieldPlan pages and the setup window) ----------------
ipcMain.handle('fp:info', () => ({ version: app.getVersion(), holdUpdatesAt: config.holdUpdatesAt || null, mode: config.mode || null, serverUrl: serverUrl(), dataDir: config.dataDir || defaultDataDir(), defaultDataDir: defaultDataDir(), port: config.port || 3000, autostart: config.autostart !== false, platform: process.platform, hostname: require('os').hostname() }));
ipcMain.handle('fp:pick-folder', async (e) => { const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('fp:discover', async () => require('../lib/discovery').discover(1800));
ipcMain.handle('fp:test', async (e, url) => { try { const v = await getJson(String(url).replace(/\/+$/, '') + '/api/version', 4000); return v.name === 'FieldPlan' ? { ok: true, version: v.version } : { ok: false, error: 'Not a FieldPlan server' }; } catch (err) { return { ok: false, error: err.message }; } });
ipcMain.handle('fp:save-setup', async (e, c) => {
  const prevMode = config.mode;
  Object.assign(config, { mode: c.mode, serverUrl: c.serverUrl || null, dataDir: c.dataDir || null, port: Number(c.port) || 3000, autostart: c.autostart !== false, demo: !!c.demo, initialSettings: (c.backupDir || c.industry || c.language) ? { ...(config.initialSettings || {}), ...(c.backupDir ? { backup_extra_dir: c.backupDir } : {}), ...(c.industry ? { industry: c.industry } : {}), ...(c.language ? { language: c.language } : {}) } : config.initialSettings });
  saveConfig();
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: config.mode === 'server' && config.autostart, args: ['--hidden'] });
  if (prevMode) { quitting = true; await stopServer(); app.relaunch(); app.exit(0); return true; }
  setupWin?.close(); setupWin = null;
  await boot();
  return true;
});
ipcMain.handle('fp:update-state', () => updateState);
ipcMain.handle('fp:update-check', () => checkForUpdates(true));
ipcMain.handle('fp:update-install', async () => {
  if (!autoUpdater) return;
  if (config.mode === 'server') {
    const r = await dialog.showMessageBox({ type: 'question', buttons: ['Install now', 'Later'], defaultId: 0, cancelId: 1, message: `Install FieldPlan ${updateState.version} now?`, detail: 'A backup is made first. FieldPlan restarts automatically; mechanics and workstations are disconnected for about a minute.' });
    if (r.response !== 0) return;
  }
  updateState.status = 'downloading'; updateState.percent = 0; broadcastUpdate();
  autoUpdater.downloadUpdate().catch((e) => { updateState.status = 'error'; updateState.error = e.message; broadcastUpdate(); });
});
ipcMain.handle('fp:update-skip', () => { config.skipVersion = updateState.version; saveConfig(); updateState.status = 'idle'; broadcastUpdate(); });
ipcMain.handle('fp:new-window', (e, newUser) => { openWindow({ newUser: !!newUser }); });
// Open a website (e.g. your Hotmail/Outlook/Gmail webmail, or another web app) in its own window
// inside FieldPlan. It uses a persistent session, so once you sign in to the site it stays signed in.
const webAppWindows = new Set();
// sign-in pop-ups from the embedded webmail <webview> open as a web window in the same signed-in session
app.on('web-contents-created', (e, contents) => {
  if (contents.getType && contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url: u }) => (/^https?:\/\//i.test(u)
      ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { partition: 'persist:webapps', contextIsolation: true, sandbox: true } } }
      : { action: 'deny' }));
  }
});
ipcMain.handle('fp:open-web', (e, opts) => {
  try {
    const url = String((opts && opts.url) || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Only web addresses (http/https) can be opened.' };
    const title = String((opts && opts.title) || 'FieldPlan');
    // reuse an open window for the same site instead of stacking duplicates
    for (const w of webAppWindows) { if (!w.isDestroyed() && w.__fpWebBase === new URL(url).origin) { w.show(); w.focus(); return { ok: true, reused: true }; } }
    const win = new BrowserWindow({
      width: 1100, height: 820, minWidth: 700, minHeight: 500, icon: ICON, title, autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: 'persist:webapps', contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true }
    });
    win.__fpWebBase = (() => { try { return new URL(url).origin; } catch { return null; } })();
    webAppWindows.add(win);
    win.on('closed', () => webAppWindows.delete(win));
    win.setMenuBarVisibility(false);
    // the site may open its own sign-in pop-ups; keep them web-only and in the same signed-in session
    win.webContents.setWindowOpenHandler(({ url: u }) => (/^https?:\/\//i.test(u)
      ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { partition: 'persist:webapps', contextIsolation: true, sandbox: true } } }
      : { action: 'deny' }));
    win.loadURL(url);
    return { ok: true };
  } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
});
// Minimize to the taskbar; clicking FieldPlan in the taskbar brings it back in full screen
ipcMain.handle('fp:minimize', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  w.__restoreFullScreen = w.isFullScreen() || w.__restoreFullScreen;
  if (w.isFullScreen()) { w.once('leave-full-screen', () => setTimeout(() => w.minimize(), 50)); w.setFullScreen(false); }
  else w.minimize();
});
ipcMain.handle('fp:open-setup', () => openSetup());

// ---------------- start ----------------
async function boot() {
  buildMenu();
  if (config.mode === 'server') {
    buildTray();
    try { await startServer(); } catch (e) { dialog.showErrorBox('FieldPlan could not start', e.message); }
  }
  if (!startHidden || config.mode !== 'server') openWindow();
  configureUpdater();
}
app.whenReady().then(async () => {
  app.setAppUserModelId('nl.fieldplan.app');
  if (!config.mode) openSetup(); else await boot();
});
app.on('window-all-closed', () => { if (config.mode !== 'server' && !setupWin) { quitting = true; app.quit(); } });
app.on('before-quit', () => { quitting = true; if (serverProc) serverProc.kill(); });
