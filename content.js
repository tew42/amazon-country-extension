// Filters Amazon search results by country of origin. Does nothing unless a filter is set.
(() => {
  const ITEM = '[data-component-type="s-search-result"][data-asin]:not([data-asin=""])';
  const RESULTS = '.s-main-slot, [data-component-type="s-search-results"]';
  const WORKERS = 2;                       // per tab; start times are spaced globally by background.js
  const TTL_KNOWN = 180 * 864e5, TTL_UNKNOWN = 14 * 864e5;
  const DEFAULTS = { mode: 'off', countries: [], unknown: 'show', dim: false, flags: true };
  // "Country of origin" label as written on product pages of the various marketplaces/languages.
  const LABEL = /country(?:\/region)? of origin|ursprungsland|herkunftsland|pays d\S{1,6}origine|paese d(?:i |\S{1,6})origine|pa(?:í|i|&iacute;)s de orige[nm]|land van (?:herkomst|oorsprong)|kraj pochodzenia|men[sş]ei|原産国|原産地|بلد المنشأ/giu;
  const THROTTLED = new Error('throttled');
  const docLang = document.documentElement.lang || 'en';
  const langPrefix = location.pathname.match(/^\/-\/[a-z]{2}(?:_[a-z]{2})?(?=\/)/i)?.[0] || '';

  let S = DEFAULTS, active = false, workers = 0, observer = null, scanTimer = 0;
  const results = new Map();  // asin -> { c: 'CN' | '', r?: raw text, err?: message }
  const seen = new Set();     // asins queued, in flight or done
  const queue = [];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const alive = () => !!chrome.runtime?.id; // false after the extension is reloaded/removed

  async function gate(msg) {
    try { return (await chrome.runtime.sendMessage(msg)) || 0; }
    catch { if (!alive()) active = false; return msg === 'slot' ? 1500 + Math.random() * 1500 : 0; }
  }

  // ---- Lookup: stream the product page, stop downloading as soon as the origin is found ----
  function valueAfter(html) {
    const text = html.replace(/<[^>]*$/, '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '\n').replace(/<[^>]*>/g, '\n')
      .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'")
      .replace(/&[#\w]+;/g, ' ').replace(/[‎‏‪-‮]/g, '');
    for (let line of text.split('\n')) {
      line = line.replace(/^[\s:：\-–]+/, '').trim();
      if (line) return line.length <= 60 ? line : '';
    }
    return '';
  }

  async function parse(res) {
    if (res.status === 503 || res.status === 429 || /captcha|\/errors\//i.test(res.url)) throw THROTTLED;
    if (res.status === 404 || res.status === 410) return { c: '' };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '', from = 0, total = 0, lang = '', raw = '', captcha = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (value) {
        buf += value; total += value.length;
        if (total < 30000 && /captcha/i.test(value)) captcha = true;
      }
      if (!lang) lang = /<html[^>]*?\slang="([^"]+)"/i.exec(buf)?.[1] || '';
      for (;;) {
        LABEL.lastIndex = from;
        const m = LABEL.exec(buf);
        if (!m) { from = Math.max(from, buf.length - 40); break; }
        const end = m.index + m[0].length;
        if (!done && buf.length - end < 800) { from = m.index; break; } // wait for the value to arrive
        from = end;
        const text = valueAfter(buf.slice(end, end + 800));
        if (!text) continue;
        const c = COO.toCode(text, lang || docLang);
        if (c) return { c };
        raw ||= text;
      }
      if (done) break;
      if (from > 8192) { buf = buf.slice(from); from = 0; } // keep memory flat
    }
    if (!raw && captcha && total < 30000) throw THROTTLED;
    return raw ? { c: '', r: raw.slice(0, 40) } : { c: '' };
  }

  async function lookup(asin) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      // Always the plain /dp/ URL: result links may be ad-click redirects (/sspa/click).
      return await parse(await fetch(`${location.origin}${langPrefix}/dp/${asin}`, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
      ctrl.abort(); // cancels the rest of the download once we have what we need
    }
  }

  // ---- Cache (chrome.storage.local) ----
  const key = (a) => `o:${a}`;
  async function cacheGet(asins) {
    const got = await chrome.storage.local.get(asins.map(key));
    const now = Date.now();
    for (const a of asins) {
      const v = got[key(a)];
      if (v && now - v.t < (v.c ? TTL_KNOWN : TTL_UNKNOWN)) results.set(a, v);
    }
  }
  const cacheSet = (a, r) => chrome.storage.local.set({ [key(a)]: { ...r, t: Date.now() } });

  // ---- Rendering ----
  function passes(c) {
    if (!c) return S.unknown === 'show';
    return S.countries.includes(c) === (S.mode === 'include');
  }

  function render(el) {
    const r = results.get(el.dataset.asin);
    let label = '…', title = 'Looking up country of origin…';
    if (r) {
      if (r.c) { label = `${COO.flag(r.c)} ${r.c}`; title = COO.name(r.c, docLang); }
      else {
        label = '?';
        title = r.err ? `Lookup failed (${r.err})` : r.r ? `Unrecognized origin: ${r.r}` : 'Country of origin not listed';
      }
    }
    el.toggleAttribute('data-coo-hide', !!r && !passes(r.c));
    const b = el.querySelector(':scope > .coo-badge');
    if (b) { b.textContent = label; b.title = title; }
  }
  const renderAsin = (a) => document.querySelectorAll(`${ITEM}[data-asin="${a}"]`).forEach(render);

  // ---- Work loop ----
  async function worker() {
    try {
      while (active && queue.length) {
        if (document.hidden) { // don't spend requests on background tabs
          await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
          continue;
        }
        const a = queue.shift();
        if (results.has(a)) continue;
        if (!document.querySelector(`${ITEM}[data-asin="${a}"]`)) { seen.delete(a); continue; }
        await sleep(await gate('slot'));
        if (!active) { seen.delete(a); break; }
        try {
          const r = await lookup(a);
          results.set(a, r);
          cacheSet(a, r);
          gate('ok');
        } catch (e) {
          if (e === THROTTLED) { queue.unshift(a); await gate('throttled'); continue; }
          results.set(a, { c: '', err: e.name === 'AbortError' ? 'timeout' : e.message }); // not cached
        }
        renderAsin(a);
      }
    } finally {
      workers--;
    }
  }

  async function scan() {
    if (!active || !alive()) return;
    const fresh = [];
    for (const el of document.querySelectorAll(ITEM)) {
      if (!('coo' in el.dataset)) {
        el.dataset.coo = '';
        const b = document.createElement('span');
        b.className = 'coo-badge';
        el.prepend(b);
        render(el);
      }
      const a = el.dataset.asin;
      if (!results.has(a) && !seen.has(a)) { seen.add(a); fresh.push(a); }
    }
    if (!fresh.length) return;
    await cacheGet(fresh);
    for (const a of fresh) results.has(a) ? renderAsin(a) : queue.push(a);
    while (active && workers < WORKERS && queue.length) { workers++; worker(); }
  }

  function start() {
    scan();
    // Catches results added without a full page load (in-page pagination, lazy loading).
    if (!observer && document.querySelector(RESULTS)) {
      observer = new MutationObserver(() => {
        scanTimer ||= setTimeout(() => { scanTimer = 0; scan(); }, 400);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function stop() {
    observer?.disconnect();
    observer = null;
    queue.length = 0;
    for (const a of seen) if (!results.has(a)) seen.delete(a);
  }

  function applySettings(s) {
    S = s;
    const on = s.mode !== 'off' && (s.countries.length > 0 || s.unknown === 'hide');
    const root = document.documentElement.classList;
    root.toggle('coo-on', on);
    root.toggle('coo-dim', !!s.dim);
    root.toggle('coo-flags', !!s.flags);
    const wasActive = active;
    active = on;
    if (on) {
      document.querySelectorAll('[data-coo]').forEach(render);
      start();
    } else if (wasActive) stop();
  }

  const loadSettings = () => chrome.storage.sync.get(DEFAULTS).then(applySettings);
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync' && alive()) loadSettings(); });
  loadSettings();
})();
