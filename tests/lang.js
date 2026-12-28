// Compares the texts of each language with the texts used by the page: node tests/lang.js
// Missing texts are shown in English on the page, so they are only listed here. Wrong placeholders are an error.
const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src');
const used = new Set(), code = fs.readdirSync(src).filter(f => f.endsWith('.js') && f !== 'lang.js').map(f => fs.readFileSync(path.join(src, f), 'utf8'));
// The texts between T` and `, with {0}, {1} for the values, and the ones in T('...')
const template = (s, i) => { let out = '', n = 0; for (; s[i] !== '`'; i++) { if (s[i] === '\\') { out += s[++i]; continue; } if (s[i] === '$' && s[i + 1] === '{') { out += `{${n++}}`; i = value(s, i + 2); continue; } out += s[i]; } return [out, i]; };
const value = (s, i) => { for (let depth = 0; ; i++) { const c = s[i]; if (c === '`') i = template(s, i + 1)[1]; else if (c === '"' || c === "'") { while (s[++i] !== c) if (s[i] === '\\') i++; } else if (c === '{') depth++; else if (c === '}' && !depth--) return i; } };
for (const s of code) {
  for (const m of s.matchAll(/\bT`/g)) used.add(template(s, m.index + 2)[0].replace(/\{(\d+)\}\{/g, '{$1}{').trim());
  for (const m of s.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) used.add(m[1].replace(/\\(.)/g, '$1').trim());
}
let bad = 0; const holes = s => [...new Set([...s.matchAll(/\{(\d+)/g)].map(m => m[1]))].sort().join();
for (const file of fs.readdirSync(path.join(src, 'lang'))) {
  const lang = JSON.parse(fs.readFileSync(path.join(src, 'lang', file), 'utf8')), missing = [...used].filter(k => k && !/^TP[A-Z]/.test(k) && /[a-z]{2}/i.test(k.replace(/\{[^}]*\}/g, '')) && !(k in lang.texts));
  const wrong = Object.entries(lang.texts).filter(([k, v]) => holes(k) !== holes(v)), plural = Object.entries(lang.texts).filter(([, v]) => [...v.matchAll(/\{\d+:([^}]*)\}/g)].some(m => m[1].split('|').length !== lang.forms.length));
  bad += wrong.length + plural.length; console.log(`${lang.name}: ${Object.keys(lang.texts).length} texts, ${missing.length} missing`); for (const k of missing) console.log('  missing: ' + k); for (const [k] of wrong) console.log('  other placeholders: ' + k); for (const [k] of plural) console.log('  wrong number of plural forms: ' + k);
}
process.exit(bad ? 1 : 0);
