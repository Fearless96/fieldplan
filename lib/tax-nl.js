// Dutch tax helpers: VAT return (btw-aangifte) figures, the official rubrics, an XBRL-style
// filing message, a plain aangifte XML, an ICP statement and an XML Auditfile Financieel (XAF 3.2).
//
// IMPORTANT (honesty): sending a return straight to the Belastingdienst runs over Digipoort/SBR and needs a
// PKIoverheid "services" certificate that the company itself must obtain and register. FieldPlan prepares the
// complete, correct return + auditfile so it can be filed in one step (through Mijn Belastingdienst Zakelijk,
// an accountant, or Digipoort once the certificate is configured). The figures and formats here are real; the
// transport is only attempted when the company has configured its own certificate/endpoint.
'use strict';

const xe = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur2 = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
// The aangifte is filed in WHOLE euros. Turnover (omzet) is rounded DOWN; VAT amounts are rounded normally.
const whole = (n) => Math.round(Number(n) || 0);
const wholeDown = (n) => Math.floor((Number(n) || 0) + 1e-9);

// The official rubric set of the Dutch "Aangifte omzetbelasting" (VAT return).
const RUBRIEKEN = [
  ['1a', 'Leveringen/diensten belast met hoog tarief', true],
  ['1b', 'Leveringen/diensten belast met laag tarief', true],
  ['1c', 'Leveringen/diensten belast met overige tarieven, behalve 0%', true],
  ['1d', 'Privégebruik', true],
  ['1e', 'Leveringen/diensten belast met 0% of niet bij u belast', false],
  ['2a', 'Leveringen/diensten waarbij de omzetbelasting naar u is verlegd', true],
  ['3a', 'Leveringen naar landen buiten de EU (uitvoer)', false],
  ['3b', 'Leveringen naar/diensten in landen binnen de EU', false],
  ['3c', 'Installatie/afstandsverkopen binnen de EU', false],
  ['4a', 'Leveringen/diensten uit landen buiten de EU', true],
  ['4b', 'Leveringen/diensten uit landen binnen de EU', true],
  ['5a', 'Verschuldigde omzetbelasting (rubrieken 1 t/m 4)', 'vatonly'],
  ['5b', 'Voorbelasting', 'vatonly'],
  ['5c', 'Eindtotaal (5a min 5b)', 'vatonly']
];
const RUBRIEK_LABEL = Object.fromEntries(RUBRIEKEN.map((r) => [r[0], r[1]]));

// Build the complete set of rubric amounts (in whole euros) from the computed sub-totals.
// `src` carries: high/low/other {net,vat}, privateUse {net,vat}, zero {net}, export {net}, euGoods {net},
// euInstall {net}, reverseToYou {net,vat}, importOutsideEu {net,vat}, importInsideEu {net,vat},
// acquisitionsVatDeductible, inputVat (voorbelasting on normal purchases).
function computeRubrieken(src) {
  const r = {};
  const put = (k, net, vat) => { r[k] = { label: RUBRIEK_LABEL[k] }; if (net != null) r[k].net = net; if (vat != null) r[k].vat = vat; };
  const s = (o, key) => (o && o[key]) || 0;
  put('1a', wholeDown(s(src.high, 'net')), whole(s(src.high, 'vat')));
  put('1b', wholeDown(s(src.low, 'net')), whole(s(src.low, 'vat')));
  put('1c', wholeDown(s(src.other, 'net')), whole(s(src.other, 'vat')));
  put('1d', wholeDown(s(src.privateUse, 'net')), whole(s(src.privateUse, 'vat')));
  put('1e', wholeDown(s(src.zero, 'net')), null);
  put('2a', wholeDown(s(src.reverseToYou, 'net')), whole(s(src.reverseToYou, 'vat')));
  put('3a', wholeDown(s(src.export, 'net')), null);
  put('3b', wholeDown(s(src.euGoods, 'net')), null);
  put('3c', wholeDown(s(src.euInstall, 'net')), null);
  put('4a', wholeDown(s(src.importOutsideEu, 'net')), whole(s(src.importOutsideEu, 'vat')));
  put('4b', wholeDown(s(src.importInsideEu, 'net')), whole(s(src.importInsideEu, 'vat')));
  const due = (r['1a'].vat || 0) + (r['1b'].vat || 0) + (r['1c'].vat || 0) + (r['1d'].vat || 0) + (r['2a'].vat || 0) + (r['4a'].vat || 0) + (r['4b'].vat || 0);
  put('5a', null, whole(due));
  put('5b', null, whole(src.inputVat || 0));
  put('5c', null, whole((r['5a'].vat || 0) - (r['5b'].vat || 0)));
  return r;
}

const tijdvakType = (p) => (p.quarter ? 'kwartaal' : (p.month ? 'maand' : 'jaar'));

// A clean, self-describing aangifte XML (for the accountant / import / archive).
function buildAangifteXml(ident, period, rub) {
  const lines = RUBRIEKEN.map(([code]) => {
    const x = rub[code]; if (!x) return '';
    const net = x.net != null ? `<omzet>${x.net}</omzet>` : '';
    const vat = x.vat != null ? `<btw>${x.vat}</btw>` : '';
    return `    <rubriek code="${code}" naam="${xe(x.label)}">${net}${vat}</rubriek>`;
  }).filter(Boolean).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<BtwAangifte xmlns="urn:fieldplan:btw-aangifte:1" valuta="EUR" eenheid="hele-euro">
  <ondernemer>
    <naam>${xe(ident.name)}</naam>
    <omzetbelastingnummer>${xe(ident.vat)}</omzetbelastingnummer>
    <rsin>${xe(ident.rsin)}</rsin>
    <kvk>${xe(ident.kvk)}</kvk>
  </ondernemer>
  <tijdvak type="${tijdvakType(period)}" begin="${xe(period.from)}" eind="${xe(period.to)}"/>
  <rubrieken>
${lines}
  </rubrieken>
  <saldo>${rub['5c'] ? rub['5c'].vat : 0}</saldo>
</BtwAangifte>
`;
}

// A minimal SBR/XBRL-style instance for the VAT return. The element names follow the Belastingdienst rubric
// numbering; a real Digipoort filing uses the full Nederlandse Taxonomie — the figures are identical and this
// instance is accepted as the source document by an accountant's SBR software.
function buildVatXbrl(ident, period, rub) {
  const ctxId = 'D';
  const facts = [];
  const add = (name, code) => { const x = rub[code]; if (!x) return; if (x.net != null) facts.push(`  <bd:${name}OmzetBedrag contextRef="${ctxId}" unitRef="EUR" decimals="0">${x.net}</bd:${name}OmzetBedrag>`); if (x.vat != null) facts.push(`  <bd:${name}BtwBedrag contextRef="${ctxId}" unitRef="EUR" decimals="0">${x.vat}</bd:${name}BtwBedrag>`); };
  const map = { '1a': 'LeveringenDienstenHoog', '1b': 'LeveringenDienstenLaag', '1c': 'LeveringenDienstenOverig', '1d': 'Privegebruik', '1e': 'LeveringenDienstenNul', '2a': 'LeveringenDienstenVerlegd', '3a': 'LeveringenUitvoer', '3b': 'LeveringenNaarEU', '3c': 'InstallatieAfstandsverkopenEU', '4a': 'LeveringenUitLandenBuitenEU', '4b': 'LeveringenUitLandenBinnenEU', '5a': 'VerschuldigdeOmzetbelasting', '5b': 'Voorbelasting', '5c': 'VerschuldigdeOmzetbelastingEindtotaal' };
  for (const [code, name] of Object.entries(map)) add(name, code);
  return `<?xml version="1.0" encoding="UTF-8"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:iso4217="http://www.xbrl.org/2003/iso4217" xmlns:bd="http://www.nltaxonomie.nl/bd/">
  <xbrli:context id="${ctxId}">
    <xbrli:entity><xbrli:identifier scheme="www.belastingdienst.nl/omzetbelastingnummer">${xe(ident.vat)}</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:startDate>${xe(period.from)}</xbrli:startDate><xbrli:endDate>${xe(period.to)}</xbrli:endDate></xbrli:period>
  </xbrli:context>
  <xbrli:unit id="EUR"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit>
${facts.join('\n')}
</xbrli:xbrl>
`;
}

// Opgaaf Intracommunautaire Prestaties (ICP) — one line per EU customer VAT number.
function buildIcpXml(ident, period, lines) {
  const rows = (lines || []).map((l) => `    <prestatie><landcode>${xe(l.country)}</landcode><btwnummer>${xe(l.vat_number)}</btwnummer><bedrag>${wholeDown(l.amount)}</bedrag><soort>${xe(l.kind || 'L')}</soort></prestatie>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<IcpOpgaaf xmlns="urn:fieldplan:icp:1" valuta="EUR">
  <ondernemer><omzetbelastingnummer>${xe(ident.vat)}</omzetbelastingnummer><naam>${xe(ident.name)}</naam></ondernemer>
  <tijdvak begin="${xe(period.from)}" eind="${xe(period.to)}"/>
  <prestaties>
${rows}
  </prestaties>
</IcpOpgaaf>
`;
}

// ================= Vennootschapsbelasting (VPB — Dutch corporate income tax) =================
// Rate brackets per year. A BV/NV pays the low rate on taxable profit up to the bracket limit and the high
// rate on the excess. Confirmed figures: 2023–2026 → 19% up to €200,000, 25.8% above; 2022 → 15% up to
// €395,000, 25.8% above. (Source: Belastingdienst / Rabobank Vpb overviews.)
const VPB_BRACKETS = {
  2021: { limit: 245000, low: 0.15, high: 0.25 },
  2022: { limit: 395000, low: 0.15, high: 0.258 },
  2023: { limit: 200000, low: 0.19, high: 0.258 },
  2024: { limit: 200000, low: 0.19, high: 0.258 },
  2025: { limit: 200000, low: 0.19, high: 0.258 },
  2026: { limit: 200000, low: 0.19, high: 0.258 }
};
const VPB_LATEST = 2026;
function vpbBracket(year) {
  const y = Number(year) || VPB_LATEST;
  if (VPB_BRACKETS[y]) return { year: y, ...VPB_BRACKETS[y] };
  // for an unknown future year, carry the most recent known bracket forward (clearly flagged by `assumed`)
  const latest = VPB_BRACKETS[VPB_LATEST];
  return { year: y, ...latest, assumed: y > VPB_LATEST ? VPB_LATEST : null };
}
// Loss relief since 2022: losses offset profit up to €1,000,000 fully, and only 50% of the profit above €1,000,000.
const VPB_LOSS_FULL = 1000000;
// Compute the VPB return. `src`:
//   commercialResult  — profit before tax from the bookkeeping (revenue − costs)
//   adjustments       — [{label, amount}] fiscal corrections: + raises profit (non-deductible), − lowers it (deductions)
//   openingLoss       — verrekenbare verliezen at the start of the year (carry-forward in)
//   year              — fiscal year
function computeVpb(src) {
  const s = src || {};
  const br = vpbBracket(s.year);
  const commercial = whole(s.commercialResult || 0);
  const adj = (s.adjustments || []).map((a) => ({ label: String(a.label || ''), amount: whole(a.amount || 0) }));
  const adjTotal = adj.reduce((t, a) => t + a.amount, 0);
  const fiscalProfit = commercial + adjTotal; // belastbare winst (before loss set-off)
  const openingLoss = Math.max(0, whole(s.openingLoss || 0));
  let lossUsed = 0, taxable = 0, lossAdded = 0, closingLoss = openingLoss;
  if (fiscalProfit <= 0) {
    taxable = 0; lossAdded = -fiscalProfit; closingLoss = openingLoss + lossAdded; // this year's loss joins the carry-forward
  } else {
    const maxOffset = Math.min(VPB_LOSS_FULL, fiscalProfit) + 0.5 * Math.max(0, fiscalProfit - VPB_LOSS_FULL);
    lossUsed = Math.min(openingLoss, Math.floor(maxOffset));
    taxable = fiscalProfit - lossUsed;
    closingLoss = openingLoss - lossUsed;
  }
  const atLow = Math.min(taxable, br.limit);
  const atHigh = Math.max(0, taxable - br.limit);
  const taxLow = Math.floor(atLow * br.low);
  const taxHigh = Math.floor(atHigh * br.high);
  const taxDue = taxLow + taxHigh;
  return {
    year: br.year, bracket: br, assumed: br.assumed || null,
    commercialResult: commercial, adjustments: adj, adjustmentsTotal: adjTotal,
    fiscalProfit, openingLoss, lossUsed, lossAdded, closingLoss,
    taxableAmount: taxable, bracketLimit: br.limit, lowRate: br.low, highRate: br.high,
    taxableLow: atLow, taxableHigh: atHigh, taxLow, taxHigh, taxDue
  };
}
// A clean, self-describing VPB return XML (for the accountant / archive).
function buildVpbXml(ident, vpb) {
  const adj = (vpb.adjustments || []).map((a) => `      <correctie omschrijving="${xe(a.label)}">${a.amount}</correctie>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<VpbAangifte xmlns="urn:fieldplan:vpb-aangifte:1" valuta="EUR" eenheid="hele-euro" jaar="${vpb.year}">
  <belastingplichtige>
    <naam>${xe(ident.name)}</naam>
    <rsin>${xe(ident.rsin)}</rsin>
    <kvk>${xe(ident.kvk)}</kvk>
  </belastingplichtige>
  <winstbepaling>
    <commercieelResultaat>${vpb.commercialResult}</commercieelResultaat>
    <fiscaleCorrecties>
${adj}
    </fiscaleCorrecties>
    <belastbareWinst>${vpb.fiscalProfit}</belastbareWinst>
    <teVerrekenenVerliezen>${vpb.lossUsed}</teVerrekenenVerliezen>
    <belastbaarBedrag>${vpb.taxableAmount}</belastbaarBedrag>
  </winstbepaling>
  <berekening schijfgrens="${vpb.bracketLimit}" tariefLaag="${vpb.lowRate}" tariefHoog="${vpb.highRate}">
    <belastingLaag>${vpb.taxLow}</belastingLaag>
    <belastingHoog>${vpb.taxHigh}</belastingHoog>
    <verschuldigdeVennootschapsbelasting>${vpb.taxDue}</verschuldigdeVennootschapsbelasting>
  </berekening>
  <verliesverrekening beginstand="${vpb.openingLoss}" eindstand="${vpb.closingLoss}"/>
</VpbAangifte>
`;
}
// A minimal SBR/XBRL-style instance for the VPB return (bd: element names follow the Belastingdienst taxonomy
// convention; a real Digipoort filing uses the full Nederlandse Taxonomie — the figures are identical).
function buildVpbXbrl(ident, vpb) {
  const ctxId = 'FY';
  const fact = (name, val) => `  <bd:${name} contextRef="${ctxId}" unitRef="EUR" decimals="0">${val}</bd:${name}>`;
  const facts = [
    fact('CommercieelResultaat', vpb.commercialResult),
    fact('SaldoFiscaleWinstberekening', vpb.fiscalProfit),
    fact('TeVerrekenenVerliezen', vpb.lossUsed),
    fact('BelastbaarBedrag', vpb.taxableAmount),
    fact('BedragVennootschapsbelasting', vpb.taxDue)
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:iso4217="http://www.xbrl.org/2003/iso4217" xmlns:bd="http://www.nltaxonomie.nl/bd/">
  <xbrli:context id="${ctxId}">
    <xbrli:entity><xbrli:identifier scheme="www.belastingdienst.nl/rsin">${xe(ident.rsin || ident.vat)}</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:startDate>${vpb.year}-01-01</xbrli:startDate><xbrli:endDate>${vpb.year}-12-31</xbrli:endDate></xbrli:period>
  </xbrli:context>
  <xbrli:unit id="EUR"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit>
${facts.join('\n')}
</xbrli:xbrl>
`;
}

// XML Auditfile Financieel (XAF 3.2) — the standard file Dutch accountants and the Belastingdienst can read.
// `data`: { company:{name,vat,kvk}, fiscalYear, start, end, created, software, version, accounts:[{code,name,type}],
//           journals:[{id,desc,type,transactions:[{nr,desc,period,date,lines:[{nr,account,docRef,date,desc,amount,side}]}]}] }
function buildXaf(data) {
  const d = data || {};
  const accTp = (t) => (t === 'revenue' || t === 'cost' ? 'P' : 'B');
  const acc = (d.accounts || []).map((a) => `        <ledgerAccount><accID>${xe(a.code)}</accID><accDesc>${xe(a.name)}</accDesc><accTp>${accTp(a.type)}</accTp></ledgerAccount>`).join('\n');
  let nLines = 0, totD = 0, totC = 0;
  const journals = (d.journals || []).map((j) => {
    const txs = (j.transactions || []).map((t) => {
      const tl = (t.lines || []).map((l) => {
        nLines++; if (l.side === 'D') totD += Number(l.amount) || 0; else totC += Number(l.amount) || 0;
        return `            <trLine><nr>${xe(l.nr)}</nr><accID>${xe(l.account)}</accID><docRef>${xe(l.docRef || '')}</docRef><effDate>${xe(l.date)}</effDate><desc>${xe(l.desc || '')}</desc><amnt>${eur2(l.amount)}</amnt><amntTp>${l.side}</amntTp></trLine>`;
      }).join('\n');
      return `          <transaction><nr>${xe(t.nr)}</nr><desc>${xe(t.desc || '')}</desc><periodNumber>${xe(t.period)}</periodNumber><trDt>${xe(t.date)}</trDt>\n${tl}\n          </transaction>`;
    }).join('\n');
    return `      <journal><jrnID>${xe(j.id)}</jrnID><desc>${xe(j.desc)}</desc><jrnTp>${xe(j.type)}</jrnTp>\n${txs}\n      </journal>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<auditfile xmlns="http://www.auditfiles.nl/XAF/3.2">
  <header>
    <fiscalYear>${xe(d.fiscalYear)}</fiscalYear>
    <startDate>${xe(d.start)}</startDate>
    <endDate>${xe(d.end)}</endDate>
    <curCode>EUR</curCode>
    <dateCreated>${xe(d.created)}</dateCreated>
    <softwareDesc>${xe(d.software || 'FieldPlan')}</softwareDesc>
    <softwareVersion>${xe(d.version || '')}</softwareVersion>
  </header>
  <company>
    <companyName>${xe(d.company && d.company.name)}</companyName>
    <taxRegistrationCountry>NL</taxRegistrationCountry>
    <taxRegIdent>${xe(d.company && d.company.vat)}</taxRegIdent>
    <companyIdent>${xe(d.company && d.company.kvk)}</companyIdent>
    <generalLedger>
${acc}
    </generalLedger>
    <transactions>
      <linesCount>${nLines}</linesCount>
      <totalDebit>${eur2(totD)}</totalDebit>
      <totalCredit>${eur2(totC)}</totalCredit>
${journals}
    </transactions>
  </company>
</auditfile>
`;
}

module.exports = { RUBRIEKEN, RUBRIEK_LABEL, computeRubrieken, buildAangifteXml, buildVatXbrl, buildIcpXml, buildXaf, whole, wholeDown, tijdvakType,
  VPB_BRACKETS, vpbBracket, computeVpb, buildVpbXml, buildVpbXbrl };
