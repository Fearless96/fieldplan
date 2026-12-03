// Built-in "Object registration (sunscreen automation)" data sheet, modelled on the commissioning sheet used
// for Somfy / Driekleur-style installations: a building/assignment header, the controller check, three sensor
// zones with the full wind / wind-direction / sun / season / rain / frost / temperature settings, and findings.
// Seeded once (idempotent, matched by name) so it is available as a fillable data sheet AND as a print layout.
const FORM_NAME = 'Object registration (sunscreen automation)';

const yesno = { type: 'select', options: ['Yes', 'No'] };

function zone(n) {
  const k = (s) => `z${n}_${s}`;
  return [
    { key: k('h'), type: 'heading', label: `Sensor zone ${n}` },
    { key: k('name'), label: 'Zone name', type: 'text', width: 'half', help: 'e.g. North-east, South-west' },
    { key: k('present'), type: 'note', label: 'Sensors present in this zone:' },
    { key: k('has_suncell'), label: 'Sun cell', type: 'checkbox', width: 'third' },
    { key: k('has_wind'), label: 'Wind meter', type: 'checkbox', width: 'third' },
    { key: k('has_winddir'), label: 'Wind-direction meter', type: 'checkbox', width: 'third' },
    { key: k('has_rain'), label: 'Rain meter', type: 'checkbox', width: 'third' },
    { key: k('has_temp'), label: 'Temperature sensor', type: 'checkbox', width: 'third' },
    { key: k('wind_h'), type: 'heading', label: `Zone ${n} · Wind` },
    { key: k('wind_threshold'), label: 'Wind threshold', type: 'number', unit: 'm/s', width: 'third' },
    { key: k('wind_up'), label: 'Wind rise (opkom)', type: 'number', unit: 's', width: 'third' },
    { key: k('wind_down'), label: 'Wind drop (afval)', type: 'number', unit: 'min', width: 'third' },
    { key: k('wdir_threshold'), label: 'Wind-direction threshold', type: 'number', unit: 'm/s', width: 'third' },
    { key: k('wdir_angle'), label: 'Wind-direction angle', type: 'text', unit: '°', width: 'third', help: 'e.g. 315-135' },
    { key: k('wdir_up'), label: 'Direction rise', type: 'number', unit: 's', width: 'third' },
    { key: k('wdir_down'), label: 'Direction drop', type: 'number', unit: 'min', width: 'third' },
    { key: k('sun_h'), type: 'heading', label: `Zone ${n} · Sun` },
    { key: k('sun_max'), label: 'Sun max', type: 'number', unit: 'klux', width: 'third' },
    { key: k('sun_min'), label: 'Sun min', type: 'number', unit: 'klux', width: 'third' },
    { key: k('sun_down'), label: 'Sun down (neer)', type: 'number', unit: 'min', width: 'third' },
    { key: k('sun_up'), label: 'Sun up (op)', type: 'number', unit: 'min', width: 'third' },
    { key: k('season_h'), type: 'heading', label: `Zone ${n} · Season / rain / frost / temperature` },
    { key: k('season_active'), label: 'Season setting active', width: 'third', ...yesno },
    { key: k('season_from'), label: 'Season from', type: 'text', width: 'third' },
    { key: k('season_to'), label: 'Season to', type: 'text', width: 'third' },
    { key: k('timeblock'), label: 'Time block', type: 'text', width: 'half', help: 'e.g. Mon-Sun 22:00-06:00' },
    { key: k('rain_up'), label: 'Rain rise', type: 'number', unit: 's', width: 'third' },
    { key: k('rain_down'), label: 'Rain drop', type: 'number', unit: 'min', width: 'third' },
    { key: k('frost_up'), label: 'Frost rise', type: 'number', unit: 'min', width: 'third' },
    { key: k('frost_down'), label: 'Frost drop', type: 'number', unit: 'min', width: 'third' },
    { key: k('frost_temp'), label: 'Frost temperature', type: 'number', unit: '°C', width: 'third' },
    { key: k('temp_set'), label: 'Temperature set', type: 'number', unit: '°C', width: 'third' }
  ];
}

const FIELDS = [
  { key: 'hdr', type: 'note', label: 'Technical commissioning sheet for a building’s sunscreen automation. Always take photos.' },
  { key: 'work_address', label: 'Work address', type: 'text', width: 'full', required: true },
  { key: 'client', label: 'Client', type: 'text', width: 'half' },
  { key: 'signed_by', label: 'Signed by', type: 'text', width: 'half' },
  { key: 'mechanics', label: 'Mechanic(s) / team', type: 'text', width: 'half' },
  { key: 'exec_date', label: 'Date of execution', type: 'date', width: 'half' },
  { key: 'time_start', label: 'Start', type: 'text', width: 'third' },
  { key: 'time_end', label: 'Finish', type: 'text', width: 'third' },
  { key: 'contract_no', label: 'Contract no.', type: 'text', width: 'third' },
  { key: 'work_no', label: 'Work number', type: 'text', width: 'half' },

  { key: 'ctrl_h', type: 'heading', label: 'Controller (CONTROLE)' },
  { key: 'ctrl_brand', label: 'Brand / kind', type: 'text', width: 'half', help: 'e.g. Somfy' },
  { key: 'ctrl_type', label: 'Type', type: 'text', width: 'half', help: 'e.g. Touch Buco (4-zone)' },
  { key: 'ctrl_supplier', label: 'Supplier', type: 'text', width: 'half' },
  { key: 'ctrl_year', label: 'Year of construction', type: 'text', width: 'half' },
  { key: 'ctrl_serial', label: 'Serial number', type: 'text', width: 'half' },
  { key: 'ctrl_password', label: 'Password', type: 'text', width: 'half' },
  { key: 'sunscreen_type', label: 'Sunscreen type', type: 'text', width: 'half', help: 'e.g. Screen' },
  { key: 'floor_cabinets', label: 'Floor cabinets (EK)', type: 'text', width: 'half' },
  { key: 'hand_switches', label: 'Hand switches', type: 'text', width: 'half', help: 'e.g. Smoove RTS' },
  { key: 'control_facades', label: 'Control facades', type: 'text', width: 'half' },
  { key: 'relay_cabinets', label: 'Relay cabinets (RK)', type: 'text', width: 'half' },
  { key: 'relay_per_facade', label: 'Relay cabinets per facade', type: 'text', width: 'half' },
  { key: 'bmc_present', label: 'BMC present', width: 'third', ...yesno },
  { key: 'rsm_present', label: 'RSM present', width: 'third', ...yesno },
  { key: 'digital_connected', label: 'Digitally connected', width: 'third', ...yesno },

  { key: 'find_h', type: 'heading', label: 'Findings & advice' },
  { key: 'findings', label: 'Findings & advice', type: 'textarea', width: 'full' },
  { key: 'accessibility', label: 'Accessibility (note or sketch)', type: 'textarea', width: 'full' },

  ...zone(1), ...zone(2), ...zone(3)
];

function seed(db) {
  try {
    const exists = db.prepare('SELECT 1 FROM measurement_forms WHERE name=?').get(FORM_NAME);
    if (exists) return;
    const sort = (db.prepare('SELECT COALESCE(MAX(sort),0) m FROM measurement_forms').get().m || 0) + 1;
    db.prepare('INSERT INTO measurement_forms (name, description, fields_json, sort, sheet_title, signature_lines, color) VALUES (?,?,?,?,?,?,?)')
      .run(FORM_NAME, 'Full commissioning registration of a building’s sunscreen automation (controller + 3 sensor zones).',
        JSON.stringify(FIELDS), sort, 'Object registration', 1, '#2f6f4f');
    console.log('  Added the "Object registration" data sheet.');
  } catch (e) { console.error('seed object-registration form:', e.message); }
}

module.exports = { seed, FORM_NAME, FIELDS };
