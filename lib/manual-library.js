// Manufacturer manual library: links to the manuals the manufacturers publish themselves (found in November 2026).
// FieldPlan does not ship the PDFs (they are the manufacturers' documents); "Save offline copy" downloads a PDF
// from the manufacturer onto the main computer so mechanics can read it without connection.
// [folder path, title, url, language, description]
const S = 'Somfy', V = 'Vestamatic', W = 'WAREMA (incl. Optisol)', T = 'Tedsen';
const LIB = [
  [[S, 'Motors (tubular)'], 'Oximo io — installation guide (ref. 5015163C)', 'https://service.somfy.com/downloads/fr_v5/5015163coximo_io.pdf', 'FR / multilingual', 'Tubular motor for roller shutters with io-homecontrol: wiring, pairing the first control point and setting the end limits.'],
  [[S, 'Motors (tubular)'], 'Oximo 40 io — installation guide (ref. 5124482A)', 'https://service.somfy.com/downloads/fr_v5/5124482aoximo_40_io.pdf', 'multilingual (incl. NL)', 'Ø40 tubular motor io for roller shutters: installation, end limits and pairing.'],
  [[S, 'Motors (tubular)'], 'Oximo 50 io — installation guide', 'https://service.somfy.com/downloads/ro_v5/manualde_instalare_oximo_50_io_ro.pdf', 'RO', 'Ø50 tubular motor io. Only the Romanian edition was found online; the drawings and step order are the same as the other Oximo io guides.'],
  [[S, 'Remote controls & wall transmitters'], 'Telis 1 io — installation guide', 'https://service.somfy.com/downloads/fr_v5/telis1_io.pdf', 'FR / multilingual', 'One-channel io hand transmitter: adding and removing it on a motor, copying from Situo io.'],
  [[S, 'Remote controls & wall transmitters'], 'Telis Composio io — installation leaflet', 'https://service.somfy.com/downloads/cz_v5/leaftelis_composio_io_5050194b_ni_enesptel_ig.pdf', 'multilingual', 'Multi-channel io remote with display: first setup and pairing with motors and io receivers.'],
  [[S, 'Remote controls & wall transmitters'], 'Situo 5 io / RTS Pure — installation guide', 'https://service.somfy.com/downloads/fr_v5/5152226asituo_5_io_rts_pure.pdf', 'FR / EN / DE', 'Five-channel hand transmitter (io and RTS versions) for group and central control.'],
  [[S, 'Remote controls & wall transmitters'], 'Smoove io — guide', 'https://service.somfy.com/downloads/hr_v5/smooverts_smoove_io_en.pdf', 'EN', 'Touch wall switch: up, down, stop and the "my" favourite position.'],
  [[S, 'Remote controls & wall transmitters'], 'Centralis RTS / Telis 1 RTS / Telis 4 RTS — programming', 'https://service.somfy.com/downloads/ch_v5/ltrts.pdf', 'DE', 'RTS programming of Centralis RTS wall transmitters and Telis 1 / 4 RTS remotes.'],
  [[S, 'Receivers & controllers'], 'Universal Receiver RTS — installation', 'https://service.somfy.com/downloads/nam_v5/universalreceiver_rts.pdf', 'EN', 'RTS receiver for wired motors: wiring and programming.'],
  [[S, 'Sensors (wind / sun)'], 'Eolis io — wind sensor (Denmark edition)', 'https://service.somfy.com/downloads/dk_v5/manualeolis_io.pdf', 'DA', 'io wind sensor (also with Ondeis rain sensor); with TaHoma or Connexoon the instructions of that control point apply.'],
  [[S, 'Sensors (wind / sun)'], 'Eolis io — wind sensor (Spanish edition)', 'https://service.somfy.com/downloads/es_v5/instructionseolis_io_es.pdf', 'ES', 'io wind sensor: installation, pairing and threshold setting.'],
  [[S, 'Sensors (wind / sun)'], 'Eolis io — wind sensor (Italian edition)', 'https://service.somfy.com/downloads/it_v5/1816092eolis_io_im_it18.pdf', 'IT', 'io wind sensor: installation, pairing and threshold setting.'],
  [[S, 'Sensors (wind / sun)'], 'Eolis 3D WireFree io — programming', 'https://service.somfy.com/downloads/no_v5/forenkletprog._manual_eolis_3d_io.pdf', 'NO', 'Wireless vibration (wind) sensor for awnings: pairing with and deleting from the motor memory.'],
  [[S, 'Smart home & central control'], 'TaHoma switch / Rail-DIN S — compatibility list (12-2022)', 'https://service.somfy.com/downloads/pl_v5/tahomacompatibility_list_release_12.2022.pdf', 'EN', 'Which professionally installed io-homecontrol products work with TaHoma switch and the Rail-DIN S.'],
  [[S, 'Downloads & support'], 'Somfy projects — downloads (Centralis Uno IB, animeo, …)', 'https://somfy.com/projects/downloads', 'EN', 'Somfy download centre for project and building products (Centralis Uno IB / Centralis IB and more). Search there by product name or reference.'],
  [[S, 'Downloads & support'], 'Somfy UK — downloads (Izymo receivers / transmitters, …)', 'https://somfy.co.uk/projects/downloads', 'EN', 'Includes the Izymo Receiver on/off io and Izymo Transmitter io installation manuals.'],
  [[V, 'Motors'], 'VL-SMI-230-35 (10 Nm) — mounting instructions', 'https://vestamatic.com/wp-content/uploads/2026/07/01066431_VL-SMI-230-35_10Nm_D.pdf', 'DE', 'Vestaline SMI motor for roller shutters: installation, mounting and removal.'],
  [[V, 'Motors'], 'VL-MM-230-35 (6 Nm) — mounting instructions', 'https://vestamatic.com/wp-content/uploads/2026/04/01066000_VL-MM-230-35_6Nm_D.pdf', 'DE', 'M-Line mechanical end-limit motor: installation and end-limit setting.'],
  [[V, 'Controls & timers'], 'Touch Control (Art.-Nr. 01813500) — instructions', 'https://vestamatic.com/wp-content/uploads/2026/06/01813500_Touch-Control_D.pdf', 'DE', 'Time switch / control with touch display for roller shutters and awnings.'],
  [[V, 'Controls & timers'], 'UNI 12/22 — mounting and operating instructions', 'https://vestamatic.com/wp-content/uploads/2026/03/Manual_84300901-B1_Uni-22_01093310_DE_web.pdf', 'DE', 'Universal control unit: mounting, wiring and operation.'],
  [[V, 'Central controls & building'], 'Vesta Building Controller — 8-channel central control', 'https://vestamatic.com/wp-content/uploads/2026/06/VBC_DE_83500301-H1-1.pdf', 'DE', 'Central control for sun protection in larger buildings: mounting, wiring and configuration.'],
  [[V, 'Central controls & building'], 'IF SMI RS-485 DIN — interface', 'https://www.vestamatic.com/wp-content/uploads/2018/09/01092714_00.pdf', 'DE / GB', 'DIN-rail interface between SMI motors and an RS-485 bus.'],
  [[V, 'Wireless & app'], 'WIFI Centre VRS S — installation and app', 'https://vestamatic.com/wp-content/uploads/2026/06/WIFI-Centre-VRS-S_D-GB_85100221-G2.pdf', 'DE / GB', 'Wi-Fi gateway: hardware installation and setting up the app.'],
  [[W, 'Downloads & support'], 'WAREMA Smart Buildings — downloads', 'https://smartbuildings.warema.com/en/support/downloads.html', 'EN / DE', 'Official WAREMA download centre for control systems (WMS radio, KNX, climatronic, WebControl). Search by article number.'],
  [[W, 'WMS radio system'], 'WMS radio system — support and instruction videos', 'https://smartbuildings.warema.com/en/support/support-radio-systems.html', 'EN / DE', 'WAREMA support page for the WMS radio system with instruction videos for setting up transmitters, receivers and sensors.'],
  [[W, 'KNX'], 'KNX secure actuators — software manual', 'https://www.knx.org/devices/107/M-006B_H-001C-2_HP-FFDC-23-CB00_CI-2040768-1/nl-NL/download', 'NL', 'WAREMA KNX secure actuator manual (published via knx.org, valid from 1 November 2025), incl. textile blinds and window screens.'],
  [[T, 'Hand transmitters'], 'SKJ22MR / SKJ44MR — operating manual (third-party copy)', 'https://www.manualslib.de/manual/739733/Tedsen-Skj22Mr.html', 'DE', 'Multi-channel hand transmitters of the Teletaster K512 line (learn 2 or 4 codes from a master transmitter). Only a copy on ManualsLib was found; check the version with Tedsen (www.tedsen.com).', true]
];
// brands without manuals published online: a folder with an explanation, ready for your own PDFs
const EMPTY = [
  ['Halenco', 'No manuals of Halenco controls were found online. Add the manuals you receive from Halenco or your supplier here (New manual → attach the PDF).'],
  ['Zisco', 'No Zisco manuals were found online. Zisco motors are often sold under another brand name — check the label on the motor, and add the manuals from your supplier here.'],
  ['Defa Controls', 'No Defa Controls manuals were found online. Add the manuals from your supplier here (New manual → attach the PDF).'],
  [W, 'Optisol: no separate Optisol control manuals were found online. Use the WAREMA download centre in this folder, or add the manuals from your supplier.']
];
function bodyFor([path, title, url, lang, desc, thirdParty]) {
  const pdf = /\.pdf($|\?)/i.test(url);
  return `${desc}\n\n## ${pdf ? 'Official manual (PDF)' : 'Official download page'}\n- [${pdf ? 'Open the manual' : 'Open the page'}](${url})\n- Language: ${lang}\n- Source: ${thirdParty ? 'third-party copy (no official download found) — check the version with the manufacturer' : 'manufacturer website'}\n\n${pdf ? 'Tip: click **Save offline copy** to keep this PDF in FieldPlan, so mechanics can also read it without connection.' : 'Tip: download the manual you need and add it as an attachment to a manual in this folder.'}\n\nAlways check that the manual matches the exact type / reference on the product (io or RTS, motor size).`;
}
module.exports = { LIB, EMPTY, bodyFor };
