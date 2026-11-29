// Texts on printed documents (quotation, invoice, work order, data sheet) — printed in the company language.
// en | nl | es | de | pl | fr ; {name} = placeholder
const ROWS = `
Print / Save as PDF|Afdrukken / opslaan als PDF|Imprimir / guardar como PDF|Drucken / als PDF speichern|Drukuj / zapisz jako PDF|Imprimer / enregistrer en PDF
Attn.|T.a.v.|A la atención de|z. Hd.|Do rąk|À l'attention de
discount|korting|descuento|Rabatt|rabat|remise
VAT|Btw|IVA|MwSt.|VAT|TVA
Re:|Betreft:|Asunto:|Betreff:|Dotyczy:|Objet :
Quotation|Offerte|Presupuesto|Angebot|Oferta|Devis
Invoice|Factuur|Factura|Rechnung|Faktura|Facture
Number|Nummer|Número|Nummer|Numer|Numéro
Date|Datum|Fecha|Datum|Data|Date
Valid until|Geldig tot|Válido hasta|Gültig bis|Ważna do|Valable jusqu'au
Location|Locatie|Ubicación|Standort|Lokalizacja|Site
Customer no.|Klantnummer|N.º de cliente|Kundennr.|Nr klienta|N° client
For approval (name, date, signature)|Voor akkoord (naam, datum, handtekening)|Conforme (nombre, fecha, firma)|Zur Freigabe (Name, Datum, Unterschrift)|Do akceptacji (imię i nazwisko, data, podpis)|Bon pour accord (nom, date, signature)
Code|Code|Código|Code|Kod|Code
Description|Omschrijving|Descripción|Beschreibung|Opis|Description
Qty|Aantal|Cant.|Menge|Ilość|Qté
Unit|Eenheid|Unidad|Einheit|Jedn.|Unité
Price|Prijs|Precio|Preis|Cena|Prix
Amount|Bedrag|Importe|Betrag|Kwota|Montant
Subtotal excl. VAT|Subtotaal excl. btw|Subtotal sin IVA|Zwischensumme netto|Suma netto|Sous-total HT
Total incl. VAT|Totaal incl. btw|Total con IVA|Gesamtbetrag brutto|Razem brutto|Total TTC
PAID|BETAALD|PAGADO|BEZAHLT|ZAPŁACONO|PAYÉ
Invoice date|Factuurdatum|Fecha de factura|Rechnungsdatum|Data wystawienia|Date de facture
Due date|Vervaldatum|Vencimiento|Fällig am|Termin płatności|Échéance
Your VAT no.|Uw btw-nummer|Su NIF/IVA|Ihre USt-IdNr.|Wasz NIP|Votre n° de TVA
Work order|Werkbon|Orden de trabajo|Arbeitsauftrag|Zlecenie|Bon d'intervention
Already paid|Reeds betaald|Ya pagado|Bereits bezahlt|Już zapłacono|Déjà payé
Open|Openstaand|Pendiente|Offen|Do zapłaty|Restant dû
SEPA|Het bedrag wordt via SEPA-incasso (machtiging {mandate}) afgeschreven van rekening {iban}.|El importe se cargará por domiciliación SEPA (mandato {mandate}) en la cuenta {iban}.|Der Betrag wird per SEPA-Lastschrift (Mandat {mandate}) von Konto {iban} eingezogen.|Kwota zostanie pobrana poleceniem zapłaty SEPA (upoważnienie {mandate}) z rachunku {iban}.|Le montant sera prélevé par prélèvement SEPA (mandat {mandate}) sur le compte {iban}.
Pay with your banking app|Betaal met uw bank-app|Pague con su app bancaria|Mit Ihrer Banking-App bezahlen|Zapłać w aplikacji bankowej|Payez avec votre application bancaire
QR|Scan deze QR-code om {amount} te betalen<br>aan {iban} o.v.v. {number}.|Escanee este código QR para pagar {amount}<br>a {iban} indicando {number}.|Scannen Sie diesen QR-Code, um {amount}<br>an {iban} mit Verwendungszweck {number} zu zahlen.|Zeskanuj ten kod QR, aby zapłacić {amount}<br>na {iban}, tytułem {number}.|Scannez ce QR code pour payer {amount}<br>à {iban} en indiquant {number}.
Type|Soort|Tipo|Art|Rodzaj|Type
Your reference|Uw referentie|Su referencia|Ihre Referenz|Wasz numer referencyjny|Votre référence
Installation|Installatie|Instalación|Anlage|Instalacja|Installation
Work carried out|Uitgevoerde werkzaamheden|Trabajos realizados|Ausgeführte Arbeiten|Wykonane prace|Travaux réalisés
No work registered yet.|Nog geen werkzaamheden geregistreerd.|Aún no hay trabajos registrados.|Noch keine Arbeiten erfasst.|Brak zarejestrowanych prac.|Aucun travail enregistré.
travel|reistijd|viaje|Fahrt|dojazd|trajet
Total working hours|Totaal gewerkte uren|Total de horas trabajadas|Arbeitsstunden gesamt|Łącznie godzin pracy|Total des heures travaillées
Travel time|Reistijd|Tiempo de viaje|Fahrzeit|Czas dojazdu|Temps de trajet
Materials used|Gebruikte materialen|Materiales utilizados|Verwendetes Material|Użyte materiały|Matériaux utilisés
Photos|Foto's|Fotos|Fotos|Zdjęcia|Photos
Measurements & technical data|Metingen & technische gegevens|Mediciones y datos técnicos|Messungen & technische Daten|Pomiary i dane techniczne|Mesures & données techniques
Customer approval|Akkoord klant|Conformidad del cliente|Freigabe durch den Kunden|Akceptacja klienta|Accord du client
Name|Naam|Nombre|Name|Imię i nazwisko|Nom
Remarks|Opmerkingen|Observaciones|Bemerkungen|Uwagi|Remarques
Signature|Handtekening|Firma|Unterschrift|Podpis|Signature
yes|ja|sí|ja|tak|oui
no|nee|no|nein|nie|non
Label|Label|Etiqueta|Bezeichnung|Etykieta|Libellé
Mechanic (name, signature)|Monteur (naam, handtekening)|Técnico (nombre, firma)|Monteur (Name, Unterschrift)|Serwisant (imię i nazwisko, podpis)|Technicien (nom, signature)
Customer (name, signature)|Klant (naam, handtekening)|Cliente (nombre, firma)|Kunde (Name, Unterschrift)|Klient (imię i nazwisko, podpis)|Client (nom, signature)
`;
const COLS = ['en', 'nl', 'es', 'de', 'pl', 'fr'];
const DICT = {};
for (const line of ROWS.split('\n')) {
  const p = line.split('|'); if (p.length < 6) continue;
  DICT[p[0]] = Object.fromEntries(COLS.map((c, i) => [c, p[i]]));
}
DICT.SEPA.en = 'The amount will be collected by SEPA direct debit (mandate {mandate}) from account {iban}.';
DICT.QR.en = 'Scan this QR code to pay {amount}<br>to {iban} quoting {number}.';
// returns a translator for one language; vars are inserted as-is (callers escape them)
function docT(lang) {
  const l = COLS.includes(lang) ? lang : 'en';
  return (key, vars) => {
    let s = (DICT[key] && DICT[key][l]) || key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
    return s;
  };
}
module.exports = { docT };
