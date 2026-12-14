// Country names <-> ISO 3166 codes, built from the browser's own Intl data (no bundled list).
// Shared by content.js and popup.js.
const COO = (() => {
  const SKIP = new Set(['ZZ', 'XA', 'XB', 'QO', 'EZ', 'UN']); // pseudo/aggregate regions
  const ALIASES = {
    usa: 'US', 'u s a': 'US', us: 'US', 'united states of america': 'US',
    uk: 'GB', 'u k': 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
    prc: 'CN', 'p r c': 'CN', 'peoples republic of china': 'CN', 'mainland china': 'CN', 'china mainland': 'CN', 中华人民共和国: 'CN', 中華人民共和国: 'CN',
    korea: 'KR', 'south korea': 'KR', 'republic of korea': 'KR', 'viet nam': 'VN', turkey: 'TR', turkiye: 'TR',
    'czech republic': 'CZ', holland: 'NL', 'the netherlands': 'NL', russia: 'RU', 'russian federation': 'RU',
    taiwan: 'TW', 'hong kong': 'HK', macau: 'MO', eu: 'EU', 'european union': 'EU',
  };
  const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // Languages of Amazon marketplaces: product pages may be in any of these, whatever the page claims.
  const LANGS = ['en', 'sv', 'de', 'fr', 'it', 'es', 'nl', 'pl', 'tr', 'pt', 'ja', 'ar'];

  // All current two-letter region codes (deprecated aliases like UK, DD, SU canonicalize away).
  const codes = [];
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
    const c = String.fromCharCode(a, b);
    try { if (!SKIP.has(c) && Intl.getCanonicalLocales(`und-${c}`)[0] === `und-${c}`) codes.push(c); } catch {}
  }
  const dnCache = {};
  const displayNames = (lang) => {
    if (!(lang in dnCache)) {
      try { dnCache[lang] = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' }); } catch { dnCache[lang] = null; }
    }
    return dnCache[lang];
  };
  const base = (lang) => (lang || 'en').split(/[-_]/)[0].toLowerCase();

  const maps = {};
  function lookupMap(lang) {
    const key = base(lang);
    if (maps[key]) return maps[key];
    const m = new Map();
    // Page language last so it wins the (rare) cross-language name clashes; aliases win overall.
    for (const l of [...LANGS.filter((x) => x !== key), key]) {
      const dn = displayNames(l);
      if (dn) for (const c of codes) { const n = dn.of(c); if (n && n !== c) m.set(norm(n), c); }
    }
    for (const [n, c] of Object.entries(ALIASES)) m.set(n, c);
    // Long names first, for "contains" matching ("Made in China" -> CN).
    const long = [...m].filter(([n]) => n.length >= 3).sort((x, y) => y[0].length - x[0].length);
    return (maps[key] = { m, long });
  }

  return {
    // Free text from a product page -> ISO code, or '' if not recognized.
    toCode(text, lang) {
      const t = text.trim();
      if (codes.includes(t)) return t;
      const { m, long } = lookupMap(lang);
      const n = norm(text);
      if (!n) return '';
      if (m.has(n)) return m.get(n);
      const padded = ` ${n} `;
      for (const [name, c] of long) if (padded.includes(` ${name} `)) return c;
      return '';
    },
    list(lang) {
      const dn = displayNames(lang) || displayNames('en');
      return codes.map((code) => ({ code, name: dn.of(code) }))
        .filter((x) => x.name && x.name !== x.code)
        .sort((x, y) => x.name.localeCompare(y.name, lang));
    },
    name: (code, lang) => (displayNames(lang) || displayNames('en')).of(code) || code,
    flag: (code) => String.fromCodePoint(...[...code].map((ch) => 0x1f1a5 + ch.charCodeAt(0))),
  };
})();
