// Encryption of stored secrets (mail passwords) — AES-256-GCM with the same key file as the password vault,
// so a backup/restore keeps everything readable. Format is identical to the vault ("v1:iv:tag:data").
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function secretBox(dataDir) {
  const keyFile = path.join(dataDir, 'vault.key');
  let KEY = null;
  const key = () => {
    if (KEY) return KEY;
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    KEY = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    return KEY;
  };
  const enc = (text) => {
    if (text === undefined || text === null || text === '') return null;
    const iv = crypto.randomBytes(12); const ci = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const data = Buffer.concat([ci.update(String(text), 'utf8'), ci.final()]);
    return ['v1', iv.toString('base64'), ci.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  };
  const dec = (blob) => {
    if (!blob) return '';
    try {
      const [, iv, tag, data] = blob.split(':');
      const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64')); d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
    } catch { return ''; }
  };
  return { enc, dec };
}
module.exports = { secretBox };
