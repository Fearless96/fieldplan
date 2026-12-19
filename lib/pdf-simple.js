// Tiny dependency-free PDF writer: enough for a multi-page guide with a clickable
// summary page (internal GoTo links jump to each section). A4 pages, Helvetica.
// Not a general PDF library — just what the e-mail sign-in guide needs.

const PAGE_W = 595, PAGE_H = 842, MX = 56, RIGHT = 56, TOP = 800, BOTTOM = 72;
const USABLE = PAGE_W - MX - RIGHT;

// map the few non-Latin-1 punctuation marks we use to their WinAnsi byte values
const WINANSI = { 0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2026: 0x85, 0x20ac: 0x80 };
// turn a JS string into a PDF-string Buffer (WinAnsi bytes, with (, ), \ escaped)
function pdfStr(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    let b;
    if (c === 0x09) b = 0x20; // tab -> space
    else if (c <= 0x7e) b = c;
    else if (c >= 0xa0 && c <= 0xff) b = c;
    else if (WINANSI[c] != null) b = WINANSI[c];
    else b = 0x3f; // '?'
    if (b === 0x5c || b === 0x28 || b === 0x29) out.push(0x5c);
    out.push(b);
  }
  return Buffer.from(out);
}
// rough text width for Helvetica (good enough for wrapping; avoids font metrics)
const charW = (ch, size, bold) => size * (bold ? 0.56 : 0.52) * (ch === ' ' ? 0.6 : /[ilIJ.,:;'!|]/.test(ch) ? 0.5 : 1);
function textWidth(s, size, bold) { let w = 0; for (const ch of String(s)) w += charW(ch, size, bold); return w; }
function wrap(text, size, bold, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (textWidth(test, size, bold) > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

// doc = { title, intro, sections: [{ num, title, blocks: [['h',t]|['p',t]|['b',t]|['sp']|['small',t]] }] }
function buildGuidePdf(doc) {
  const COL = { title: [0.09, 0.11, 0.16], h: [0.11, 0.33, 0.56], p: [0.12, 0.14, 0.18], link: [0.11, 0.33, 0.56], small: [0.42, 0.45, 0.5] };
  // a "page" collects content-stream ops and link annotations
  const pages = []; let cur = null; let y = 0;
  const newPage = () => { cur = { ops: [], links: [] }; pages.push(cur); y = TOP; };
  const line = (text, { size = 11, bold = false, color = COL.p, indent = 0, gapAfter = null, bullet = false } = {}) => {
    const maxW = USABLE - indent - (bullet ? 14 : 0);
    const rows = wrap(text, size, bold, maxW);
    for (let i = 0; i < rows.length; i++) {
      if (y < BOTTOM) newPage();
      const x = MX + indent + (bullet ? 14 : 0);
      if (bullet && i === 0) draw('\u2022', MX + indent, y, 11, false, COL.h);
      draw(rows[i], x, y, size, bold, color);
      y -= size * 1.42;
    }
    if (gapAfter != null) y -= gapAfter;
  };
  const draw = (text, x, baseY, size, bold, color) => {
    const [r, g, b] = color;
    cur.ops.push(Buffer.concat([Buffer.from(`${r} ${g} ${b} rg BT /F${bold ? 2 : 1} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${baseY.toFixed(1)} Tm (`, 'latin1'), pdfStr(text), Buffer.from(') Tj ET\n', 'latin1')]));
  };
  const footer = (n) => { const [r, g, b] = COL.small; cur.ops.push(Buffer.concat([Buffer.from(`${r} ${g} ${b} rg BT /F1 8 Tf 1 0 0 1 ${MX} 50 Tm (`, 'latin1'), pdfStr('FieldPlan \u2014 ' + doc.title), Buffer.from(`) Tj ET\n${r} ${g} ${b} rg BT /F1 8 Tf 1 0 0 1 ${PAGE_W - RIGHT - 20} 50 Tm (`, 'latin1'), pdfStr(String(n)), Buffer.from(') Tj ET\n', 'latin1')])); };

  // ---- page 0: summary / index (clickable) ----
  newPage();
  draw(doc.title, MX, y, 20, true, COL.title); y -= 30;
  if (doc.intro) line(doc.intro, { size: 11, color: COL.p, gapAfter: 10 });
  const rows = []; // {y, section}
  for (const s of doc.sections) {
    if (y < BOTTOM + 20) newPage();
    const label = `${s.num}.  ${s.title}`;
    draw(label, MX + 6, y, 12.5, true, COL.link);
    rows.push({ y, section: s });
    y -= 12.5 * 1.9;
  }
  line('Tip: tap a line above to jump straight to that section. Use the back arrow / the bookmarks to come back here.', { size: 9.5, color: COL.small, gapAfter: 0 });

  // ---- one section per fresh page ----
  for (const s of doc.sections) {
    newPage();
    s._startPage = pages.length - 1; s._top = TOP + 12;
    draw(`${s.num}. ${s.title}`, MX, y, 16, true, COL.h); y -= 26;
    for (const blk of s.blocks) {
      const [k, t] = blk;
      if (k === 'sp') { y -= 7; }
      else if (k === 'h') line(t, { size: 12.5, bold: true, color: COL.h, gapAfter: 2 });
      else if (k === 'b') line(t, { size: 11, color: COL.p, bullet: true, gapAfter: 1 });
      else if (k === 'small') line(t, { size: 9.5, color: COL.small, gapAfter: 2 });
      else line(t, { size: 11, color: COL.p, gapAfter: 3 });
    }
  }
  // summary links now that section start pages are known
  for (const r of rows) {
    const tp = 6 + 2 * r.section._startPage; // target page object number
    pages[0].links.push({ rect: [MX, r.y - 4, PAGE_W - RIGHT, r.y + 14], page: tp, top: r.section._top });
  }
  pages.forEach((p, i) => { cur = p; footer(i + 1); });

  // ---- assemble ----
  const N = pages.length; let L = 0; pages.forEach((p) => (L += p.links.length));
  const chunks = []; let pos = 0; const off = {};
  const put = (buf) => { chunks.push(buf); pos += buf.length; };
  const obj = (num, body) => { off[num] = pos; put(Buffer.from(num + ' 0 obj\n', 'latin1')); put(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')); put(Buffer.from('\nendobj\n', 'latin1')); };
  put(Buffer.from('%PDF-1.4\n', 'latin1')); put(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const kids = pages.map((_, i) => `${6 + 2 * i} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${N} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const linkBase = 5 + 2 * N; let li = 0; const linkNums = new Map();
  pages.forEach((p) => p.links.forEach((lk) => linkNums.set(lk, linkBase + (li++))));
  pages.forEach((p, i) => {
    const contentNum = 5 + 2 * i, pageNum = 6 + 2 * i;
    const stream = Buffer.concat(p.ops);
    obj(contentNum, Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, 'latin1'), stream, Buffer.from('\nendstream', 'latin1')]));
    const annots = p.links.length ? ` /Annots [${p.links.map((lk) => `${linkNums.get(lk)} 0 R`).join(' ')}]` : '';
    obj(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R${annots} >>`);
  });
  pages.forEach((p) => p.links.forEach((lk) => {
    const [x0, y0, x1, y1] = lk.rect;
    obj(linkNums.get(lk), `<< /Type /Annot /Subtype /Link /Rect [${x0.toFixed(1)} ${y0.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}] /Border [0 0 0] /A << /S /GoTo /D [${lk.page} 0 R /XYZ ${MX} ${lk.top.toFixed(1)} 0] >> >>`);
  }));
  const maxNum = linkBase + L - 1 >= 4 ? Math.max(6 + 2 * (N - 1), linkBase + L - 1) : 6 + 2 * (N - 1);
  const xrefPos = pos;
  let xref = `xref\n0 ${maxNum + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= maxNum; n++) xref += String(off[n] || 0).padStart(10, '0') + ' 00000 n \n';
  put(Buffer.from(xref, 'latin1'));
  put(Buffer.from(`trailer\n<< /Size ${maxNum + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

module.exports = { buildGuidePdf };
