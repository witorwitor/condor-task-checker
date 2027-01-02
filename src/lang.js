// Languages. Every text of the page is written in English in the code, as T('...') or T`... ${value} ...`, and looked up in the file of the chosen language, lang\<code>.json.
// What a language file has no text for stays in English. How to add a language: see README.md.
(function () {
  TC.LANGS = TC.LANGS || {}; const EN = { name: 'English', locale: 'en-GB', forms: ['one', 'other'], decimal: '.', texts: {}, settings: {} };
  let lang = EN, plural = new Intl.PluralRules('en-GB'); TC.lang = 'en';
  TC.languages = () => [['en', EN.name], ...Object.entries(TC.LANGS).map(([code, l]) => [code, l.name])];
  TC.setLang = function (code) { TC.lang = TC.LANGS[code] ? code : 'en'; lang = { ...EN, ...TC.LANGS[code] }; TC.locale = lang.locale; plural = new Intl.PluralRules(lang.locale); };
  TC.locale = EN.locale;
  // {0} is the first value. {0:change|changes} picks a word by the number in the first value, in the order of the language's `forms`.
  const fill = (text, values) => text.replace(/\{(\d+)(?::([^}]*))?\}/g, (_, i, words) => { if (words === undefined) return String(values[i] ?? ''); const w = words.split('|'), n = +String(values[i]).replace(/[^\d.-]/g, ''); return w[Math.max(0, lang.forms.indexOf(plural.select(n)))] ?? w[w.length - 1]; });
  const english = (text, values) => { const was = lang, how = plural; lang = EN; plural = new Intl.PluralRules('en-GB'); const s = fill(text, values); lang = was; plural = how; return s; };
  TC.T = function (text, ...values) {
    const whole = typeof text === 'string' ? text : text.reduce((s, part, i) => s + `{${i - 1}}` + part), key = whole.trim(), own = lang.texts[key]; if (!key) return whole;
    const at = whole.indexOf(key); return whole.slice(0, at) + (own ? fill(own, values) : english(key, values)) + whole.slice(at + key.length);
  };
  // A setting of Condor's task file keeps its English name in every language. This is the explanation that stands below it, or ''.
  TC.explain = key => lang.settings[key] || lang.settings[key.replace(/^(TP[A-Za-z]+?)(\d+|A|F)$/, '$1')] || '';
  TC.decimal = () => lang.decimal;
  TC.km = m => (m / 1000).toFixed(1).replace('.', lang.decimal);
  // The fixed texts of the page itself
  let fixed = null;
  TC.translatePage = function (root) {
    if (!fixed) {
      fixed = []; const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const n = walk.currentNode; if (/[A-Za-z]/.test(n.data) && !n.parentElement.closest('script, style')) { const text = n.data; fixed.push(() => { n.data = TC.T(text); }); } }
      for (const e of root.querySelectorAll('[title], [placeholder], [aria-label]')) for (const a of ['title', 'placeholder', 'aria-label']) if (e.hasAttribute(a)) { const text = e.getAttribute(a); fixed.push(() => e.setAttribute(a, TC.T(text))); }
    }
    for (const f of fixed) f(); document.documentElement.lang = TC.lang;
  };
})();
