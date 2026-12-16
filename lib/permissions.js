// Permission catalog. Each role has defaults; the system administrator can override any of them per profile.
// Managing users/profiles and system settings is NOT a grantable permission: only the 'admin' role can do that.
const PERMISSIONS = [
  { group: 'Office modules', key: 'dashboard', label: 'Dashboard' },
  { group: 'Office modules', key: 'workorders.view', label: 'View all work orders' },
  { group: 'Office modules', key: 'workorders.edit', label: 'Create / edit work orders' },
  { group: 'Office modules', key: 'report.edit', label: 'Edit mechanic texts for the customer' },
  { group: 'Office modules', key: 'internal_notes.view', label: 'Read internal notes of mechanics' },
  { group: 'Office modules', key: 'planning.edit', label: 'Planning board (plan appointments)' },
  { group: 'Office modules', key: 'agendas.view', label: 'View agendas of all mechanics' },
  { group: 'Office modules', key: 'customers.view', label: 'View customers' },
  { group: 'Office modules', key: 'customers.edit', label: 'Create / edit customers' },
  { group: 'Office modules', key: 'objects.view', label: 'View objects / locations' },
  { group: 'Office modules', key: 'objects.edit', label: 'Create / edit objects / locations' },
  { group: 'Office modules', key: 'items.edit', label: 'Manage item database' },
  { group: 'Office modules', key: 'inventory', label: 'Inventory: view stock, book receipts / issues / counts' },
  { group: 'Office modules', key: 'picking', label: 'Order picking: scan work orders and items, pick and return stock' },
  { group: 'Finance', key: 'prices.view', label: 'See prices and amounts' },
  { group: 'Finance', key: 'quotes.view', label: 'View quotations' },
  { group: 'Finance', key: 'quotes.edit', label: 'Create / edit quotations' },
  { group: 'Finance', key: 'invoices.view', label: 'View invoices' },
  { group: 'Finance', key: 'invoices.edit', label: 'Create / edit invoices, register payments' },
  { group: 'Finance', key: 'bank', label: 'Bank (statement import, matching, SEPA)' },
  { group: 'Finance', key: 'purchasing', label: 'Purchasing: purchase orders and supplier invoices' },
  { group: 'Finance', key: 'bookkeeping', label: 'Bookkeeping: ledgers, VAT return, journal, revenue, payment batches' },
  { group: 'Finance', key: 'templates.edit', label: 'Edit layouts & templates' },
  { group: 'Finance', key: 'customers.hold', label: 'Put customers on payment hold / release them' },
  { group: 'Finance', key: 'hold.override', label: 'Still plan / quote for customers on hold' },
  { group: 'Office modules', key: 'measurements.edit', label: 'Edit measurements & technical data' },
  { group: 'Messages', key: 'chat', label: 'Use internal messages (chat)' },
  { group: 'Messages', key: 'chat.groups', label: 'Create group chats' },
  { group: 'Email & letters', key: 'email.send', label: 'Send emails to customers (invoices, reminders, confirmations, forwarding)' },
  { group: 'Email & letters', key: 'letters', label: 'Payment reminders: overdue popup and reminder letters' },
  { group: 'Email & letters', key: 'customer_forms', label: 'New customer forms: design, send and process' },
  { group: 'Other', key: 'archive', label: 'Archive and restore records' },
  { group: 'Other', key: 'manuals.edit', label: 'Write / edit manuals' },
  { group: 'Other', key: 'vault.view', label: 'Password vault: view passwords' },
  { group: 'Other', key: 'vault.edit', label: 'Password vault: add / change passwords' },
  { group: 'Other', key: 'import', label: 'Import data (CSV / Excel, e.g. from Admicom)' },
  { group: 'Other', key: 'delete', label: 'Delete records (customers, objects, work orders, documents)' },
  { group: 'Mechanic app', key: 'm.customer_contact', label: 'See customer phone / email' },
  { group: 'Mechanic app', key: 'm.colleagues', label: 'See what colleagues wrote on the same work order' },
  { group: 'Mechanic app', key: 'm.history', label: 'See history of the location' },
  { group: 'Mechanic app', key: 'm.materials', label: 'Register materials' },
  { group: 'Mechanic app', key: 'm.photos', label: 'Add photos / files' },
  { group: 'Mechanic app', key: 'm.sign', label: 'Let the customer sign' },
  { group: 'Mechanic app', key: 'm.measurements', label: 'Record measurements, settings, types & models' },
  { group: 'Mechanic app', key: 'm.vault', label: 'See codes & passwords shared for their locations' }
];
const ALL = PERMISSIONS.map((p) => p.key);
const MECH = ['m.customer_contact', 'm.colleagues', 'm.history', 'm.materials', 'm.photos', 'm.sign', 'm.measurements', 'm.vault', 'chat'];
const ROLE_DEFAULTS = {
  admin: ALL,
  // Allround office worker: all the basic office options (everything except deleting records and overriding payment holds)
  office: ALL.filter((k) => k !== 'delete' && k !== 'hold.override'),
  planner: ['dashboard', 'workorders.view', 'workorders.edit', 'report.edit', 'internal_notes.view', 'planning.edit', 'agendas.view', 'customers.view', 'customers.edit', 'objects.view', 'objects.edit', 'quotes.view', 'quotes.edit', 'prices.view', 'delete', 'measurements.edit', 'manuals.edit', 'vault.view', 'chat.groups', 'email.send', 'customer_forms', 'archive', 'inventory', 'picking', 'purchasing', ...MECH],
  administration: ALL.filter((k) => k !== 'planning.edit' && k !== 'hold.override'),
  // Calculator: makes quotations and calculations (items, prices, measurements, customers, objects)
  calculator: ['dashboard', 'workorders.view', 'customers.view', 'customers.edit', 'objects.view', 'objects.edit', 'items.edit', 'prices.view', 'quotes.view', 'quotes.edit', 'measurements.edit', 'templates.edit', 'chat', 'manuals.edit', 'email.send', 'customer_forms'],
  // Viewer: read-only overview, no editing
  viewer: ['dashboard', 'workorders.view', 'customers.view', 'objects.view', 'quotes.view', 'invoices.view', 'prices.view', 'agendas.view', 'chat'],
  mechanic: MECH
};
// roles that use the office interface (everything except a mechanic)
const OFFICE_ROLES = ['admin', 'office', 'planner', 'administration', 'calculator', 'viewer'];

function effectivePermissions(role, overridesJson) {
  const set = new Set(ROLE_DEFAULTS[role] || []);
  let o = {};
  try { o = JSON.parse(overridesJson || '{}') || {}; } catch {}
  for (const [k, v] of Object.entries(o)) { if (!ALL.includes(k)) continue; if (v) set.add(k); else set.delete(k); }
  if (role === 'admin') for (const k of ALL) set.add(k); // the system administrator can never lock themselves out
  return set;
}

module.exports = { PERMISSIONS, ROLE_DEFAULTS, OFFICE_ROLES, effectivePermissions };
