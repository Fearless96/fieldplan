// Database layer: schema, migrations and demo seed data (node:sqlite, no native build needed)
process.removeAllListeners('warning');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const { appDir } = require('./runtime');
const DATA_DIR = process.env.DATA_DIR || path.join(appDir, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
// a restore chosen in the app is applied here, before the database is opened
require('./backup').applyPendingRestore(DATA_DIR, process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads'));
const db = new DatabaseSync(path.join(DATA_DIR, 'fieldplan.db'));
// Aggressive SQLite tuning (uses a slice of system RAM) so the single synchronous thread stays fast
// at large scale. See lib/perf.js. Applied before any heavy query runs.
require('./perf').tune(db);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  email TEXT, phone TEXT,
  color TEXT DEFAULT '#2f6fb3',
  hourly_rate REAL DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings ( key TEXT PRIMARY KEY, value TEXT );

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT, name TEXT NOT NULL, contact TEXT, email TEXT, phone TEXT,
  address TEXT, zip TEXT, city TEXT, country TEXT DEFAULT 'NL',
  vat_number TEXT, coc_number TEXT, iban TEXT, bic TEXT,
  mandate_id TEXT, mandate_date TEXT,
  payment_days INTEGER DEFAULT 14,
  notes TEXT, created_at TEXT DEFAULT (datetime('now'))
);

-- Objects: a location / installation with all information about it
CREATE TABLE IF NOT EXISTS objects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  code TEXT, name TEXT NOT NULL, object_type TEXT,
  address TEXT, zip TEXT, city TEXT,
  contact_name TEXT, contact_phone TEXT, contact_email TEXT,
  brand TEXT, model TEXT, serial_number TEXT, install_date TEXT,
  maintenance_interval TEXT, next_maintenance TEXT, warranty_until TEXT,
  access_info TEXT, notes TEXT,
  custom_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);

-- Item database (articles / materials / labour)
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, name TEXT NOT NULL, description TEXT,
  category TEXT, unit TEXT DEFAULT 'pcs',
  price REAL DEFAULT 0, cost REAL DEFAULT 0, vat_rate REAL DEFAULT 21,
  stock REAL, supplier TEXT, ean TEXT,
  is_labour INTEGER DEFAULT 0, favorite INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  custom_json TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS workorders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  object_id INTEGER REFERENCES objects(id) ON DELETE SET NULL,
  quote_id INTEGER,
  title TEXT NOT NULL, description TEXT,
  order_type TEXT DEFAULT 'Repair',
  status TEXT DEFAULT 'new',
  priority TEXT DEFAULT 'normal',
  reference TEXT,
  signature_data TEXT, signed_name TEXT, signed_at TEXT, signed_remarks TEXT,
  invoice_id INTEGER,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS workorder_mechanics (
  workorder_id INTEGER REFERENCES workorders(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (workorder_id, user_id)
);
-- One entry per mechanic per visit. work_text = customer visible, internal_text = office only,
-- admin_text = edited version by the administration (replaces work_text on customer documents)
CREATE TABLE IF NOT EXISTS wo_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workorder_id INTEGER NOT NULL REFERENCES workorders(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  work_date TEXT, start_time TEXT, end_time TEXT,
  hours REAL DEFAULT 0, travel_hours REAL DEFAULT 0,
  work_text TEXT, internal_text TEXT, admin_text TEXT,
  admin_edited_by INTEGER, admin_edited_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS wo_materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workorder_id INTEGER NOT NULL REFERENCES workorders(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  description TEXT, qty REAL DEFAULT 1, unit TEXT,
  unit_price REAL DEFAULT 0, vat_rate REAL DEFAULT 21,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workorder_id INTEGER REFERENCES workorders(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start TEXT NOT NULL, end TEXT NOT NULL,
  title TEXT, notes TEXT, kind TEXT DEFAULT 'work',
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  stored_name TEXT NOT NULL, original_name TEXT NOT NULL,
  mime TEXT, size INTEGER, kind TEXT DEFAULT 'file',
  caption TEXT, meta_json TEXT DEFAULT '{}',
  uploaded_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_att_entity ON attachments(entity_type, entity_id);

-- Layout templates for quotations / invoices / work orders
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, doc_type TEXT NOT NULL DEFAULT 'quote',
  header_html TEXT, footer_html TEXT,
  intro_default TEXT, outro_default TEXT,
  primary_color TEXT DEFAULT '#1f4e8c', font_family TEXT DEFAULT 'Helvetica, Arial, sans-serif',
  font_size INTEGER DEFAULT 10,
  logo_attachment_id INTEGER, logo_position TEXT DEFAULT 'left', logo_width INTEGER DEFAULT 180,
  show_item_code INTEGER DEFAULT 1, show_vat_column INTEGER DEFAULT 1, show_unit INTEGER DEFAULT 1,
  show_signature_block INTEGER DEFAULT 1,
  address_position TEXT DEFAULT 'left',
  custom_css TEXT,
  is_default INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  object_id INTEGER REFERENCES objects(id) ON DELETE SET NULL,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  quote_date TEXT, valid_until TEXT, status TEXT DEFAULT 'draft',
  subject TEXT, intro TEXT, outro TEXT, internal_notes TEXT,
  workorder_id INTEGER, invoice_id INTEGER,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  object_id INTEGER REFERENCES objects(id) ON DELETE SET NULL,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  workorder_id INTEGER, quote_id INTEGER,
  invoice_date TEXT, due_date TEXT, status TEXT DEFAULT 'draft',
  subject TEXT, intro TEXT, outro TEXT, internal_notes TEXT,
  payment_method TEXT DEFAULT 'transfer',
  paid_amount REAL DEFAULT 0, paid_at TEXT,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
-- Shared line table for quotes and invoices
CREATE TABLE IF NOT EXISTS doc_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL, doc_id INTEGER NOT NULL,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  line_type TEXT DEFAULT 'item',
  code TEXT, description TEXT, qty REAL DEFAULT 1, unit TEXT,
  unit_price REAL DEFAULT 0, discount REAL DEFAULT 0, vat_rate REAL DEFAULT 21,
  sort INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_lines_doc ON doc_lines(doc_type, doc_id);

-- Bank integration
CREATE TABLE IF NOT EXISTS bank_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_date TEXT, amount REAL NOT NULL, currency TEXT DEFAULT 'EUR',
  counterparty_name TEXT, counterparty_iban TEXT,
  description TEXT, end_to_end_id TEXT,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  match_type TEXT, batch TEXT, source TEXT, fingerprint TEXT UNIQUE,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT, entity_id INTEGER, user_id INTEGER, action TEXT, details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// ---- migrations (safe to run on existing databases) ----
const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
if (!cols('users').includes('permissions')) db.exec("ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT '{}'");
if (!cols('users').includes('session_days')) db.exec('ALTER TABLE users ADD COLUMN session_days REAL');
if (!cols('sessions').includes('expires_at')) db.exec('ALTER TABLE sessions ADD COLUMN expires_at TEXT');
if (!cols('sessions').includes('user_agent')) db.exec('ALTER TABLE sessions ADD COLUMN user_agent TEXT');
db.exec("UPDATE sessions SET expires_at = datetime(created_at, '+7 days') WHERE expires_at IS NULL");
const addCol = (t, c, def) => { if (!cols(t).includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
// The user role used to be limited to four values by a CHECK constraint. Roles are now validated in the
// application (see ROLE_DEFAULTS), so existing databases drop that constraint by rebuilding the users table.
(function relaxUserRoleCheck() {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (!row || !/CHECK\s*\(\s*role\s+IN/i.test(row.sql)) return;
  const info = db.prepare('PRAGMA table_info(users)').all();
  const defs = info.map((c) => {
    let d = `"${c.name}" ${c.type || 'TEXT'}`;
    if (c.pk) d += ' PRIMARY KEY' + (String(c.type).toUpperCase() === 'INTEGER' ? ' AUTOINCREMENT' : '');
    else { if (c.notnull) d += ' NOT NULL'; if (c.dflt_value != null) d += ' DEFAULT (' + c.dflt_value + ')'; }
    if (c.name === 'username') d += ' UNIQUE';
    return d;
  });
  const colList = info.map((c) => `"${c.name}"`).join(',');
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN');
    db.exec(`CREATE TABLE users_new (${defs.join(', ')})`);
    db.exec(`INSERT INTO users_new (${colList}) SELECT ${colList} FROM users`);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
    db.exec('COMMIT');
    console.log('  Users table updated: more roles are now possible.');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} console.error('role migration failed:', e.message); }
  db.exec('PRAGMA foreign_keys=ON');
})();
addCol('users', 'must_change_password', 'INTEGER DEFAULT 0');
addCol('users', 'prefs_json', "TEXT DEFAULT '{}'");
addCol('customers', 'on_hold', 'INTEGER DEFAULT 0');
addCol('customers', 'hold_reason', 'TEXT');
addCol('customers', 'hold_since', 'TEXT');
addCol('customers', 'hold_by', 'INTEGER');
addCol('customers', 'hold_auto', 'INTEGER DEFAULT 0');
addCol('quotes', 'title', 'TEXT');
addCol('invoices', 'title', 'TEXT');
addCol('templates', 'doc_title', 'TEXT');
addCol('workorders', 'external_ref', 'TEXT');
addCol('customers', 'external_ref', 'TEXT');
addCol('objects', 'external_ref', 'TEXT');
// A separate planner note on an appointment, with a choice whether the mechanic may see it (0 = office only, 1 = shared)
addCol('appointments', 'planner_note', 'TEXT');
addCol('appointments', 'note_to_mechanic', 'INTEGER DEFAULT 0');
// Order picking / barcode scanning: a bound badge code per user (who is scanning), pick/return movements per
// work order, and connectors to external inventory systems.
addCol('users', 'badge_code', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS picks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workorder_id INTEGER REFERENCES workorders(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  qty REAL NOT NULL, mode TEXT NOT NULL DEFAULT 'pick',
  operator_id INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_picks_wo ON picks(workorder_id);
CREATE TABLE IF NOT EXISTS inventory_integrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  system TEXT, name TEXT, base_url TEXT, api_key TEXT,
  enabled INTEGER DEFAULT 0, config_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')), last_status TEXT
);`);
// give every existing user a unique scan badge code
for (const u of db.prepare("SELECT id FROM users WHERE badge_code IS NULL OR badge_code=''").all()) {
  db.prepare('UPDATE users SET badge_code=? WHERE id=?').run('FP-U' + u.id + '-' + require('crypto').randomBytes(3).toString('hex').toUpperCase(), u.id);
}
db.exec(`
CREATE TABLE IF NOT EXISTS measurement_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT,
  fields_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0
);
-- Technical data recorded by mechanics: measurements, settings, types and models (e.g. sunblind systems)
CREATE TABLE IF NOT EXISTS measurements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workorder_id INTEGER REFERENCES workorders(id) ON DELETE SET NULL,
  object_id INTEGER REFERENCES objects(id) ON DELETE CASCADE,
  form_id INTEGER REFERENCES measurement_forms(id) ON DELETE SET NULL,
  form_name TEXT, label TEXT,
  data_json TEXT NOT NULL DEFAULT '{}',
  customer_visible INTEGER DEFAULT 0,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_meas_obj ON measurements(object_id);
CREATE INDEX IF NOT EXISTS idx_meas_wo ON measurements(workorder_id);
`);
addCol('measurement_forms', 'sheet_title', 'TEXT');
addCol('measurement_forms', 'footer_note', 'TEXT');
addCol('measurement_forms', 'signature_lines', 'INTEGER DEFAULT 0');
addCol('measurement_forms', 'color', 'TEXT');
// A data sheet can be built on a scanned/blank document image: sheet_type 'scan' uses the uploaded
// background (an attachment id) and each field carries x/y/w percentage positions placed on the image.
addCol('measurement_forms', 'sheet_type', "TEXT DEFAULT 'fields'");
addCol('measurement_forms', 'background_attachment_id', 'INTEGER');

// A layout/template can be printed on top of an uploaded scanned/blank document (letterhead).
addCol('templates', 'background_attachment_id', 'INTEGER');

// Travel & parking on a work entry. travel_hours = travel time in hours; travel_items = number of
// flat travel charges (when the company bills travel as 1 item instead of per hour); parking_hours in
// quarters. Which travel style is used is a company setting (travel_mode).
addCol('wo_entries', 'parking_hours', 'REAL DEFAULT 0');
addCol('wo_entries', 'travel_items', 'REAL DEFAULT 0');

// A mechanic can record that the customer took a (printed/physical) copy of the work order.
addCol('workorders', 'copied_by_customer', 'INTEGER DEFAULT 0');
addCol('workorders', 'copied_at', 'TEXT');
addCol('workorders', 'copied_by', 'INTEGER');

// Live work timer: one running timer per user (quarter-hour rounded on stop, auto-stopped on signing).
db.exec(`CREATE TABLE IF NOT EXISTS active_timers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  workorder_id INTEGER NOT NULL REFERENCES workorders(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL
)`);

// Closed booking years: once a year is closed, invoices/quotes dated in it are locked (read-only).
db.exec(`CREATE TABLE IF NOT EXISTS year_closes (
  year INTEGER PRIMARY KEY,
  closed_at TEXT, closed_by INTEGER, note TEXT
)`);

const DEFAULT_SETTINGS = {
  company_name: 'Your Installation Company B.V.',
  company_address: 'Industrieweg 12',
  company_zip: '1234 AB',
  company_city: 'Amsterdam',
  company_phone: '020 123 4567',
  company_email: 'info@example.com',
  company_website: 'www.example.com',
  company_vat: 'NL001234567B01',
  company_coc: '12345678',
  company_iban: 'NL91ABNA0417164300',
  company_bic: 'ABNANL2A',
  sepa_creditor_id: 'NL00ZZZ123456780000',
  default_hourly_rate: '65',
  default_travel_rate: '45',
  default_vat: '21',
  quote_prefix: 'OFF',
  invoice_prefix: 'FAC',
  workorder_prefix: 'WB',
  customer_prefix: 'REL',
  quote_valid_days: '30',
  payment_days: '14',
  workday_start: '07:00',
  workday_end: '18:00',
  object_types: 'Central heating boiler,Heat pump,Air conditioning,Ventilation,Solar panels,Electrical installation,Plumbing,Other',
  order_types: 'Repair,Maintenance,Installation,Inspection,Malfunction,Project',
  item_categories: 'Labour,Heating,Plumbing,Electrical,Ventilation,Fittings,Small parts',
  object_custom_fields: 'Gas meter number,Pressure (bar),Filter type,Key location',
  item_custom_fields: 'Warehouse location,Min. stock',
  bank_match_tolerance: '0.01',
  session_days_mechanic: '7',
  session_days_office: '1',
  workorder_number_format: '{PREFIX}{YYYY}-{SEQ4}',
  quote_number_format: '{PREFIX}{YYYY}-{SEQ4}',
  invoice_number_format: '{PREFIX}{YYYY}-{SEQ4}',
  quote_title_default: 'Quotation',
  invoice_title_default: 'Invoice',
  hold_blocks_planning: '1',
  hold_blocks_quotes: '0',
  auto_hold_days: '0',
  auto_release_on_payment: '1',
  backup_interval_minutes: '1440',
  backup_keep_days: '30',
  backup_extra_dir: '',
  remote_mode: 'off',
  remote_token: '',
  public_url: ''
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
// v1.6: the standard backup schedule became once every 24 hours (installations that kept the old standard of 15 minutes move along once)
if (!db.prepare("SELECT 1 FROM settings WHERE key='backup_schedule_v16'").get()) {
  db.prepare("UPDATE settings SET value='1440' WHERE key='backup_interval_minutes' AND value='15'").run();
  db.prepare("INSERT OR IGNORE INTO settings (key,value) VALUES ('backup_schedule_v16','1')").run();
}
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, v);

// settings chosen in the desktop setup wizard (e.g. second backup location) are applied once
try {
  const init = JSON.parse(process.env.FIELDPLAN_INITIAL_SETTINGS || '{}');
  const setIfEmpty = db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value IS NULL OR settings.value=''");
  for (const [k, v] of Object.entries(init)) if (v) setIfEmpty.run(k, String(v));
} catch {}

function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

// Document numbers follow a customizable format, e.g. "{PREFIX}{YYYY}-{SEQ4}" → FAC2026-0001,
// "INV-{YY}{MM}-{SEQ3}" → INV-2611-001. The sequence restarts whenever the fixed part (prefix/date) changes.
const FORMAT_KEY = { workorders: 'workorder_number_format', quotes: 'quote_number_format', invoices: 'invoice_number_format' };
function formatNumber(format, prefix, seq, date = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return String(format || '{PREFIX}{YYYY}-{SEQ4}')
    .replace(/\{PREFIX\}/g, prefix || '').replace(/\{YYYY\}/g, date.getFullYear()).replace(/\{YY\}/g, String(date.getFullYear()).slice(2))
    .replace(/\{MM\}/g, p2(date.getMonth() + 1)).replace(/\{SEQ(\d?)\}/g, (_, w) => String(seq).padStart(Number(w) || 1, '0'));
}
function nextNumber(table, prefix) {
  const format = getSettings()[FORMAT_KEY[table]] || '{PREFIX}{YYYY}-{SEQ4}';
  const marker = '\u0000';
  const pattern = formatNumber(format, prefix, marker);
  const [before, after] = pattern.split(marker);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^' + esc(before) + '(\\d+)' + esc(after || '') + '$');
  let max = 0;
  for (const r of db.prepare(`SELECT number FROM ${table} WHERE number LIKE ?`).all(before.replace(/[%_]/g, '') + '%')) {
    const m = String(r.number).match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return formatNumber(format, prefix, max + 1);
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function seedTemplates() {
  db.prepare(`INSERT INTO templates (name,doc_type,header_html,footer_html,intro_default,outro_default,is_default) VALUES (?,?,?,?,?,?,1)`).run(
    'Standard quotation', 'quote',
    '<div style="text-align:right"><strong style="font-size:16px">{{company_name}}</strong><br>{{company_address}}<br>{{company_zip}} {{company_city}}<br>T {{company_phone}} &middot; {{company_email}}</div>',
    '<div style="text-align:center;font-size:8pt;color:#666;border-top:1px solid #ccc;padding-top:6px">{{company_name}} &middot; CoC {{company_coc}} &middot; VAT {{company_vat}} &middot; IBAN {{company_iban}} &middot; {{company_website}}</div>',
    'Dear {{customer_contact}},\n\nThank you for your inquiry. As agreed we are pleased to offer you the following quotation.',
    'This quotation is valid until {{valid_until}}. We hope to have made you a suitable offer and look forward to your order.\n\nKind regards,\n{{company_name}}');
  db.prepare(`INSERT INTO templates (name,doc_type,header_html,footer_html,intro_default,outro_default,is_default,show_signature_block) VALUES (?,?,?,?,?,?,1,0)`).run(
    'Standard invoice', 'invoice',
    '<div style="text-align:right"><strong style="font-size:16px">{{company_name}}</strong><br>{{company_address}}<br>{{company_zip}} {{company_city}}<br>T {{company_phone}} &middot; {{company_email}}</div>',
    '<div style="text-align:center;font-size:8pt;color:#666;border-top:1px solid #ccc;padding-top:6px">Please pay {{total}} before {{due_date}} to IBAN {{company_iban}} ({{company_bic}}) quoting invoice number {{number}}.<br>{{company_name}} &middot; CoC {{company_coc}} &middot; VAT {{company_vat}}</div>',
    'Dear {{customer_contact}},\n\nFor the work carried out we hereby invoice you as follows:', '');
  db.prepare(`INSERT INTO templates (name,doc_type,header_html,footer_html,is_default) VALUES (?,?,?,?,1)`).run(
    'Standard work order', 'workorder',
    '<div style="text-align:right"><strong style="font-size:16px">{{company_name}}</strong><br>{{company_address}}, {{company_zip}} {{company_city}}<br>T {{company_phone}}</div>',
    '<div style="text-align:center;font-size:8pt;color:#666;border-top:1px solid #ccc;padding-top:6px">{{company_name}} &middot; {{company_website}}</div>');

}

function seed() {
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count > 0) return;
  const hash = (p) => bcrypt.hashSync(p, 10);
  // Real installation (desktop app without "demo data"): only an administrator + standard layouts and labour items
  if (process.env.FIELDPLAN_DEMO === '0') {
    console.log('New installation: creating administrator account');
    db.prepare('INSERT INTO users (username,password_hash,name,role,color,must_change_password) VALUES (?,?,?,?,?,1)').run('admin', hash('admin'), 'Administrator', 'admin', '#444444');
    const insL = db.prepare('INSERT INTO items (code,name,category,unit,price,vat_rate,is_labour,favorite) VALUES (?,?,?,?,?,21,1,1)');
    insL.run('ARB-01', 'Labour mechanic', 'Labour', 'hour', 65); insL.run('ARB-02', 'Travel time', 'Labour', 'hour', 45); insL.run('ARB-03', 'Call-out charge', 'Labour', 'pcs', 39.5);
    for (const k of ['company_name', 'company_address', 'company_zip', 'company_city', 'company_phone', 'company_email', 'company_website', 'company_vat', 'company_coc', 'company_iban', 'company_bic', 'sepa_creditor_id'])
      db.prepare("UPDATE settings SET value='' WHERE key=?").run(k);
    db.prepare("UPDATE settings SET value='Your company' WHERE key='company_name'").run();
    seedTemplates();
    return;
  }
  console.log('Seeding demo data...');
  db.prepare("INSERT INTO settings (key,value) VALUES ('demo_mode','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  const insU = db.prepare('INSERT INTO users (username,password_hash,name,role,email,phone,color,hourly_rate) VALUES (?,?,?,?,?,?,?,?)');
  insU.run('admin', hash('admin123'), 'Office Admin', 'admin', 'admin@example.com', '', '#444444', 0);
  insU.run('planner', hash('planner123'), 'Petra Planner', 'planner', 'planning@example.com', '', '#7a4fb3', 0);
  insU.run('boekhouding', hash('admin123'), 'Anna Administration', 'administration', 'finance@example.com', '', '#888888', 0);
  insU.run('jan', hash('monteur123'), 'Jan de Vries', 'mechanic', 'jan@example.com', '06 1111 2222', '#2f8f5b', 65);
  insU.run('piet', hash('monteur123'), 'Piet Bakker', 'mechanic', 'piet@example.com', '06 3333 4444', '#d0782a', 65);
  insU.run('sanne', hash('monteur123'), 'Sanne Visser', 'mechanic', 'sanne@example.com', '06 5555 6666', '#2f6fb3', 70);

  const insC = db.prepare('INSERT INTO customers (number,name,contact,email,phone,address,zip,city,iban,payment_days,vat_number) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insC.run('REL-0001', 'Bakkerij Jansen', 'Mr. K. Jansen', 'info@bakkerijjansen.example', '020 555 1010', 'Dorpsstraat 1', '1111 AA', 'Amstelveen', 'NL20INGB0001234567', 14, '');
  insC.run('REL-0002', 'Woningcorporatie Thuis', 'Mrs. L. de Groot', 'beheer@thuis.example', '030 555 2020', 'Stationsplein 5', '3511 AB', 'Utrecht', 'NL69RABO0123456789', 30, 'NL123456789B01');
  insC.run('REL-0003', 'Fam. Pietersen', 'Mr. Pietersen', 'pietersen@mail.example', '06 1234 5678', 'Lindelaan 22', '2011 CD', 'Haarlem', 'NL44ABNA0555555555', 14, '');

  const insO = db.prepare('INSERT INTO objects (customer_id,code,name,object_type,address,zip,city,contact_name,contact_phone,brand,model,serial_number,install_date,maintenance_interval,next_maintenance,access_info,notes,custom_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  insO.run(1, 'OBJ-0001', 'Bakery - main boiler', 'Central heating boiler', 'Dorpsstraat 1', '1111 AA', 'Amstelveen', 'K. Jansen', '020 555 1010', 'Remeha', 'Calenta Ace 40', 'RH-2019-88231', '2019-03-14', '12 months', '2027-03-01', 'Back door via the alley. Ring bell twice.', 'Boiler room is in the basement.', JSON.stringify({ 'Gas meter number': 'G4-998812', 'Pressure (bar)': '1.6', 'Key location': 'Key box, code 4471' }));
  insO.run(2, 'OBJ-0002', 'Complex Oost - block A ventilation', 'Ventilation', 'Oosterstraat 10-48', '3512 CC', 'Utrecht', 'Caretaker Ahmed', '06 9999 0000', 'Itho Daalderop', 'CVE-S ECO', 'ITH-44120', '2016-09-01', '24 months', '2027-01-15', 'Roof access via staircase B, caretaker has key.', '', JSON.stringify({ 'Filter type': 'G4', 'Key location': 'Caretaker' }));
  insO.run(3, 'OBJ-0003', 'Pietersen - heat pump', 'Heat pump', 'Lindelaan 22', '2011 CD', 'Haarlem', 'Mr. Pietersen', '06 1234 5678', 'Daikin', 'Altherma 3 H HT', 'DK-771230', '2022-05-20', '12 months', '2027-05-20', '', 'Outdoor unit in back garden.', '{}');

  const insI = db.prepare('INSERT INTO items (code,name,category,unit,price,cost,vat_rate,is_labour,favorite,stock) VALUES (?,?,?,?,?,?,?,?,?,?)');
  insI.run('ARB-01', 'Labour mechanic', 'Labour', 'hour', 65, 0, 21, 1, 1, null);
  insI.run('ARB-02', 'Travel time', 'Labour', 'hour', 45, 0, 21, 1, 1, null);
  insI.run('ARB-03', 'Call-out charge', 'Labour', 'pcs', 39.5, 0, 21, 1, 1, null);
  insI.run('CV-100', 'Expansion vessel 18L', 'Heating', 'pcs', 79.95, 42, 21, 0, 0, 6);
  insI.run('CV-101', 'Pressure relief valve 3 bar', 'Heating', 'pcs', 24.5, 9.8, 21, 0, 1, 20);
  insI.run('CV-102', 'Ignition electrode Remeha', 'Heating', 'pcs', 38.0, 16.5, 21, 0, 1, 12);
  insI.run('LO-200', 'Copper pipe 15mm', 'Plumbing', 'm', 6.75, 2.9, 21, 0, 0, 120);
  insI.run('LO-201', 'Compression coupling 15mm', 'Fittings', 'pcs', 3.95, 1.1, 21, 0, 1, 200);
  insI.run('VE-300', 'Ventilation filter G4 set', 'Ventilation', 'set', 29.95, 11, 21, 0, 1, 30);
  insI.run('EL-400', 'Thermostat Honeywell T6', 'Electrical', 'pcs', 189.0, 112, 21, 0, 0, 4);

  seedTemplates();

  const today = new Date();
  const workday = (n) => { const x = new Date(today); while ([0, 6].includes(x.getDay())) x.setDate(x.getDate() + 1); while (n > 0) { x.setDate(x.getDate() + 1); if (![0, 6].includes(x.getDay())) n--; } return x; };
  const d = (offset, h, m = 0) => { const x = workday(offset); x.setHours(h, m, 0, 0); return toLocalISO(x); };
  const insW = db.prepare('INSERT INTO workorders (number,customer_id,object_id,title,description,order_type,status,priority,created_by) VALUES (?,?,?,?,?,?,?,?,1)');
  const y = today.getFullYear();
  insW.run(`WB${y}-0001`, 1, 1, 'Boiler shows error E04', 'Customer reports the boiler stops regularly with error E04. Please check ignition.', 'Malfunction', 'planned', 'high');
  insW.run(`WB${y}-0002`, 2, 2, 'Annual maintenance ventilation block A', 'Replace filters, clean fans, measure flow rates.', 'Maintenance', 'planned', 'normal');
  insW.run(`WB${y}-0003`, 3, 3, 'Heat pump making noise', 'Outdoor unit making a rattling noise at night.', 'Repair', 'new', 'normal');
  insW.run(`WB${y}-0004`, 1, 1, 'Maintenance boiler 2025', 'Yearly maintenance.', 'Maintenance', 'completed', 'normal');
  const insWM = db.prepare('INSERT INTO workorder_mechanics (workorder_id,user_id) VALUES (?,?)');
  insWM.run(1, 4); insWM.run(1, 5); insWM.run(2, 5); insWM.run(2, 6); insWM.run(4, 4);
  const insA = db.prepare('INSERT INTO appointments (workorder_id,user_id,start,end,title,created_by) VALUES (?,?,?,?,?,2)');
  insA.run(1, 4, d(0, 8), d(0, 11), 'Boiler shows error E04');
  insA.run(1, 5, d(0, 9), d(0, 11), 'Boiler shows error E04');
  insA.run(2, 5, d(1, 8), d(1, 16), 'Annual maintenance ventilation block A');
  insA.run(2, 6, d(1, 8), d(1, 16), 'Annual maintenance ventilation block A');
  insA.run(null, 6, d(2, 8), d(2, 17), 'Training F-gas');
  db.prepare("UPDATE appointments SET kind='absence' WHERE workorder_id IS NULL").run();

  const hist = new Date(today); hist.setMonth(hist.getMonth() - 10);
  const hd = hist.toISOString().slice(0, 10);
  db.prepare('INSERT INTO wo_entries (workorder_id,user_id,work_date,start_time,end_time,hours,travel_hours,work_text,internal_text) VALUES (?,?,?,?,?,?,?,?,?)').run(
    4, 4, hd, '08:30', '10:00', 1.5, 0.5, 'Annual maintenance carried out. Burner cleaned, flue gas measured (CO 18 ppm), system pressure topped up to 1.6 bar.', 'Heat exchanger starts to show some scaling — advise replacing within 2 years. Customer was not very interested.');
  db.prepare('INSERT INTO wo_materials (workorder_id,user_id,item_id,description,qty,unit,unit_price) VALUES (4,4,6,?,1,?,38)').run('Ignition electrode Remeha', 'pcs');
  db.prepare("UPDATE workorders SET signed_name='K. Jansen', signed_at=?, completed_at=? WHERE id=4").run(hd + ' 10:05', hd + ' 10:05');
}

function toLocalISO(x) {
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}

seed();

// Default measurement forms (sunblind systems etc.); editable by the administrator
if (db.prepare('SELECT COUNT(*) c FROM measurement_forms').get().c === 0) {
  const f = (label, type = 'text', extra = {}) => ({ label, type, ...extra });
  const common = [f('Brand'), f('Type / model'), f('Serial number')];
  const forms = [
    ['Awning (folding arm / cassette)', [f('Location / façade'), ...common, f('Width', 'number', { unit: 'mm' }), f('Projection', 'number', { unit: 'mm' }), f('Mounting height', 'number', { unit: 'mm' }),
      f('Inclination', 'number', { unit: '°' }), f('Mounting', 'select', { options: ['Wall', 'Ceiling', 'Rafter', 'Top/front'] }), f('Operation', 'select', { options: ['Motor (radio)', 'Motor (wired)', 'Crank', 'Smart home'] }),
      f('Motor brand / type'), f('Motor torque', 'number', { unit: 'Nm' }), f('Upper end limit set', 'checkbox'), f('Lower end limit set', 'checkbox'), f('Remote / channel'),
      f('Wind sensor', 'select', { options: ['None', 'Yes - set', 'Yes - not set'] }), f('Sun sensor', 'select', { options: ['None', 'Yes - set', 'Yes - not set'] }), f('Fabric code / colour'), f('Frame colour (RAL)'), f('Remarks', 'textarea')]],
    ['Roller shutter', [f('Location / window'), ...common, f('Width', 'number', { unit: 'mm' }), f('Height', 'number', { unit: 'mm' }), f('Box size', 'number', { unit: 'mm' }),
      f('Slat type / profile'), f('Operation', 'select', { options: ['Motor (radio)', 'Motor (wired)', 'Strap', 'Crank'] }), f('Motor brand / type'), f('Upper end limit set', 'checkbox'), f('Lower end limit set', 'checkbox'),
      f('Obstacle detection', 'checkbox'), f('Remote / channel'), f('Colour'), f('Remarks', 'textarea')]],
    ['Screen / zip screen', [f('Location / window'), ...common, f('Width', 'number', { unit: 'mm' }), f('Height', 'number', { unit: 'mm' }), f('Guide type', 'select', { options: ['Zip', 'Cable', 'Rail'] }),
      f('Fabric code / colour'), f('Operation', 'select', { options: ['Motor (radio)', 'Motor (wired)', 'Crank'] }), f('Motor brand / type'), f('End limits set', 'checkbox'), f('Remote / channel'), f('Sun/wind sensor'), f('Remarks', 'textarea')]],
    ['Venetian / indoor blind', [f('Location / window'), ...common, f('Width', 'number', { unit: 'mm' }), f('Height', 'number', { unit: 'mm' }), f('Slat width', 'number', { unit: 'mm' }), f('Mounting', 'select', { options: ['In reveal', 'On frame', 'On wall', 'Ceiling'] }), f('Operation side', 'select', { options: ['Left', 'Right'] }), f('Colour'), f('Remarks', 'textarea')]],
    ['General measurement / settings', [f('Location'), ...common, f('Measurement 1'), f('Measurement 2'), f('Measurement 3'), f('Settings', 'textarea'), f('Remarks', 'textarea')]]
  ];
  const ins = db.prepare('INSERT INTO measurement_forms (name, fields_json, sort) VALUES (?,?,?)');
  forms.forEach(([n, fl], i) => ins.run(n, JSON.stringify(fl.map((x, j) => ({ key: 'f' + (j + 1), ...x }))), i));
}
// Built-in "Object registration (sunscreen automation)" data sheet (idempotent; safe to add to existing databases)
try { require('./seed-forms').seed(db); } catch (e) { console.error('seed-forms:', e.message); }

// Indexes + full-text search (FTS5) for scalable search/lists. Runs after all tables exist and after
// seeding, so the one-time FTS backfill covers any rows created above. Additive and idempotent.
try { require('./perf').setup(db); } catch (e) { console.error('perf setup:', e.message); }

module.exports = { db, getSettings, nextNumber, formatNumber, tx, DATA_DIR, toLocalISO };
