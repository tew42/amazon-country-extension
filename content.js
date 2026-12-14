// Whence: filters Amazon search results and category listings by country of origin. Does nothing unless a filter is set.
(() => {
  // Product cards in listing grids: search results (also used by many category pages), Best Sellers / New
  // Releases lists, and category browse grids. Carousels are left alone: hiding their items breaks them.
  const CARD = [
    '[data-component-type="s-search-result"]',
    '[id="gridItemRoot"]',
    '[class*="_octopus-search-result-card_style_apbSearchResultItem"]',
  ].join(', ');
  const LISTING = `.s-main-slot, [data-component-type="s-search-results"], ${CARD}`;
  const WORKERS = 2;                       // per tab; start times are spaced globally by background.js
  const MAX_TRIES = 3;                     // per product, for network errors and throttling
  const TTL_KNOWN = 180 * 864e5, TTL_UNKNOWN = 14 * 864e5;
  // Preferences sync across devices; the mode is per-search state and lives in chrome.storage.local.
  const DEFAULTS = { countries: [], unknown: 'show', dim: false, flags: true };
  // "Country of origin" label as written on product pages of the various marketplaces/languages.
  const LABEL = new RegExp([
    'country\\s*(?:/\\s*region\\s*)?of origin',
    '(?:ursprungs|herkunfts)land(?:\\s*/\\s*-?region)?',
    'pays(?:\\s*/\\s*r[ée]gion)? d\\S{1,6}origine',
    'paese(?:\\s*/\\s*regione)? d(?:i |\\S{1,6})origine',
    'pa(?:í|i|&iacute;)s(?:\\s*/\\s*regi[oó]n)? de orige[nm]',
    'land van (?:herkomst|oorsprong)', 'kraj pochodzenia', 'men[sş]e(?:i| [üu]lkesi)',
    '原産国(?:・地域)?', '原産地', 'بلد المنشأ',
  ].join('|'), 'giu');
  const THROTTLED = new Error('throttled');
  const docLang = document.documentElement.lang || 'en';
  const langPrefix = location.pathname.match(/^\/-\/[a-z]{2}(?:_[a-z]{2})?(?=\/)/i)?.[0] || '';
  // Which listing this is, for the "new search starts with the filter off" rule: the search keywords, else the
  // category, else the Best Sellers-style list. Paging keeps it; '' on pages that aren't listings.
  const searchKey = (() => {
    if (!document.querySelector(LISTING)) return '';
    const p = new URLSearchParams(location.search);
    const k = (p.get('k') || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (k) return `k:${k}`;
    const node = p.get('node') || [...(p.get('rh') || '').matchAll(/(?:^|,)n:(\d+)/g)].pop()?.[1];
    if (node) return `n:${node}`;
    const path = location.pathname.replace(/^\/-\/[^/]+/, '').replace(/\/ref=.*$/, '');
    return /\/(?:bestsellers|new-releases|movers-and-shakers|most-wished-for|most-gifted|zg[a-z]{2})(?:\/|$)/.test(path)
      ? `p:${path}` : '';
  })();

  let S = DEFAULTS, active = false, workers = 0, observer = null, scanTimer = 0;
  const results = new Map();  // asin -> { c: 'CN' | '', r?: raw text, err?: message }
  const tries = new Map();    // asin -> failed attempts so far
  const seen = new Set();     // asins queued, in flight or done
  const inflight = new Set();
  const queue = [];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const alive = () => !!chrome.runtime?.id; // false after the extension is reloaded/removed

  async function gate(msg) {
    try { return (await chrome.runtime.sendMessage(msg)) || 0; }
    catch { if (!alive()) teardown(); return msg === 'slot' ? 1500 + Math.random() * 1500 : 0; }
  }

  // ---- Lookup: stream the product page, stop downloading as soon as the origin is found ----
  function valueAfter(html) {
    const text = html.replace(/<[^>]*$/, '').replace(/\s+/g, ' ')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '\n').replace(/<[^>]*>/g, '\n')
      .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'")
      .replace(/&[#\w]+;/g, ' ').replace(/[‎‏‪-‮]/g, '');
    for (let line of text.split('\n')) {
      line = line.replace(/^[\s:：\-–・/]+/, '').trim();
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

  // ---- Cache (chrome.storage.local); background.js prunes old entries ----
  const key = (a) => `o:${a}`;
  async function cacheGet(asins) {
    const got = await chrome.storage.local.get(asins.map(key));
    const now = Date.now();
    for (const a of asins) {
      const v = got[key(a)];
      if (!v) continue;
      // "Not listed" is only trusted on the marketplace that said so; others may list it.
      if (v.c ? now - v.t < TTL_KNOWN : v.h === location.host && now - v.t < TTL_UNKNOWN) results.set(a, v);
    }
  }
  function cacheSet(a, r) {
    try {
      chrome.storage.local.set({ [key(a)]: r.c ? { c: r.c, t: Date.now() } : { ...r, h: location.host, t: Date.now() } })
        .catch(() => {}); // e.g. quota full: keep working without caching
    } catch { teardown(); } // extension context gone
  }

  // ---- Rendering ----
  function shown(r) {
    if (!r || r.err) return true; // pending, or lookup failed: don't hide what we couldn't check
    if (!r.c) return S.unknown === 'show';
    return S.countries.includes(r.c) === (S.mode === 'include');
  }

  function render(el) {
    const a = el.dataset.cooAsin, r = results.get(a);
    let label = '…', title = tries.has(a) ? 'Lookup failed, retrying…' : 'Looking up country of origin…';
    if (r?.c) { label = COO.flagOk() ? COO.flag(r.c) : r.c; title = `${COO.name(r.c, docLang)} (${r.c})`; }
    else if (r?.err) { label = '!'; title = `Lookup failed (${r.err}); not filtered`; }
    else if (r) { label = '?'; title = r.r ? `Unrecognized origin: ${r.r}` : 'Country of origin not listed'; }
    el.toggleAttribute('data-coo-hide', !shown(r));
    const b = el.querySelector(':scope > .coo-badge');
    if (b) { b.textContent = label; b.title = title; }
  }
  const renderAsin = (a) => document.querySelectorAll(`[data-coo-asin="${a}"]`).forEach(render);

  // A card's product: its data-asin, an inner one, or the ASIN in its product link (never fetched as is).
  function asinOf(el) {
    const direct = el.dataset.asin || el.querySelector('[data-asin]:not([data-asin=""])')?.dataset.asin;
    if (/^[A-Z0-9]{10}$/.test(direct || '')) return direct;
    for (const link of el.querySelectorAll('a[href]')) {
      let href = link.getAttribute('href');
      try { href = decodeURIComponent(href); } catch {}
      const m = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?=[/?&#]|$)/.exec(href);
      if (m) return m[1];
    }
    return '';
  }

  // ---- Work loop ----
  async function worker() {
    try {
      while (active && queue.length) {
        if (document.hidden) { // don't start requests from background tabs
          await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
          continue;
        }
        const a = queue.shift();
        if (results.has(a) || inflight.has(a)) continue;
        if (!document.querySelector(`[data-coo-asin="${a}"]`)) { seen.delete(a); continue; }
        inflight.add(a);
        try {
          // Wait for a global slot, and again if a throttling pause began while waiting.
          do await sleep(await gate('slot')); while (active && (await gate('paused')) > 0);
          if (!active) { seen.delete(a); continue; }
          const r = await lookup(a);
          results.set(a, r);
          cacheSet(a, r);
          gate('ok');
        } catch (e) {
          const n = (tries.get(a) || 0) + 1;
          tries.set(a, n);
          if (e === THROTTLED) await gate('throttled');
          if (n < MAX_TRIES) queue.push(a); // retry after the rest
          else results.set(a, { c: '', err: e === THROTTLED ? 'throttled' : e.name === 'AbortError' ? 'timeout' : e.message });
        } finally {
          inflight.delete(a);
        }
        renderAsin(a);
      }
    } finally {
      workers--;
    }
  }

  async function scan() {
    if (!active) return;
    if (!alive()) return teardown();
    const fresh = [];
    for (const el of document.querySelectorAll(CARD)) {
      if (!('coo' in el.dataset)) {
        if (el.parentElement?.closest('[data-coo]')) { el.dataset.coo = ''; continue; } // card inside a card
        const asin = asinOf(el);
        if (!asin) continue; // e.g. a placeholder still loading: look again on the next scan
        el.dataset.coo = '';
        el.dataset.cooAsin = asin;
        const b = document.createElement('span');
        b.className = 'coo-badge';
        el.prepend(b);
        render(el);
      }
      const a = el.dataset.cooAsin;
      if (a && !results.has(a) && !seen.has(a)) { seen.add(a); fresh.push(a); }
    }
    if (fresh.length) {
      try { await cacheGet(fresh); } catch { return teardown(); }
      for (const a of fresh) {
        if (results.has(a)) renderAsin(a);
        else if (active) queue.push(a);
        else seen.delete(a); // switched off while reading the cache
      }
    }
    while (active && workers < WORKERS && queue.length) { workers++; worker(); }
  }

  function start() {
    scan();
    // Catches results added without a full page load (in-page pagination, lazy loading).
    if (!observer && document.querySelector(LISTING)) {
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
    for (const a of seen) if (!results.has(a) && !inflight.has(a)) seen.delete(a);
  }

  // Extension reloaded/removed: this copy of the script can't talk to it anymore, so get out of the way.
  function teardown() {
    active = false;
    stop();
    document.documentElement.classList.remove('coo-on');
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

  const loadSettings = () => Promise.all([chrome.storage.sync.get(DEFAULTS), chrome.storage.local.get({ mode: 'off' })])
    .then(([prefs, { mode }]) => applySettings({ ...prefs, mode }), teardown);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' && !(area === 'local' && 'mode' in changes)) return; // not on every cache write
    if (alive()) loadSettings(); else teardown();
  });
  // The popup asks which search the filter is being switched on for.
  chrome.runtime.onMessage.addListener((msg, sender, reply) => { if (msg === 'searchKey') reply(searchKey); });

  // A filter belongs to the search it was switched on for (or the next search, if switched on elsewhere).
  // A different search switches it off; other pages of the same search keep it.
  async function init() {
    if (searchKey) {
      const { mode, lastSearch } = await chrome.storage.local.get({ mode: 'off', lastSearch: null });
      if (mode !== 'off' && lastSearch !== searchKey) {
        await chrome.storage.local.set(lastSearch === null ? { lastSearch: searchKey } : { mode: 'off' });
      }
    }
    await loadSettings();
  }
  init().catch(teardown);
})();
