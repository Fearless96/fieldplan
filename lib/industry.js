// Company type ("industry") profiles — chosen once on the main computer during the first setup.
// A profile fills the lists (work order types, object types, item categories, extra fields), adds a starter
// item database and suitable data sheets. Everything stays editable afterwards.
// Content is provided in English and Dutch (falls back to English for the other languages).

const INDUSTRIES = {
  landscaping: { en: 'Landscaping / gardening', nl: 'Hoveniers / groenvoorziening' },
  installer: { en: 'Installer (heating, plumbing, electrical)', nl: 'Installateur (verwarming, sanitair, elektra)' },
  it: { en: 'IT services', nl: 'IT-dienstverlening' },
  sunblind: { en: 'Sunblind control (relay boxes, motor controllers)', nl: 'Zonweringsbesturing (relaisboxen, motorsturingen)' },
  other: { en: 'Other', nl: 'Anders' }
};

// [en, nl] pairs
const P = {
  landscaping: {
    object_types: [['Garden', 'Tuin'], ['Park / public green', 'Park / openbaar groen'], ['Lawn / turf', 'Gazon'], ['Irrigation system', 'Beregeningsinstallatie'], ['Pond / water feature', 'Vijver / waterpartij'], ['Paving / terrace', 'Bestrating / terras'], ['Trees & hedges', 'Bomen & hagen'], ['Other', 'Overig']],
    order_types: [['Maintenance', 'Onderhoud'], ['Mowing', 'Maaien'], ['Pruning', 'Snoeien'], ['Planting', 'Beplanting'], ['Construction', 'Aanleg'], ['Irrigation service', 'Beregening service'], ['Winter service', 'Winterdienst'], ['Quotation visit', 'Offertebezoek']],
    item_categories: [['Labour', 'Arbeid'], ['Machines', 'Machines'], ['Plants', 'Planten'], ['Trees & shrubs', 'Bomen & heesters'], ['Soil & compost', 'Grond & compost'], ['Paving & stones', 'Bestrating & stenen'], ['Irrigation', 'Beregening'], ['Fertilizer & care', 'Bemesting & verzorging']],
    object_custom_fields: [['Surface (m²)', 'Oppervlakte (m²)'], ['Soil type', 'Grondsoort'], ['Water connection', 'Wateraansluiting'], ['Access for machines', 'Toegang voor machines'], ['Green waste removal', 'Afvoer groenafval']],
    item_custom_fields: [['Plant size / pot', 'Maat / pot'], ['Season', 'Seizoen']],
    items: [
      ['GRN-ARB', ['Labour gardener', 'Arbeid hovenier'], 'Labour', 'hour', 1], ['GRN-MOW', ['Ride-on mower incl. operator', 'Zitmaaier incl. bediening'], 'Machines', 'hour', 1], ['GRN-EXC', ['Mini excavator incl. operator', 'Minigraver incl. bediening'], 'Machines', 'hour', 1],
      ['GRN-WASTE', ['Green waste removal', 'Afvoer groenafval'], 'Labour', 'm³', 0], ['GRN-SOIL', ['Garden soil', 'Tuinaarde'], 'Soil & compost', 'm³', 0], ['GRN-COMP', ['Compost', 'Compost'], 'Soil & compost', 'm³', 0],
      ['GRN-MULCH', ['Bark mulch', 'Boomschors'], 'Soil & compost', 'm³', 0], ['GRN-SEED', ['Grass seed', 'Graszaad'], 'Plants', 'kg', 0], ['GRN-TURF', ['Turf (rolled lawn)', 'Graszoden'], 'Plants', 'm²', 0],
      ['GRN-PAVE', ['Paving stones', 'Straatstenen'], 'Paving & stones', 'm²', 0], ['GRN-EDGE', ['Garden edging', 'Opsluitband'], 'Paving & stones', 'm', 0], ['GRN-SAND', ['Paving sand', 'Straatzand'], 'Paving & stones', 'm³', 0],
      ['GRN-DRIP', ['Drip irrigation line', 'Druppelslang'], 'Irrigation', 'm', 0], ['GRN-SPRK', ['Pop-up sprinkler', 'Pop-up sproeier'], 'Irrigation', 'pcs', 0], ['GRN-IRCT', ['Irrigation controller', 'Beregeningscomputer'], 'Irrigation', 'pcs', 0],
      ['GRN-FERT', ['Lawn fertilizer', 'Gazonmest'], 'Fertilizer & care', 'kg', 0], ['GRN-HEDGE', ['Hedge plants', 'Haagplanten'], 'Trees & shrubs', 'pcs', 0], ['GRN-TREE', ['Tree (standard)', 'Boom (hoogstam)'], 'Trees & shrubs', 'pcs', 0]
    ],
    forms: [
      [['Garden survey', 'Tuinopname'], [[['Location', 'Locatie'], 'heading'], [['Surface', 'Oppervlakte'], 'number', 'm²', 'half'], [['Soil type', 'Grondsoort'], 'select', null, 'half', [['Clay', 'Klei'], ['Sand', 'Zand'], ['Peat', 'Veen'], ['Mixed', 'Gemengd']]],
        [['Sun exposure', 'Zonligging'], 'select', null, 'half', [['Full sun', 'Volle zon'], ['Partial shade', 'Halfschaduw'], ['Shade', 'Schaduw']]], [['Drainage OK', 'Afwatering in orde'], 'checkbox', null, 'half'],
        [['Present', 'Aanwezig'], 'heading'], [['Lawn (m²)', 'Gazon (m²)'], 'number', null, 'third'], [['Paving (m²)', 'Bestrating (m²)'], 'number', null, 'third'], [['Hedges (m)', 'Hagen (m)'], 'number', null, 'third'],
        [['Trees (number)', 'Bomen (aantal)'], 'number', null, 'half'], [['Irrigation present', 'Beregening aanwezig'], 'checkbox', null, 'half'], [['Customer wishes', 'Wensen klant'], 'textarea'], [['Remarks', 'Opmerkingen'], 'textarea']]],
      [['Irrigation system check', 'Controle beregeningsinstallatie'], [[['Controller brand / type', 'Merk / type computer'], 'text', null, 'half'], [['Number of zones', 'Aantal zones'], 'number', null, 'half'],
        [['Water pressure', 'Waterdruk'], 'number', 'bar', 'third'], [['Rain sensor', 'Regensensor'], 'checkbox', null, 'third'], [['Leaks found', 'Lekkage gevonden'], 'checkbox', null, 'third'],
        [['Nozzles adjusted', 'Sproeiers afgesteld'], 'checkbox', null, 'half'], [['Winterized (drained)', 'Winterklaar (afgetapt)'], 'checkbox', null, 'half'], [['Program / schedule', 'Programma / schema'], 'textarea'], [['Remarks', 'Opmerkingen'], 'textarea']]]
    ]
  },
  installer: {
    object_types: [['Central heating boiler', 'CV-ketel'], ['Heat pump', 'Warmtepomp'], ['Air conditioning', 'Airco'], ['Ventilation', 'Ventilatie'], ['Solar panels', 'Zonnepanelen'], ['Electrical installation', 'Elektrische installatie'], ['Plumbing', 'Sanitair / leidingwerk'], ['Other', 'Overig']],
    order_types: [['Repair', 'Reparatie'], ['Maintenance', 'Onderhoud'], ['Installation', 'Installatie'], ['Inspection', 'Inspectie'], ['Malfunction', 'Storing'], ['Project', 'Project']],
    item_categories: [['Labour', 'Arbeid'], ['Heating', 'Verwarming'], ['Plumbing', 'Sanitair'], ['Electrical', 'Elektra'], ['Ventilation', 'Ventilatie'], ['Fittings', 'Fittingen'], ['Small parts', 'Klein materiaal']],
    object_custom_fields: [['Gas meter number', 'Gasmeternummer'], ['Pressure (bar)', 'Druk (bar)'], ['Filter type', 'Filtertype'], ['Key location', 'Sleutellocatie']],
    item_custom_fields: [['Warehouse location', 'Magazijnlocatie'], ['Min. stock', 'Min. voorraad']],
    items: [],
    forms: [
      [['Boiler / heating service', 'Onderhoud CV / verwarming'], [[['Appliance', 'Toestel'], 'heading'], [['Brand', 'Merk'], 'text', null, 'third'], [['Type / model', 'Type / model'], 'text', null, 'third'], [['Serial number', 'Serienummer'], 'text', null, 'third'],
        [['Measurements', 'Metingen'], 'heading'], [['CO', 'CO'], 'number', 'ppm', 'third'], [['CO2', 'CO2'], 'number', '%', 'third'], [['Flue gas temperature', 'Rookgastemperatuur'], 'number', '°C', 'third'],
        [['System pressure', 'Waterdruk installatie'], 'number', 'bar', 'third'], [['Gas pressure', 'Gasdruk'], 'number', 'mbar', 'third'], [['Safety devices checked', 'Beveiligingen gecontroleerd'], 'checkbox', null, 'third'],
        [['Burner cleaned', 'Brander gereinigd'], 'checkbox', null, 'half'], [['Siphon cleaned', 'Sifon gereinigd'], 'checkbox', null, 'half'], [['Advice', 'Advies'], 'textarea'], [['Remarks', 'Opmerkingen'], 'textarea']]]
    ]
  },
  it: {
    object_types: [['Workstation / PC', 'Werkplek / pc'], ['Laptop', 'Laptop'], ['Server', 'Server'], ['Network (router / switch)', 'Netwerk (router / switch)'], ['Wi-Fi access point', 'Wifi-accesspoint'], ['Firewall', 'Firewall'], ['Printer', 'Printer'], ['Phone system', 'Telefooncentrale'], ['CCTV / cameras', 'Camerasysteem'], ['Software / licence', 'Software / licentie'], ['Other', 'Overig']],
    order_types: [['Support ticket', 'Supportticket'], ['Remote support', 'Hulp op afstand'], ['On-site visit', 'Bezoek op locatie'], ['Installation', 'Installatie'], ['Maintenance', 'Onderhoud'], ['Project', 'Project'], ['Malfunction', 'Storing']],
    item_categories: [['Labour', 'Arbeid'], ['Hardware', 'Hardware'], ['Network', 'Netwerk'], ['Cabling', 'Bekabeling'], ['Licences & subscriptions', 'Licenties & abonnementen'], ['Accessories', 'Accessoires']],
    object_custom_fields: [['IP address', 'IP-adres'], ['MAC address', 'MAC-adres'], ['Asset tag', 'Assetnummer'], ['Operating system', 'Besturingssysteem'], ['User', 'Gebruiker'], ['Location in building', 'Locatie in gebouw']],
    item_custom_fields: [['Manufacturer part no.', 'Artikelnr. fabrikant'], ['Warranty (months)', 'Garantie (maanden)']],
    items: [
      ['IT-ARB', ['Labour IT engineer', 'Arbeid IT-specialist'], 'Labour', 'hour', 1], ['IT-REM', ['Remote support', 'Hulp op afstand'], 'Labour', 'hour', 1], ['IT-CALL', ['Call-out charge', 'Voorrijkosten'], 'Labour', 'pcs', 1],
      ['IT-CAT6', ['Network cable Cat6', 'Netwerkkabel Cat6'], 'Cabling', 'm', 0], ['IT-RJ45', ['RJ45 connector', 'RJ45-connector'], 'Cabling', 'pcs', 0], ['IT-PATCH', ['Patch cable', 'Patchkabel'], 'Cabling', 'pcs', 0],
      ['IT-WALL', ['Network wall outlet', 'Netwerkwandcontactdoos'], 'Cabling', 'pcs', 0], ['IT-SW8', ['Network switch 8-port', 'Netwerkswitch 8 poorten'], 'Network', 'pcs', 0], ['IT-AP', ['Wi-Fi access point', 'Wifi-accesspoint'], 'Network', 'pcs', 0],
      ['IT-SSD', ['SSD', 'SSD'], 'Hardware', 'pcs', 0], ['IT-RAM', ['Memory (RAM)', 'Geheugen (RAM)'], 'Hardware', 'pcs', 0], ['IT-UPS', ['UPS', 'UPS (noodstroom)'], 'Hardware', 'pcs', 0],
      ['IT-LIC', ['Software licence', 'Softwarelicentie'], 'Licences & subscriptions', 'pcs', 0], ['IT-BACKUP', ['Backup subscription (per month)', 'Back-upabonnement (per maand)'], 'Licences & subscriptions', 'month', 0]
    ],
    forms: [
      [['Device intake / asset', 'Apparaat-intake / asset'], [[['Device', 'Apparaat'], 'heading'], [['Brand', 'Merk'], 'text', null, 'third'], [['Model', 'Model'], 'text', null, 'third'], [['Serial number', 'Serienummer'], 'text', null, 'third'],
        [['Asset tag', 'Assetnummer'], 'text', null, 'third'], [['Operating system', 'Besturingssysteem'], 'text', null, 'third'], [['User', 'Gebruiker'], 'text', null, 'third'],
        [['Network', 'Netwerk'], 'heading'], [['IP address', 'IP-adres'], 'text', null, 'half'], [['MAC address', 'MAC-adres'], 'text', null, 'half'],
        [['Condition', 'Staat'], 'select', null, 'half', [['Good', 'Goed'], ['Damaged', 'Beschadigd'], ['Defective', 'Defect']]], [['Backup made', 'Back-up gemaakt'], 'checkbox', null, 'half'],
        [['Passwords are stored in the password vault, not here.', 'Wachtwoorden horen in de wachtwoordkluis, niet hier.'], 'note'], [['Remarks', 'Opmerkingen'], 'textarea']]],
      [['Network survey', 'Netwerkinventarisatie'], [[['Internet provider', 'Internetprovider'], 'text', null, 'half'], [['Connection speed', 'Snelheid verbinding'], 'text', 'Mbit/s', 'half'],
        [['Router / firewall', 'Router / firewall'], 'text', null, 'half'], [['Number of switches', 'Aantal switches'], 'number', null, 'half'], [['Number of access points', 'Aantal accesspoints'], 'number', null, 'half'],
        [['Network diagram available', 'Netwerktekening aanwezig'], 'checkbox', null, 'half'], [['VLANs / segments', 'VLANs / segmenten'], 'textarea'], [['Remarks', 'Opmerkingen'], 'textarea']]]
    ]
  },
  sunblind: {
    object_types: [['Awning / sunblind installation', 'Zonwering / knikarmscherm'], ['Roller shutters', 'Rolluiken'], ['Screens', 'Screens'], ['Venetian / indoor blinds', 'Jaloezieën / binnenzonwering'], ['Motor controller / relay box', 'Motorsturing / relaisbox'], ['Weather station / sensors', 'Weerstation / sensoren'], ['Smart home / building automation', 'Domotica / gebouwautomatisering'], ['Other', 'Overig']],
    order_types: [['Installation', 'Montage'], ['Programming', 'Programmeren'], ['Repair', 'Reparatie'], ['Malfunction', 'Storing'], ['Maintenance', 'Onderhoud'], ['Inspection', 'Inspectie'], ['Project', 'Project']],
    item_categories: [['Labour', 'Arbeid'], ['Motors', 'Motoren'], ['Receivers & relay boxes', 'Ontvangers & relaisboxen'], ['Motor controllers', 'Motorsturingen'], ['Transmitters / remote controls', 'Zenders / afstandsbedieningen'], ['Wall switches', 'Wandschakelaars'], ['Sensors & weather stations', 'Sensoren & weerstations'], ['Smart home / gateways', 'Domotica / gateways'], ['Cables & accessories', 'Kabels & toebehoren']],
    object_custom_fields: [['Controller brand / type', 'Merk / type sturing'], ['Number of motors', 'Aantal motoren'], ['Radio protocol', 'Radioprotocol'], ['Channel / group plan', 'Kanaal- / groepenplan'], ['Wind threshold (m/s)', 'Windgrens (m/s)'], ['Sun threshold (klux)', 'Zongrens (klux)'], ['Gateway / app account', 'Gateway / app-account']],
    item_custom_fields: [['Radio protocol', 'Radioprotocol'], ['Supplier article no.', 'Artikelnr. leverancier']],
    // [code, [en, nl], category, unit, isLabour, supplier]
    items: [
      ['ZB-ARB', ['Labour mechanic (sunblind control)', 'Arbeid monteur (zonweringsbesturing)'], 'Labour', 'hour', 1], ['ZB-PROG', ['Programming / commissioning', 'Programmeren / in bedrijf stellen'], 'Labour', 'hour', 1], ['ZB-CALL', ['Call-out charge', 'Voorrijkosten'], 'Labour', 'pcs', 1],
      // Somfy (product names as sold by Somfy)
      ['SOM-SIT1RTS', ['Somfy Situo 1 RTS hand transmitter', 'Somfy Situo 1 RTS handzender'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-SIT5RTS', ['Somfy Situo 5 RTS hand transmitter (5 channels)', 'Somfy Situo 5 RTS handzender (5 kanalen)'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-SIT1IO', ['Somfy Situo 1 io hand transmitter', 'Somfy Situo 1 io handzender'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-SIT5IO', ['Somfy Situo 5 io hand transmitter (5 channels)', 'Somfy Situo 5 io handzender (5 kanalen)'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-TEL4RTS', ['Somfy Telis 4 RTS hand transmitter', 'Somfy Telis 4 RTS handzender'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-NINAIO', ['Somfy Nina io hand transmitter', 'Somfy Nina io handzender'], 'Transmitters / remote controls', 'pcs', 0, 'Somfy'],
      ['SOM-SMORTS', ['Somfy Smoove Origin RTS wall transmitter', 'Somfy Smoove Origin RTS wandzender'], 'Wall switches', 'pcs', 0, 'Somfy'],
      ['SOM-SMOIO', ['Somfy Smoove io wall transmitter', 'Somfy Smoove io wandzender'], 'Wall switches', 'pcs', 0, 'Somfy'],
      ['SOM-INISUNO', ['Somfy Inis Uno wall switch (wired)', 'Somfy Inis Uno wandschakelaar (bedraad)'], 'Wall switches', 'pcs', 0, 'Somfy'],
      ['SOM-CENTUNO', ['Somfy Centralis Uno RTS receiver (1 motor)', 'Somfy Centralis Uno RTS ontvanger (1 motor)'], 'Receivers & relay boxes', 'pcs', 0, 'Somfy'],
      ['SOM-IZYMO', ['Somfy Izymo io micro receiver', 'Somfy Izymo io micro-ontvanger'], 'Receivers & relay boxes', 'pcs', 0, 'Somfy'],
      ['SOM-RTSRCV', ['Somfy RTS receiver / relay box (external)', 'Somfy RTS ontvanger / relaisbox (opbouw)'], 'Receivers & relay boxes', 'pcs', 0, 'Somfy'],
      ['SOM-ANIMEO', ['Somfy animeo IB+ motor controller (4 AC motors)', 'Somfy animeo IB+ motorsturing (4 AC-motoren)'], 'Motor controllers', 'pcs', 0, 'Somfy'],
      ['SOM-EOLIS', ['Somfy Eolis RTS wind sensor', 'Somfy Eolis RTS windsensor'], 'Sensors & weather stations', 'pcs', 0, 'Somfy'],
      ['SOM-EOLIS3D', ['Somfy Eolis 3D WireFree RTS vibration sensor', 'Somfy Eolis 3D WireFree RTS trillingssensor'], 'Sensors & weather stations', 'pcs', 0, 'Somfy'],
      ['SOM-SUNIS', ['Somfy Sunis WireFree sun sensor', 'Somfy Sunis WireFree zonnesensor'], 'Sensors & weather stations', 'pcs', 0, 'Somfy'],
      ['SOM-SOLIRIS', ['Somfy Soliris sun & wind sensor', 'Somfy Soliris zon- en windsensor'], 'Sensors & weather stations', 'pcs', 0, 'Somfy'],
      ['SOM-TAHOMA', ['Somfy TaHoma switch (smart home box)', 'Somfy TaHoma switch (domotica-box)'], 'Smart home / gateways', 'pcs', 0, 'Somfy'],
      ['SOM-OXIRTS', ['Somfy Oximo RTS tubular motor', 'Somfy Oximo RTS buismotor'], 'Motors', 'pcs', 0, 'Somfy'],
      ['SOM-OXIIO', ['Somfy Oximo io tubular motor', 'Somfy Oximo io buismotor'], 'Motors', 'pcs', 0, 'Somfy'],
      ['SOM-SUNEAIO', ['Somfy Sunea io awning motor', 'Somfy Sunea io zonweringsmotor'], 'Motors', 'pcs', 0, 'Somfy'],
      ['SOM-LT50', ['Somfy LT 50 tubular motor (wired)', 'Somfy LT 50 buismotor (bedraad)'], 'Motors', 'pcs', 0, 'Somfy'],
      // WAREMA
      ['WAR-WMSHS', ['WAREMA WMS hand transmitter', 'WAREMA WMS handzender'], 'Transmitters / remote controls', 'pcs', 0, 'WAREMA'],
      ['WAR-WMSWS', ['WAREMA WMS wall transmitter', 'WAREMA WMS wandzender'], 'Wall switches', 'pcs', 0, 'WAREMA'],
      ['WAR-WMSACT', ['WAREMA WMS actuator / receiver', 'WAREMA WMS actor / ontvanger'], 'Receivers & relay boxes', 'pcs', 0, 'WAREMA'],
      ['WAR-WEBCP', ['WAREMA WMS WebControl pro (gateway)', 'WAREMA WMS WebControl pro (gateway)'], 'Smart home / gateways', 'pcs', 0, 'WAREMA'],
      ['WAR-CLIMA', ['WAREMA climatronic control system', 'WAREMA climatronic besturingssysteem'], 'Motor controllers', 'pcs', 0, 'WAREMA'],
      ['WAR-WEATHER', ['WAREMA weather station (wind / sun / rain)', 'WAREMA weerstation (wind / zon / regen)'], 'Sensors & weather stations', 'pcs', 0, 'WAREMA'],
      // other brands: by component type — complete the exact type / article number from your supplier
      ...['Tedsen', 'Vestamatic', 'Halenco', 'Zisco', 'Optisol', 'Defa Controls'].flatMap((b) => {
        const k = b.replace(/\s/g, '').slice(0, 4).toUpperCase();
        return [
          [`${k}-HS`, [`${b} hand transmitter`, `${b} handzender`], 'Transmitters / remote controls', 'pcs', 0, b],
          [`${k}-WS`, [`${b} wall transmitter / switch`, `${b} wandzender / schakelaar`], 'Wall switches', 'pcs', 0, b],
          [`${k}-RCV`, [`${b} radio receiver / relay box`, `${b} radio-ontvanger / relaisbox`], 'Receivers & relay boxes', 'pcs', 0, b],
          [`${k}-MC`, [`${b} motor controller`, `${b} motorsturing`], 'Motor controllers', 'pcs', 0, b],
          [`${k}-SENS`, [`${b} wind / sun sensor`, `${b} wind- / zonsensor`], 'Sensors & weather stations', 'pcs', 0, b]
        ];
      }),
      ['ZB-CABLE', ['Motor cable 4×0.75 mm²', 'Motorkabel 4×0,75 mm²'], 'Cables & accessories', 'm', 0], ['ZB-JBOX', ['Junction box (IP65)', 'Lasdoos (IP65)'], 'Cables & accessories', 'pcs', 0], ['ZB-PLUG', ['Hirschmann plug set', 'Hirschmann stekkerset'], 'Cables & accessories', 'pcs', 0]
    ],
    forms: [
      [['Motor controller / relay box installation', 'Montage motorsturing / relaisbox'], [
        [['Controller', 'Sturing'], 'heading'], [['Location', 'Locatie'], 'text', null, 'half'], [['Brand', 'Merk'], 'select', null, 'half', [['Somfy', 'Somfy'], ['WAREMA', 'WAREMA'], ['Tedsen', 'Tedsen'], ['Vestamatic', 'Vestamatic'], ['Halenco', 'Halenco'], ['Zisco', 'Zisco'], ['Optisol', 'Optisol'], ['Defa Controls', 'Defa Controls'], ['Other', 'Anders']]],
        [['Type / model', 'Type / model'], 'text', null, 'third'], [['Serial number', 'Serienummer'], 'text', null, 'third'], [['Supply voltage', 'Voedingsspanning'], 'select', null, 'third', [['230 V AC', '230 V AC'], ['24 V DC', '24 V DC'], ['Other', 'Anders']]],
        [['Radio protocol', 'Radioprotocol'], 'select', null, 'half', [['Somfy RTS', 'Somfy RTS'], ['Somfy io-homecontrol', 'Somfy io-homecontrol'], ['WAREMA WMS', 'WAREMA WMS'], ['Wired', 'Bedraad'], ['Other', 'Anders']]], [['Number of channels', 'Aantal kanalen'], 'number', null, 'half'],
        [['Motors', 'Motoren'], 'heading'], [['Number of motors connected', 'Aantal aangesloten motoren'], 'number', null, 'third'], [['Motor brand / type', 'Merk / type motoren'], 'text', null, 'twothirds'],
        [['Channel / group plan (which motor on which channel)', 'Kanaal- / groepenplan (welke motor op welk kanaal)'], 'textarea'],
        [['Central / group control configured', 'Centrale / groepsbediening ingesteld'], 'checkbox', null, 'half'], [['End limits set on all motors', 'Eindafstellingen alle motoren ingesteld'], 'checkbox', null, 'half'],
        [['Sensors', 'Sensoren'], 'heading'], [['Wind sensor', 'Windsensor'], 'select', null, 'third', [['None', 'Geen'], ['Connected', 'Aangesloten'], ['Connected & tested', 'Aangesloten & getest']]],
        [['Wind threshold', 'Windgrens'], 'number', 'm/s', 'third'], [['Sun sensor', 'Zonnesensor'], 'select', null, 'third', [['None', 'Geen'], ['Connected', 'Aangesloten'], ['Connected & tested', 'Aangesloten & getest']]],
        [['Sun threshold', 'Zongrens'], 'number', 'klux', 'third'], [['Rain sensor', 'Regensensor'], 'checkbox', null, 'third'], [['Frost / temperature protection', 'Vorst- / temperatuurbeveiliging'], 'checkbox', null, 'third'],
        [['Check', 'Controle'], 'heading'], [['Wiring checked', 'Bedrading gecontroleerd'], 'checkbox', null, 'third'], [['Function test passed', 'Functietest geslaagd'], 'checkbox', null, 'third'], [['Customer instructed', 'Klant geïnstrueerd'], 'checkbox', null, 'third'],
        [['Remote controls handed over (number)', 'Aantal overhandigde zenders'], 'number', null, 'half'], [['App / gateway account set up', 'App / gateway-account ingesteld'], 'checkbox', null, 'half'], [['Remarks', 'Opmerkingen'], 'textarea']]]
    ]
  },
  other: { object_types: [], order_types: [], item_categories: [], object_custom_fields: [], item_custom_fields: [], items: [], forms: [] }
};

function applyIndustry(db, industry, language) {
  const prof = P[industry];
  if (!prof) throw new Error('Unknown company type');
  const L = (pair) => (Array.isArray(pair) ? (language === 'nl' ? pair[1] : pair[0]) : pair);
  const set = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const getS = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value || '';
  const catMap = Object.fromEntries((prof.item_categories || []).map((p) => [p[0], L(p)]));
  for (const key of ['object_types', 'order_types', 'item_categories', 'object_custom_fields', 'item_custom_fields']) {
    if (prof[key]?.length) set.run(key, prof[key].map(L).join(','));
  }
  const ins = db.prepare('INSERT INTO items (code,name,category,unit,price,vat_rate,is_labour,favorite,supplier,description) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const vat = Number(getS('default_vat')) || 21;
  const rate = Number(getS('default_hourly_rate')) || 0;
  let added = 0;
  for (const [code, name, cat, unit, labour, supplier] of prof.items || []) {
    if (db.prepare('SELECT 1 FROM items WHERE code=?').get(code)) continue;
    const note = supplier && !labour ? (language === 'nl' ? 'Controleer exact type, artikelnummer en prijs bij uw leverancier.' : 'Check the exact type, article number and price with your supplier.') : null;
    ins.run(code, L(name), catMap[cat] || cat, unit, labour && unit === 'hour' ? rate : 0, vat, labour ? 1 : 0, labour ? 1 : 0, supplier || null, note);
    added++;
  }
  // data sheets: add the profile's sheets; for other trades, the sunblind measurement forms are switched off (unless used)
  const insF = db.prepare('INSERT INTO measurement_forms (name, fields_json, sort) VALUES (?,?,?)');
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort),0) m FROM measurement_forms').get().m;
  (prof.forms || []).forEach(([name, fields], i) => {
    if (db.prepare('SELECT 1 FROM measurement_forms WHERE name=?').get(L(name))) return;
    const fl = fields.map(([label, type, unit, width, options], j) => ({ key: 'f' + (j + 1), label: L(label), type, ...(unit ? { unit } : {}), ...(width ? { width } : {}), ...(options ? { options: options.map(L) } : {}) }));
    insF.run(L(name), JSON.stringify(fl), maxSort + i + 1);
  });
  if (industry !== 'sunblind' && industry !== 'other') {
    for (const f of db.prepare("SELECT id FROM measurement_forms WHERE name IN ('Awning (folding arm / cassette)','Roller shutter','Screen / zip screen','Venetian / indoor blind')").all())
      if (!db.prepare('SELECT 1 FROM measurements WHERE form_id=?').get(f.id)) db.prepare('UPDATE measurement_forms SET active=0 WHERE id=?').run(f.id);
  }
  set.run('industry', industry);
  set.run('industry_applied', '1');
  return { items_added: added };
}

module.exports = { INDUSTRIES, applyIndustry, PROFILES: P };
