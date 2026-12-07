// Dependency-free Code128 (Code B) barcode → SVG. Used for operator badges and labels so the same
// code can be read by a plain 1D laser scanner or an external warehouse system, next to the QR code.
// Code B covers all printable ASCII 32..126, which is everything our codes use (FP-U1-AB12CD, EANs, etc.).

// The 107 Code128 symbol patterns (index = symbol value). Each is 6 element widths (bar,space,bar,space,bar,space),
// except the stop symbol (value 106) which has 7. A "module" is the narrowest bar; widths are 1..4 modules.
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
const START_B = 104, STOP = 106;

// Returns { svg, modules } for the given text, or null when the text has a character Code B cannot encode.
function code128(text, opts) {
  opts = opts || {};
  const s = String(text == null ? '' : text);
  const values = [];
  for (let i = 0; i < s.length; i++) {
    const v = s.charCodeAt(i) - 32;            // Code B: value = ASCII - 32, valid 0..94
    if (v < 0 || v > 94) return null;
    values.push(v);
  }
  // checksum: (start + Σ value_i * position_i) mod 103, position 1-based
  let sum = START_B;
  values.forEach((v, i) => { sum += v * (i + 1); });
  const symbols = [START_B, ...values, sum % 103, STOP];

  const unit = opts.unit || 2;                 // px per narrowest module
  const height = opts.height || 60;            // bar height in px
  const quiet = (opts.quiet == null ? 10 : opts.quiet) * unit; // quiet zone each side, in px
  let x = quiet, modules = 0;
  let bars = '';
  for (const sym of symbols) {
    const pat = PATTERNS[sym];
    for (let i = 0; i < pat.length; i++) {
      const w = Number(pat[i]) * unit;
      if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${height}"/>`; // even index = bar
      x += w;
      modules += Number(pat[i]);
    }
  }
  const width = x + quiet;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><rect x="0" y="0" width="${width}" height="${height}" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
  return { svg, width, height, modules };
}

// Same as a data: URI (handy inside an <img src> or printed HTML).
function code128DataUri(text, opts) {
  const r = code128(text, opts);
  if (!r) return null;
  return 'data:image/svg+xml;base64,' + Buffer.from(r.svg, 'utf8').toString('base64');
}

module.exports = { code128, code128DataUri };
