#!/usr/bin/env node
// Builds the Windows installer and (optionally) publishes it as an update.
//
//   npm run build:win                 → release/FieldPlan-Setup-<version>.exe (nothing is published)
//   npm run release -- patch          → raise version 1.1.0 → 1.1.1, build and publish the update
//   npm run release -- minor | major | 1.4.0
//
// Publishing needs (once): release.config.json filled in and a GitHub token in the GH_TOKEN environment variable.
// After publishing, every FieldPlan desktop app sees "Update available" within 12 hours and the users choose when to install.
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const ci = args.includes('--ci'); // used by GitHub Actions: publish the version that is in package.json
const publish = !args.includes('--no-publish');
const bump = args.find((a) => /^(patch|minor|major|\d+\.\d+\.\d+)$/.test(a));
const pkgFile = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.config.json'), 'utf8'));

function fail(msg) { console.error('\n✗ ' + msg + '\n'); process.exit(1); }
function download(url, dest, n = 0) {
  return new Promise((resolve, reject) => https.get(url, { headers: { 'User-Agent': 'FieldPlan-build' } }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 8) { res.resume(); return download(res.headers.location, dest, n + 1).then(resolve, reject); }
    if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
    const out = fs.createWriteStream(dest + '.part'); res.pipe(out); out.on('finish', () => out.close(() => { fs.renameSync(dest + '.part', dest); resolve(); }));
  }).on('error', reject));
}

(async () => {
  if (publish) {
    if (!cfg.githubOwner || !cfg.githubRepo) fail('Fill in githubOwner and githubRepo in release.config.json first (see RELEASING.md).');
    if (!process.env.GH_TOKEN) fail('Set the GH_TOKEN environment variable to your GitHub token (see RELEASING.md).');
  }
  // version
  if (bump) {
    const [a, b, c] = pkg.version.split('.').map(Number);
    pkg.version = bump === 'major' ? `${a + 1}.0.0` : bump === 'minor' ? `${a}.${b + 1}.0` : bump === 'patch' ? `${a}.${b}.${c + 1}` : bump;
  } else if (publish && !ci) fail('Say which version to publish: npm run release -- patch   (or minor / major / 1.2.3)');
  // the update source is built into the app, so every installed copy knows where to look for updates
  if (cfg.githubOwner) pkg.fieldplan = { ...(pkg.fieldplan || {}), updateSource: `github:${cfg.githubOwner}/${cfg.githubRepo}` };
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`Building FieldPlan ${pkg.version}${publish ? ' and publishing it as an update' : ''}…`);

  // Cloudflare connector for remote access, shipped with the installer
  const cf = path.join(ROOT, 'desktop', 'build', 'bin', 'cloudflared.exe');
  if (!fs.existsSync(cf)) {
    fs.mkdirSync(path.dirname(cf), { recursive: true });
    try { console.log('Downloading Cloudflare connector…'); await download('https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe', cf); }
    catch (e) { console.warn('  (could not download cloudflared — FieldPlan will download it when remote access is switched on)'); }
  }

  // release notes: the top section of CHANGELOG.md
  let notes = '';
  try { const ch = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'); notes = (ch.split(/\n## /)[1] || '').split('\n').slice(1).join('\n').trim(); } catch {}

  fs.writeFileSync(path.join(ROOT, 'desktop', 'build', 'release-notes.md'), notes || `FieldPlan ${pkg.version}`);
  const env = { ...process.env, FIELDPLAN_GH_OWNER: cfg.githubOwner || 'not-configured', FIELDPLAN_GH_REPO: cfg.githubRepo || 'fieldplan' };
  const cli = require.resolve('electron-builder/cli.js');
  // On Linux build machines: build the Windows installer without Wine (see scripts/nsis-no-wine.js)
  const nodeArgs = process.platform === 'linux' ? ['--require', path.join(__dirname, 'nsis-no-wine.js')] : [];
  execFileSync(process.execPath, [...nodeArgs, cli, '--win', 'nsis', '--x64', '--publish', publish ? 'always' : 'never'], { cwd: ROOT, env, stdio: 'inherit' });
  console.log(`\n✓ Done: release/FieldPlan-Setup-${pkg.version}.exe` + (publish ? `\n✓ Published on github.com/${cfg.githubOwner}/${cfg.githubRepo}/releases — all FieldPlan apps will offer this update.` : ''));
  if (publish && !ci) { try { execFileSync('git', ['tag', 'v' + pkg.version], { cwd: ROOT, stdio: 'ignore' }); } catch {} }
})().catch((e) => { console.error(e); process.exit(1); });
