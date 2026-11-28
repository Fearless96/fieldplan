// Runtime helpers: lets the same code run from source (node server.js) or as a packaged
// single executable (FieldPlan.exe), where the web files are embedded inside the executable.
const path = require('path');

let sea = null;
try { sea = require('node:sea'); } catch {}
const isPackaged = !!(sea && sea.isSea && sea.isSea());

// Folder where data (database, uploads) lives: next to the .exe when packaged, the project folder otherwise
const appDir = isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function getAsset(rel) {
  if (!isPackaged) return null;
  try { return Buffer.from(sea.getAsset('public/' + rel)); } catch { return null; }
}

// Express middleware that serves the embedded web files
function embeddedStatic(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const rel = decodeURIComponent(req.path).replace(/^\/+/, '') || 'index.html';
  if (rel.includes('..')) return next();
  const buf = getAsset(rel);
  if (!buf) return next();
  res.setHeader('Content-Type', TYPES[path.extname(rel)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(req.method === 'HEAD' ? undefined : buf);
}

module.exports = { isPackaged, appDir, getAsset, embeddedStatic };
