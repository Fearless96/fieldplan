/* FieldPlan — interface languages: Dutch, English, Spanish, German, Polish, French.
   The screens are written in English; this layer replaces the texts by the chosen language while they are drawn.
   Things people type (customer names, messages, manual texts, field contents) are never changed. */
'use strict';
const LANGS = [['nl', 'Nederlands'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['pl', 'Polski'], ['fr', 'Français']];
const LANG_COLS = ['en', 'nl', 'es', 'de', 'pl', 'fr'];
const LOCALES = { en: 'en-GB', nl: 'nl-NL', es: 'es-ES', de: 'de-DE', pl: 'pl-PL', fr: 'fr-FR' };
const I18N = Object.create(null);
function I18N_ADD(block) {
  for (const line of block.split('\n')) {
    const p = line.split('|').map((s) => s.trim());
    if (p.length < 6 || !p[0]) continue;
    const e = (I18N[p[0]] ||= {});
    LANG_COLS.slice(1).forEach((c, i) => { if (p[i + 1] && !e[c]) e[c] = p[i + 1]; });
  }
}
let LANG = (() => {
  let l = null;
  try { l = localStorage.getItem('fp-lang') || localStorage.getItem('fp-lang-co'); } catch {}
  if (!l) l = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return LANG_COLS.includes(l) ? l : 'en';
})();
document.documentElement.lang = LANG;
const uiLocale = () => LOCALES[LANG] || 'en-GB';

// texts with a variable part
const I18N_PATTERNS = [
  [/^"(.+)" is required$/, { nl: '"$1" is verplicht', es: '"$1" es obligatorio', de: '"$1" ist erforderlich', pl: '"$1" jest wymagane', fr: '« $1 » est obligatoire' }, true],
  [/^Week (\d+)$/, { nl: 'Week $1', es: 'Semana $1', de: 'Woche $1', pl: 'Tydzień $1', fr: 'Semaine $1' }],
  [/^(\d+) online: (.*)$/, { nl: '$1 online: $2', es: '$1 en línea: $2', de: '$1 online: $2', pl: '$1 online: $2', fr: '$1 en ligne : $2' }],
  [/^Last seen (\d+) min ago$/, { nl: '$1 min geleden gezien', es: 'Visto hace $1 min', de: 'Vor $1 Min. zuletzt online', pl: 'Ostatnio widziany $1 min temu', fr: 'Vu il y a $1 min' }],
  [/^Last seen today at (.+)$/, { nl: 'Vandaag om $1 gezien', es: 'Visto hoy a las $1', de: 'Heute um $1 zuletzt online', pl: 'Ostatnio widziany dziś o $1', fr: "Vu aujourd'hui à $1" }],
  [/^Last seen yesterday at (.+)$/, { nl: 'Gisteren om $1 gezien', es: 'Visto ayer a las $1', de: 'Gestern um $1 zuletzt online', pl: 'Ostatnio widziany wczoraj o $1', fr: 'Vu hier à $1' }],
  [/^Last seen (.+) at (.+)$/, { nl: 'Gezien op $1 om $2', es: 'Visto el $1 a las $2', de: 'Zuletzt online am $1 um $2', pl: 'Ostatnio widziany $1 o $2', fr: 'Vu le $1 à $2' }],
  [/^You: ([\s\S]*)$/, { nl: 'Jij: $1', es: 'Tú: $1', de: 'Du: $1', pl: 'Ty: $1', fr: 'Vous : $1' }],
  [/^Uploading (\d+) file\(s\)…$/, { nl: '$1 bestand(en) uploaden…', es: 'Subiendo $1 archivo(s)…', de: '$1 Datei(en) werden hochgeladen…', pl: 'Przesyłanie plików: $1…', fr: 'Téléversement de $1 fichier(s)…' }],
  [/^(\d+) not yet planned$/, { nl: '$1 nog niet gepland', es: '$1 aún sin planificar', de: '$1 noch nicht geplant', pl: '$1 jeszcze niezaplanowane', fr: '$1 pas encore planifié(s)' }],
  [/^yesterday$/, { nl: 'gisteren', es: 'ayer', de: 'gestern', pl: 'wczoraj', fr: 'hier' }]
];
function tr(s) {
  if (LANG === 'en' || !s) return s;
  const hit = I18N[s];
  if (hit && hit[LANG]) return hit[LANG];
  // keep leading symbols/emoji ("+ ", "🖨 ", "→ ") and trailing ":", " *", "…" and translate the words in between
  const m = s.match(/^([^\p{L}\p{N}"'(]*)([\s\S]*?)([\s:*…?!.]*)$/u);
  if (m && (m[1] || m[3])) { const core = I18N[m[2]]; if (core && core[LANG]) return m[1] + core[LANG] + m[3]; }
  for (const [re, tpl, translateArg] of I18N_PATTERNS) {
    const pm = s.match(re);
    if (pm && tpl[LANG]) return tpl[LANG].replace(/\$(\d)/g, (_, i) => (translateArg && i === '1' ? tr(pm[1]) : pm[Number(i)]));
  }
  return s;
}
// Elements whose text is user content and must never be changed
const I18N_SKIP = 'script,style,textarea,code,pre,.md,.chat-text,.chat-quote,.notr,.vault-secret,[contenteditable="true"]';
function translateTextNode(n) {
  const v = n.nodeValue;
  if (!v || !/[A-Za-z]/.test(v)) return;
  const p = n.parentElement;
  if (!p || p.closest(I18N_SKIP)) return;
  const m = v.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const t = tr(m[2]);
  if (t !== m[2]) n.nodeValue = m[1] + t + m[3];
}
function translateEl(el) {
  for (const a of ['placeholder', 'title']) { const v = el.getAttribute?.(a); if (v && /[A-Za-z]/.test(v)) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } }
}
function translateTree(root) {
  if (LANG === 'en' || !root) return;
  if (root.nodeType === 3) return translateTextNode(root);
  if (root.nodeType !== 1 || root.closest?.(I18N_SKIP)) return;
  translateEl(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) { if (n.nodeType === 3) translateTextNode(n); else translateEl(n); }
}
if (LANG !== 'en') {
  new MutationObserver((muts) => {
    for (const mu of muts) {
      if (mu.type === 'attributes') translateEl(mu.target);
      else for (const n of mu.addedNodes) translateTree(n);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
  document.addEventListener('DOMContentLoaded', () => translateTree(document.body));
}
// dates in the chosen language
fmt.dayName = (d) => d.toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long' });

// ---------- choosing the language ----------
function setLang(l, save = true, key = 'fp-lang') {
  if (!LANG_COLS.includes(l)) return;
  try { localStorage.setItem(key, l); } catch {}
  const done = () => location.reload();
  if (save && ME) api.put('/api/me/prefs', { lang: l }).catch(() => {}).finally(done); else done();
}
// order: the user's own choice → the company language (set by the administrator) → this device
function adoptLang(companyLang) {
  let own = null; try { own = localStorage.getItem('fp-lang'); } catch {}
  const co = companyLang || SETTINGS?.language || null;
  if (ME?.prefs?.lang) { if (ME.prefs.lang !== LANG && LANG_COLS.includes(ME.prefs.lang)) setLang(ME.prefs.lang, false); return; }
  if (own) return;
  if (co && co !== LANG && LANG_COLS.includes(co)) setLang(co, false, 'fp-lang-co');
}
const langSelect = (cls = '') => `<select class="lang-select notr ${cls}" title="Language" onchange="setLang(this.value)">${LANGS.map(([v, l]) => `<option value="${v}" ${LANG === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
