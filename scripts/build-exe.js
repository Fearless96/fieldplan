#!/usr/bin/env node
// Builds dist/FieldPlan.exe (Windows x64) as a Node.js "single executable application":
// the server code is bundled into one file and injected, together with all web files, into the official node.exe.
// Usage:  npm run build:exe            (Windows .exe)
//         node scripts/build-exe.js --host   (executable for the current OS, used for testing)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const DIST = path.join(ROOT, 'dist');
const HOST = process.argv.includes('--host');
const NODE_VERSION = process.version; // the blob must be produced by the same Node version as the target binary
fs.mkdirSync(BUILD, { recursive: true });
fs.mkdirSync(DIST, { recursive: true });

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return download(res.headers.location, dest).then(resolve, reject);
      if (res.statusCode !== 200) return reject(new Error(`Download failed (${res.statusCode}): ${url}`));
      const out = fs.createWriteStream(dest + '.part');
      res.pipe(out);
      out.on('finish', () => { out.close(); fs.renameSync(dest + '.part', dest); resolve(); });
    }).on('error', reject);
  });
}

// Injecting code invalidates Microsoft's signature on node.exe; remove it so Windows treats the file as simply unsigned.
function stripAuthenticode(file) {
  const buf = fs.readFileSync(file);
  const pe = buf.readUInt32LE(0x3c);
  const opt = pe + 24;
  const dirs = opt + (buf.readUInt16LE(opt) === 0x20b ? 112 : 96);
  const secEntry = dirs + 4 * 8;
  const off = buf.readUInt32LE(secEntry), size = buf.readUInt32LE(secEntry + 4);
  if (!off || !size) return;
  buf.writeUInt32LE(0, secEntry); buf.writeUInt32LE(0, secEntry + 4);
  fs.writeFileSync(file, off + size >= buf.length - 8 ? buf.subarray(0, off) : buf);
  console.log('    removed original signature');
}

(async () => {
  console.log('1/4 Bundling server code…');
  require('esbuild').buildSync({
    entryPoints: [path.join(ROOT, 'server.js')], bundle: true, platform: 'node', target: 'node22', format: 'cjs',
    outfile: path.join(BUILD, 'fieldplan.cjs'), logLevel: 'error', legalComments: 'none'
  });

  console.log('2/4 Creating single-executable blob with embedded web files…');
  const assets = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'public'))) assets['public/' + f] = path.join(ROOT, 'public', f);
  const cfg = { main: path.join(BUILD, 'fieldplan.cjs'), output: path.join(BUILD, 'sea-prep.blob'), disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false, assets };
  fs.writeFileSync(path.join(BUILD, 'sea-config.json'), JSON.stringify(cfg, null, 2));
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(BUILD, 'sea-config.json')], { stdio: 'inherit' });

  let base, target;
  if (HOST) {
    base = process.execPath; target = path.join(DIST, process.platform === 'win32' ? 'FieldPlan.exe' : 'fieldplan');
  } else {
    base = path.join(BUILD, `node-${NODE_VERSION}-win-x64.exe`); target = path.join(DIST, 'FieldPlan.exe');
    if (!fs.existsSync(base)) {
      console.log(`3/4 Downloading official Node.js ${NODE_VERSION} for Windows…`);
      await download(`https://nodejs.org/dist/${NODE_VERSION}/win-x64/node.exe`, base);
    } else console.log('3/4 Using cached Node.js for Windows');
  }
  fs.copyFileSync(base, target);
  if (!HOST || process.platform === 'win32') stripAuthenticode(target);

  console.log('4/4 Injecting application into the executable…');
  const postject = require.resolve('postject/dist/cli.js');
  execFileSync(process.execPath, [postject, target, 'NODE_SEA_BLOB', path.join(BUILD, 'sea-prep.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', ...(process.platform === 'darwin' && HOST ? ['--macho-segment-name', 'NODE_SEA'] : [])], { stdio: 'inherit' });
  if (HOST && process.platform !== 'win32') fs.chmodSync(target, 0o755);
  console.log(`\nDone: ${target} (${(fs.statSync(target).size / 1048576).toFixed(1)} MB)`);
})().catch((e) => { console.error(e); process.exit(1); });
