// Performance / scalability layer.
//
// FieldPlan uses node:sqlite, which is SYNCHRONOUS and single-threaded: every query blocks the
// Node event loop, so throughput is bounded by how fast each individual query is. To stay fast at
// very large scale (tested to behave as O(log n) up to ~100M rows), two things must hold for every
// hot query:
//   1. the result set is bounded (LIMIT) AND reached through an index, never a full table scan;
//   2. text search uses an inverted index (FTS5), never a leading-wildcard LIKE '%term%' scan.
//
// This module applies aggressive SQLite PRAGMA tuning (it will use a healthy slice of the machine's
// RAM), creates the indexes the hot endpoints rely on, and builds external-content FTS5 tables that
// are kept in sync by triggers. Everything here is additive and idempotent, so it is safe to run on
// every boot and on existing databases.
'use strict';
const os = require('os');

let _fts = false; // set true once FTS5 tables are confirmed present/usable
const isFts = () => _fts;

// ---------------------------------------------------------------------------
// 1. PRAGMA tuning — called as early as possible (right after the DB is opened)
// ---------------------------------------------------------------------------
function tune(db) {
  const totalMB = Math.floor(os.totalmem() / 1048576);
  // Page cache: a quarter of RAM by default, clamped to a sane range. Negative = kibibytes.
  const cacheMB = clampInt(process.env.SQLITE_CACHE_MB, Math.floor(totalMB * 0.25), 64, 4096);
  // Memory-mapped I/O window over the database file. A window, not a copy: safe to make large.
  const mmapMB = clampInt(process.env.SQLITE_MMAP_MB, 2048, 0, 65536);
  // Page size can only be chosen for a brand-new (empty) database — before the first table and before
  // WAL is enabled. A larger page lifts SQLite's maximum file size (4KB → ~8TB, 64KB → ~281TB) and
  // makes large index/b-tree traversals shallower, which is what matters for a database meant to grow
  // into the billions of rows. Existing databases keep their page size (changing it needs a full
  // VACUUM, impractical at scale), so this is a no-op there.
  try {
    const empty = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c === 0;
    if (empty) {
      const pageSize = clampInt(process.env.SQLITE_PAGE_SIZE, 65536, 4096, 65536);
      db.exec('PRAGMA page_size = ' + pageSize);
    }
  } catch (e) { console.error('page_size:', e.message); }
  const pragmas = [
    'PRAGMA journal_mode = WAL',          // concurrent readers while one writer works
    'PRAGMA foreign_keys = ON',
    'PRAGMA busy_timeout = 15000',        // wait instead of erroring when the single writer is busy
    'PRAGMA synchronous = NORMAL',        // durable with WAL, far fewer fsyncs than FULL
    'PRAGMA temp_store = MEMORY',         // sorts / temp b-trees in RAM
    'PRAGMA cache_size = ' + (-cacheMB * 1024),
    'PRAGMA mmap_size = ' + (mmapMB * 1048576),
    'PRAGMA wal_autocheckpoint = 2000',   // checkpoint every ~8MB of WAL
    'PRAGMA threads = ' + Math.max(0, (os.cpus().length || 1) - 1), // use spare cores for big sorts
    'PRAGMA foreign_keys = ON'
  ];
  for (const p of pragmas) { try { db.exec(p); } catch (e) { console.error('pragma failed:', p, e.message); } }
  return { cacheMB, mmapMB };
}

function clampInt(envVal, def, lo, hi) {
  let n = Number(envVal);
  if (!Number.isFinite(n) || n <= 0) n = def;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

// ---------------------------------------------------------------------------
// 2. Indexes — bounded, index-ordered access for every hot list/search path
// ---------------------------------------------------------------------------
const INDEXES = [
  // default list ordering (ORDER BY name LIMIT 500 → index walk, no sort of the whole table)
  'CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name)',
  'CREATE INDEX IF NOT EXISTS idx_objects_name ON objects(name)',
  // foreign keys used by list sub-queries and joins
  'CREATE INDEX IF NOT EXISTS idx_objects_customer ON objects(customer_id)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_customer ON workorders(customer_id)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_object ON workorders(object_id)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_status ON workorders(status)',
  'CREATE INDEX IF NOT EXISTS idx_wo_entries_wo ON wo_entries(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_wo_materials_wo ON wo_materials(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_womech_user ON workorder_mechanics(user_id)',
  'CREATE INDEX IF NOT EXISTS idx_appt_wo ON appointments(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_appt_user_start ON appointments(user_id, start)',
  'CREATE INDEX IF NOT EXISTS idx_appt_start ON appointments(start)',
  'CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes(customer_id)',
  'CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_object ON invoices(object_id)',
  'CREATE INDEX IF NOT EXISTS idx_quotes_object ON quotes(object_id)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_wo ON invoices(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_quotes_wo ON quotes(workorder_id)',
  'CREATE INDEX IF NOT EXISTS idx_banktx_invoice ON bank_transactions(invoice_id)',
  'CREATE INDEX IF NOT EXISTS idx_banktx_date ON bank_transactions(booking_date)',
  // document-number generation (nextNumber uses a trailing-wildcard LIKE — index-usable)
  'CREATE INDEX IF NOT EXISTS idx_customers_number ON customers(number)',
  'CREATE INDEX IF NOT EXISTS idx_workorders_number ON workorders(number)',
  'CREATE INDEX IF NOT EXISTS idx_quotes_number ON quotes(number)',
  'CREATE INDEX IF NOT EXISTS idx_invoices_number ON invoices(number)',
  // direct code / barcode lookups
  'CREATE INDEX IF NOT EXISTS idx_objects_code ON objects(code)',
  'CREATE INDEX IF NOT EXISTS idx_items_code ON items(code)',
  'CREATE INDEX IF NOT EXISTS idx_items_ean ON items(ean)',
  // items default ordering for the active catalogue (favorite DESC, category, name)
  'CREATE INDEX IF NOT EXISTS idx_items_active_sort ON items(favorite DESC, category, name) WHERE active=1'
];

function createIndexes(db) {
  for (const sql of INDEXES) { try { db.exec(sql); } catch (e) { console.error('index failed:', sql, e.message); } }
}

// ---------------------------------------------------------------------------
// 3. Full-text search (FTS5, external content + triggers)
// ---------------------------------------------------------------------------
// Each entry: fts table name, base table, and the columns to index. The base tables all use
// `id INTEGER PRIMARY KEY` so rowid === id, which external-content FTS5 requires.
const FTS = [
  ['customers_fts', 'customers', ['name', 'number', 'contact', 'email', 'phone', 'address', 'zip', 'city', 'vat_number']],
  ['objects_fts', 'objects', ['name', 'code', 'object_type', 'address', 'zip', 'city', 'contact_name', 'brand', 'model', 'serial_number']],
  ['items_fts', 'items', ['name', 'code', 'description', 'category', 'supplier', 'ean']],
  ['workorders_fts', 'workorders', ['number', 'title', 'description', 'reference', 'external_ref']],
  ['quotes_fts', 'quotes', ['number', 'subject', 'title']],
  ['invoices_fts', 'invoices', ['number', 'subject', 'title']]
];
const FTS_BY_TABLE = Object.fromEntries(FTS.map((f) => [f[1], f[0]]));

function buildFts(db) {
  // Probe once: is FTS5 compiled into this build of node:sqlite?
  try {
    db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS _fts_probe USING fts5(x)');
    db.exec('DROP TABLE IF EXISTS _fts_probe');
  } catch (e) {
    console.error('FTS5 not available, falling back to LIKE search:', e.message);
    _fts = false;
    return;
  }
  for (const [ftsTable, base, columns] of FTS) {
    try { ensureFtsTable(db, ftsTable, base, columns); } catch (e) { console.error('FTS build failed for', base, e.message); }
  }
  _fts = true;
}

function ensureFtsTable(db, ftsTable, base, columns) {
  const cols = columns.join(', ');
  const newVals = columns.map((c) => 'new.' + c).join(', ');
  const oldVals = columns.map((c) => 'old.' + c).join(', ');
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(ftsTable);
  if (!exists) {
    db.exec(`CREATE VIRTUAL TABLE ${ftsTable} USING fts5(${cols}, content='${base}', content_rowid='id', tokenize='unicode61 remove_diacritics 2');`);
  }
  // (Re)create the sync triggers idempotently so they always match the current column set.
  db.exec(`DROP TRIGGER IF EXISTS ${base}_fts_ai;
    DROP TRIGGER IF EXISTS ${base}_fts_ad;
    DROP TRIGGER IF EXISTS ${base}_fts_au;
    CREATE TRIGGER ${base}_fts_ai AFTER INSERT ON ${base} BEGIN
      INSERT INTO ${ftsTable}(rowid, ${cols}) VALUES (new.id, ${newVals});
    END;
    CREATE TRIGGER ${base}_fts_ad AFTER DELETE ON ${base} BEGIN
      INSERT INTO ${ftsTable}(${ftsTable}, rowid, ${cols}) VALUES ('delete', old.id, ${oldVals});
    END;
    CREATE TRIGGER ${base}_fts_au AFTER UPDATE ON ${base} BEGIN
      INSERT INTO ${ftsTable}(${ftsTable}, rowid, ${cols}) VALUES ('delete', old.id, ${oldVals});
      INSERT INTO ${ftsTable}(rowid, ${cols}) VALUES (new.id, ${newVals});
    END;`);
  // One-time backfill when the index holds fewer documents than the base table (fresh build, or a
  // database that gained rows before this module existed). IMPORTANT: for an external-content FTS5
  // table `COUNT(*)` reflects the *content* table, not the indexed documents, so it can never detect
  // a missing backfill. The true indexed-document count lives in the `<fts>_docsize` shadow table.
  // Rebuilding an index that is behind also prevents a trigger 'delete' from hitting a never-indexed
  // row, which would corrupt the index. 'rebuild' is atomic and fast.
  let indexed = 0;
  try { indexed = db.prepare(`SELECT COUNT(*) c FROM ${ftsTable}_docsize`).get().c; }
  catch { indexed = -1; } // docsize table absent → force a rebuild to be safe
  const baseCount = db.prepare(`SELECT COUNT(*) c FROM ${base}`).get().c;
  if (indexed < baseCount) {
    db.exec(`INSERT INTO ${ftsTable}(${ftsTable}) VALUES ('rebuild')`);
  }
}

// Turn a user's search box text into a safe FTS5 prefix query: each word becomes a prefix term and
// all words must match (implicit AND), e.g. "jansen amstel" -> `jansen* amstel*`. Returns null when
// there is nothing searchable (so the caller shows the default list or falls back to LIKE).
function ftsMatchExpr(term) {
  const toks = [...String(term || '').matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]);
  if (!toks.length) return null;
  return toks.map((t) => t + '*').join(' ');
}

// Build a WHERE fragment restricting `idExpr` (e.g. 'c.id') to FTS matches for `term`. The MATCH
// value is built only from letters/digits, so embedding it as a literal is injection-safe.
//
// The match set is capped WITHOUT `ORDER BY rank`: FTS5 then streams matches and stops at the cap,
// so even a very common word costs O(cap), not O(total matches). The caller's own ORDER BY (name /
// id) decides the displayed order, so relevance ranking would be discarded anyway. When a term
// matches fewer rows than the cap (the normal case) every match is returned.
function ftsClause(base, term, idExpr, cap = 2000) {
  if (!_fts) return null;
  const ftsTable = FTS_BY_TABLE[base];
  if (!ftsTable) return null;
  const m = ftsMatchExpr(term);
  if (!m) return null;
  return `${idExpr} IN (SELECT rowid FROM ${ftsTable} WHERE ${ftsTable} MATCH '${m}' LIMIT ${Math.max(1, cap | 0)})`;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------
function setup(db) {
  createIndexes(db);
  buildFts(db);
  // Query-planner statistics are ESSENTIAL at scale: without them SQLite falls back to full table
  // scans instead of driving searches from the (small) FTS/index match sets. analysis_limit caps how
  // much ANALYZE samples per index, so this stays fast even on a 100M-row database.
  try { db.exec('PRAGMA analysis_limit=400'); } catch {}
  try {
    const hasStats = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_stat1'").get()
      && db.prepare('SELECT 1 FROM sqlite_stat1 LIMIT 1').get();
    if (!hasStats) db.exec('ANALYZE');      // first build / freshly-upgraded database
  } catch (e) { console.error('ANALYZE failed:', e.message); }
  try { db.exec('PRAGMA optimize'); } catch {}
  // Keep statistics fresh as the database grows, without blocking startup.
  try {
    const t = setInterval(() => { try { db.exec('PRAGMA analysis_limit=400'); db.exec('PRAGMA optimize'); } catch {} }, 3600 * 1000);
    if (t.unref) t.unref();
  } catch {}
}

module.exports = { tune, setup, isFts, ftsClause, ftsMatchExpr };
