// Checks i18n.js against app.js: every English string has Khmer, and {braces} and <tags> match.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const keys = [], seen = new Set();
const re = /\b([TN])\(\s*(?:(['"])((?:\\.|(?!\2)[^\\])*)\2|([^'"\s][^,)]*))/g;
let m;
while ((m = re.exec(src))) if (m[2]) { const k = m[3].replace(/\\(.)/g, '$1'); if (!seen.has(k)) { seen.add(k); keys.push(k); } }
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8'), ctx);
const KM = ctx.window.EP_KM;
const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(' ');
const tags = s => (s.match(/<[^>]+>/g) || []).join(' ');
const ok = /^(Grab|QR|CSV|PDF|MB|BookMe|Google|Maps|Telegram|Event|Partner|http|https|link|newlink)$/; // bot commands such as /link are typed as they are
let bad = 0;
const missing = keys.filter(k => !KM[k]); if (missing.length) { bad++; console.log('MISSING Khmer for:', missing); }
const extra = Object.keys(KM).filter(k => !keys.includes(k) && k !== 'and'); if (extra.length) { bad++; console.log('UNUSED lines in i18n.js:', extra); }
for (const k of keys) {
  const v = KM[k]; if (!v) continue;
  if (ph(k) !== ph(v)) { bad++; console.log('BRACES differ:', JSON.stringify(k)); }
  if (tags(k) !== tags(v)) { bad++; console.log('TAGS differ:', JSON.stringify(k)); }
  const words = (v.replace(/<[^>]+>/g, '').replace(/\{\w+\}/g, '').match(/[A-Za-z]{2,}/g) || []).filter(w => !ok.test(w));
  if (words.length) { bad++; console.log('ENGLISH left in Khmer line:', JSON.stringify(k), words); }
}
console.log(bad ? 'i18n PROBLEMS: ' + bad : 'i18n OK: ' + keys.length + ' strings, all have Khmer');
process.exitCode = bad ? 1 : 0;
