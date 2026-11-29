// Real PDF files for email attachments. On the main computer the desktop app renders the print view
// with Chromium (printToPDF) and hands the PDF back to the server. Without the desktop app (plain
// "node server.js") this is not available and the caller falls back to an HTML attachment.
const crypto = require('crypto');

const pending = new Map();
const tokens = new Map(); // one-time access tokens for the hidden render window
let seq = 0;

if (process.parentPort) {
  process.parentPort.on('message', (e) => {
    const m = e && e.data;
    if (!m || m.type !== 'pdf-result' || !pending.has(m.id)) return;
    const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(Buffer.from(m.data, 'base64'));
  });
}

function newToken() {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.set(t, Date.now() + 2 * 60e3);
  return t;
}
function tokenValid(t) {
  if (!t || !tokens.has(t)) return false;
  if (tokens.get(t) < Date.now()) { tokens.delete(t); return false; }
  return true;
}
const available = () => !!process.parentPort && process.env.FIELDPLAN_PDF !== '0';

function toPdf(urlPath) {
  if (!available()) return Promise.resolve(null);
  const id = ++seq; const token = newToken();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); tokens.delete(token); reject(new Error('PDF timeout')); }, 45000);
    pending.set(id, { resolve: (b) => { tokens.delete(token); resolve(b); }, reject: (e) => { tokens.delete(token); reject(e); }, timer });
    process.parentPort.postMessage({ type: 'pdf', id, path: urlPath, token });
  });
}

module.exports = { toPdf, available, newToken, tokenValid };
