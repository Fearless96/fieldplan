// Minimal .xlsx reader (first worksheet → array of rows). No dependencies: unzips with zlib and reads the sheet XML.
const zlib = require('zlib');

function unzip(buf) {
  // Find End Of Central Directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid .xlsx file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const lnlen = buf.readUInt16LE(local + 26), lelen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lnlen + lelen;
    const data = buf.subarray(start, start + csize);
    files[name] = () => (method === 8 ? zlib.inflateRawSync(data) : data);
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

function readXlsx(buf) {
  const files = unzip(buf);
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const xml = files['xl/sharedStrings.xml']().toString('utf8');
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) shared.push(decode((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  }
  // date-formatted styles → convert serial numbers to ISO dates
  const dateStyles = new Set();
  if (files['xl/styles.xml']) {
    const st = files['xl/styles.xml']().toString('utf8');
    const custom = {};
    for (const m of st.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) custom[m[1]] = m[2];
    const xfs = (st.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    (xfs.match(/<xf [^>]*>/g) || []).forEach((xf, i) => {
      const id = Number((xf.match(/numFmtId="(\d+)"/) || [])[1] || 0);
      if ((id >= 14 && id <= 22) || (custom[id] && /[dmy]/i.test(custom[id]) && !/0\.0/.test(custom[id]))) dateStyles.add(i);
    });
  }
  const sheetName = Object.keys(files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  if (!sheetName) throw new Error('No worksheet found');
  const xml = files[sheetName]().toString('utf8');
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1];
      const t = (attrs.match(/t="(\w+)"/) || [])[1];
      const sIdx = Number((attrs.match(/s="(\d+)"/) || [])[1] || -1);
      let v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') v = shared[Number(v)];
      else if (t === 'inlineStr') v = decode((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
      else if (v !== undefined) {
        v = decode(v);
        if (t !== 'str' && t !== 'b' && dateStyles.has(sIdx) && !isNaN(Number(v))) {
          const d = new Date(Math.round((Number(v) - 25569) * 864e5));
          v = d.toISOString().slice(0, Number(v) % 1 ? 16 : 10).replace('T', ' ');
        }
      }
      row[ref ? colIndex(ref) : row.length] = v ?? '';
    }
    rows.push(Array.from(row, (x) => (x === undefined ? '' : String(x))));
  }
  return rows;
}

module.exports = { readXlsx };
