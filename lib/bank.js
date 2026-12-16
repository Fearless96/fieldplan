// Bank integration: statement import (CAMT.053 XML, MT940, CSV), payment matching,
// SEPA Direct Debit export (pain.008.001.02) and EPC/SEPA payment QR payloads.
const crypto = require('crypto');

function fingerprint(t) {
  return crypto.createHash('sha1')
    .update([t.booking_date, t.amount.toFixed(2), t.counterparty_iban || '', t.description || '', t.end_to_end_id || ''].join('|'))
    .digest('hex');
}

function tagText(xml, tag) {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`));
  return m ? m[1].trim() : '';
}
function allBlocks(xml, tag) {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g');
  const out = []; let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// ISO 20022 camt.053 (bank-to-customer statement) — exported by ING, ABN AMRO, Rabobank, etc.
function parseCamt053(xml) {
  const txs = [];
  for (const ntry of allBlocks(xml, 'Ntry')) {
    const amt = parseFloat(tagText(ntry, 'Amt'));
    const cd = tagText(ntry, 'CdtDbtInd');
    const date = tagText(tagText(ntry, 'BookgDt') || ntry, 'Dt') || tagText(ntry, 'DtTm').slice(0, 10);
    const credit = cd === 'CRDT';
    const party = credit ? (tagText(ntry, 'Dbtr') || '') : (tagText(ntry, 'Cdtr') || '');
    const partyAcct = credit ? tagText(ntry, 'DbtrAcct') : tagText(ntry, 'CdtrAcct');
    const ustrd = allBlocks(ntry, 'Ustrd').join(' ');
    const strd = tagText(ntry, 'Ref');
    txs.push({
      booking_date: date,
      amount: credit ? amt : -amt,
      currency: (ntry.match(/Ccy="(\w+)"/) || [])[1] || 'EUR',
      counterparty_name: unxml(tagText(party, 'Nm')),
      counterparty_iban: tagText(partyAcct, 'IBAN'),
      description: unxml([ustrd, strd, tagText(ntry, 'AddtlNtryInf')].filter(Boolean).join(' ')),
      end_to_end_id: tagText(ntry, 'EndToEndId'),
      source: 'camt.053'
    });
  }
  return txs;
}

// SWIFT MT940
function parseMT940(text) {
  const txs = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let cur = null;
  const flush = () => { if (cur) { cur.description = cur.description.trim(); txs.push(cur); cur = null; } };
  let in86 = false;
  for (const line of lines) {
    if (line.startsWith(':61:')) {
      flush(); in86 = false;
      const m = line.slice(4).match(/^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])[A-Z]?([\d,]+)/);
      if (!m) continue;
      const amount = parseFloat(m[6].replace(',', '.'));
      cur = {
        booking_date: `20${m[1]}-${m[2]}-${m[3]}`,
        amount: m[5].endsWith('D') ? -amount : amount,
        currency: 'EUR', counterparty_name: '', counterparty_iban: '', description: '', end_to_end_id: '', source: 'mt940'
      };
    } else if (line.startsWith(':86:')) {
      in86 = true; if (cur) cur.description += line.slice(4);
    } else if (line.startsWith(':')) {
      in86 = false;
    } else if (in86 && cur) {
      cur.description += line;
    }
  }
  flush();
  // Structured :86: (e.g. /IBAN/.../NAME/.../REMI/...)
  for (const t of txs) {
    const d = t.description;
    const get = (k) => { const m = d.match(new RegExp(`/${k}/([^/]*)`)); return m ? m[1].trim() : ''; };
    if (d.includes('/')) {
      t.counterparty_iban = get('IBAN') || (d.match(/[A-Z]{2}\d{2}[A-Z]{4}\d{7,10}/) || [''])[0];
      t.counterparty_name = get('NAME');
      t.end_to_end_id = get('EREF');
      const remi = get('REMI');
      if (remi) t.description = remi.replace(/^USTD\/\/?/, '') + ' ' + d;
    }
  }
  return txs;
}

// Generic CSV (header row required). Recognises common Dutch and English column names.
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split('\n')[0];
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift().map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const iDate = col('datum', 'date', 'boekdatum');
  const iAmt = col('bedrag', 'amount');
  const iDir = col('af bij', 'af/bij', 'debit/credit', 'direction');
  const iName = col('naam', 'name', 'tegenpartij', 'counterparty');
  const iIban = col('tegenrekening', 'counterparty iban', 'iban');
  const iDesc = col('mededeling', 'omschrijving', 'description', 'memo');
  const txs = [];
  for (const r of rows) {
    if (r.length < 2 || iAmt < 0) continue;
    let amt = (r[iAmt] || '').trim();
    if (/,\d{1,2}$/.test(amt)) amt = amt.replace(/\./g, '').replace(',', '.');
    let amount = parseFloat(amt);
    if (isNaN(amount)) continue;
    if (iDir >= 0 && /^(af|debit|d)$/i.test((r[iDir] || '').trim())) amount = -Math.abs(amount);
    let date = (r[iDate] || '').trim();
    if (/^\d{8}$/.test(date)) date = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
    else if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(date)) { const [dd, mm, yy] = date.split(/[-/.]/); date = `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`; }
    txs.push({
      booking_date: date, amount, currency: 'EUR',
      counterparty_name: iName >= 0 ? r[iName].trim() : '',
      counterparty_iban: iIban >= 0 ? r[iIban].trim().replace(/\s/g, '') : '',
      description: iDesc >= 0 ? r[iDesc].trim() : '', end_to_end_id: '', source: 'csv'
    });
  }
  return txs;
}

function parseStatement(content, filename = '') {
  const lower = filename.toLowerCase();
  if (content.includes('<BkToCstmrStmt') || content.includes('camt.053') || lower.endsWith('.xml')) return parseCamt053(content);
  if (content.includes(':61:') || lower.endsWith('.sta') || lower.endsWith('.940') || lower.endsWith('.mt940')) return parseMT940(content);
  return parseCSV(content);
}

// Match incoming payments to open invoices.
// 1) invoice number in description / end-to-end id  2) exact open amount + customer IBAN  3) unique exact open amount
function matchTransaction(t, openInvoices, tolerance = 0.01) {
  if (t.amount <= 0) return null;
  const text = `${t.description} ${t.end_to_end_id}`.toUpperCase().replace(/\s+/g, ' ');
  const compact = text.replace(/[\s-]/g, '');
  for (const inv of openInvoices) {
    const num = inv.number.toUpperCase();
    if (text.includes(num) || compact.includes(num.replace(/[\s-]/g, ''))) return { invoice: inv, type: 'reference' };
  }
  const iban = (t.counterparty_iban || '').replace(/\s/g, '').toUpperCase();
  if (iban) {
    const byIban = openInvoices.filter((i) => (i.customer_iban || '').replace(/\s/g, '').toUpperCase() === iban && Math.abs(i.open_amount - t.amount) <= tolerance);
    if (byIban.length === 1) return { invoice: byIban[0], type: 'iban+amount' };
  }
  const byAmount = openInvoices.filter((i) => Math.abs(i.open_amount - t.amount) <= tolerance);
  if (byAmount.length === 1) return { invoice: byAmount[0], type: 'amount' };
  return null;
}

const xmlEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sepaText = (s, max) => xmlEsc(String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, ' ').slice(0, max));

// SEPA Direct Debit batch (pain.008.001.02) for invoices of customers with a mandate
function buildPain008(settings, invoices, collectionDate) {
  const msgId = 'DD' + Date.now();
  const total = invoices.reduce((s, i) => s + i.open_amount, 0).toFixed(2);
  const now = new Date().toISOString().slice(0, 19);
  const txs = invoices.map((i) => `
      <DrctDbtTxInf>
        <PmtId><EndToEndId>${sepaText(i.number, 35)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${i.open_amount.toFixed(2)}</InstdAmt>
        <DrctDbtTx><MndtRltdInf><MndtId>${sepaText(i.mandate_id, 35)}</MndtId><DtOfSgntr>${i.mandate_date || now.slice(0, 10)}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
        <DbtrAgt><FinInstnId>${i.customer_bic ? `<BIC>${sepaText(i.customer_bic, 11)}</BIC>` : '<Othr><Id>NOTPROVIDED</Id></Othr>'}</FinInstnId></DbtrAgt>
        <Dbtr><Nm>${sepaText(i.customer_name, 70)}</Nm></Dbtr>
        <DbtrAcct><Id><IBAN>${sepaText((i.customer_iban || '').replace(/\s/g, ''), 34)}</IBAN></Id></DbtrAcct>
        <RmtInf><Ustrd>${sepaText('Invoice ' + i.number, 140)}</Ustrd></RmtInf>
      </DrctDbtTxInf>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${msgId}</MsgId><CreDtTm>${now}</CreDtTm><NbOfTxs>${invoices.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>
      <InitgPty><Nm>${sepaText(settings.company_name, 70)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${msgId}-1</PmtInfId><PmtMtd>DD</PmtMtd><NbOfTxs>${invoices.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>RCUR</SeqTp></PmtTpInf>
      <ReqdColltnDt>${collectionDate}</ReqdColltnDt>
      <Cdtr><Nm>${sepaText(settings.company_name, 70)}</Nm></Cdtr>
      <CdtrAcct><Id><IBAN>${sepaText((settings.company_iban || '').replace(/\s/g, ''), 34)}</IBAN></Id></CdtrAcct>
      <CdtrAgt><FinInstnId><BIC>${sepaText(settings.company_bic, 11)}</BIC></FinInstnId></CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId><Id><PrvtId><Othr><Id>${sepaText(settings.sepa_creditor_id, 35)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>${txs}
    </PmtInf>
  </CstmrDrctDbtInitn>
</Document>`;
}

// SEPA Credit Transfer (pain.001.001.03) — pay suppliers from the company account. Handles payees in other
// SEPA countries (e.g. Germany, Poland) by including the creditor BIC when provided. Each payment is one
// <CdtTrfTxInf>; `payments` = [{ number, name, iban, bic, amount, reference, country }].
function buildPain001(settings, payments, executionDate) {
  const msgId = 'CT' + Date.now();
  const now = new Date().toISOString().slice(0, 19);
  const total = payments.reduce((s, p) => s + Number(p.amount || 0), 0).toFixed(2);
  const txs = payments.map((p, i) => `
      <CdtTrfTxInf>
        <PmtId><EndToEndId>${sepaText(p.reference || p.number || ('PMT' + (i + 1)), 35)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${Number(p.amount || 0).toFixed(2)}</InstdAmt></Amt>
        ${p.bic ? `<CdtrAgt><FinInstnId><BIC>${sepaText(p.bic, 11)}</BIC></FinInstnId></CdtrAgt>` : ''}
        <Cdtr><Nm>${sepaText(p.name, 70)}</Nm>${p.country ? `<PstlAdr><Ctry>${sepaText(p.country, 2)}</Ctry></PstlAdr>` : ''}</Cdtr>
        <CdtrAcct><Id><IBAN>${sepaText((p.iban || '').replace(/\s/g, ''), 34)}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${sepaText(p.reference || ('Invoice ' + (p.number || '')), 140)}</Ustrd></RmtInf>
      </CdtTrfTxInf>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${msgId}</MsgId><CreDtTm>${now}</CreDtTm><NbOfTxs>${payments.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>
      <InitgPty><Nm>${sepaText(settings.company_name, 70)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${msgId}-1</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>false</BtchBookg><NbOfTxs>${payments.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
      <ReqdExctnDt>${executionDate}</ReqdExctnDt>
      <Dbtr><Nm>${sepaText(settings.company_name, 70)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${sepaText((settings.company_iban || '').replace(/\s/g, ''), 34)}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${settings.company_bic ? `<BIC>${sepaText(settings.company_bic, 11)}</BIC>` : '<Othr><Id>NOTPROVIDED</Id></Othr>'}</FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>${txs}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`;
}

// EPC069-12 "SEPA QR" payload — scannable by most European banking apps
function epcPayload(settings, amount, reference) {
  return ['BCD', '002', '1', 'SCT', (settings.company_bic || '').trim(), (settings.company_name || '').slice(0, 70),
    (settings.company_iban || '').replace(/\s/g, ''), 'EUR' + amount.toFixed(2), '', '', String(reference).slice(0, 140)].join('\n');
}

module.exports = { parseStatement, parseCamt053, parseMT940, parseCSV, matchTransaction, buildPain008, buildPain001, epcPayload, fingerprint };
