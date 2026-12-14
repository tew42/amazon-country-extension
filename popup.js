const DEFAULTS = { countries: [], unknown: 'show', dim: false, flags: true }; // chrome.storage.sync
const lang = navigator.language;
const showFlags = COO.flagOk();
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// Searchable by local name, English name and code.
const countries = COO.list(lang).map((x) => ({ ...x, key: norm(`${x.name} ${COO.name(x.code, 'en')}`) }));
const $ = (s) => document.querySelector(s);
const q = $('#q');
let S;

const label = (c) => `${showFlags ? `${COO.flag(c)} ` : ''}${COO.name(c, lang)}`;

function save() {
  const { countries, unknown, dim, flags } = S;
  chrome.storage.sync.set({ countries, unknown, dim, flags });
  renderSelection();
}

// The search open in the current tab ('' or null if none): switching the filter on applies it to that search.
async function activeSearch() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return (await chrome.tabs.sendMessage(tab.id, 'searchKey')) || null;
  } catch { return null; } // not an Amazon tab
}

async function setMode(mode) {
  S.mode = mode;
  renderSelection();
  await chrome.storage.local.set(mode === 'off' ? { mode } : { mode, lastSearch: await activeSearch() });
}

function setCountry(code, on) {
  S.countries = on ? [...new Set([...S.countries, code])] : S.countries.filter((k) => k !== code);
  save();
}

function matches() {
  const text = q.value.trim(), n = norm(text);
  if (!n) return countries;
  // Aliases like "USA", "UK", "Holland" go first.
  const alias = COO.toCode(text, lang) || COO.toCode(text.toUpperCase(), lang);
  // Names starting with the text first, then a word starting with it, then anywhere ("ger": Germany before Algeria).
  const rank = (x) => (x.key.startsWith(n) ? 0 : ` ${x.key}`.includes(` ${n}`) ? 1 : 2);
  const hits = countries.filter((x) => x.key.includes(n) || x.code.toLowerCase() === n)
    .map((x) => [rank(x), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const first = countries.find((x) => x.code === alias);
  return first ? [first, ...hits.filter((x) => x !== first)] : hits;
}

function renderList() {
  const rows = matches().map((x) => {
    const row = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.code = x.code;
    cb.checked = S.countries.includes(x.code);
    cb.onchange = () => setCountry(x.code, cb.checked);
    row.append(cb, ` ${label(x.code)}`);
    return row;
  });
  if (!rows.length) rows.push(Object.assign(document.createElement('div'), { className: 'muted', textContent: 'No matching country' }));
  $('#list').replaceChildren(...rows);
  $('#list').scrollTop = 0;
}

function renderSelection() {
  document.querySelector(`[name=mode][value=${S.mode}]`).checked = true;
  document.querySelector(`[name=unknown][value=${S.unknown}]`).checked = true;
  $('#flags').checked = S.flags;
  $('#dim').checked = S.dim;
  const chips = S.countries.map((c) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = label(c);
    const x = document.createElement('button');
    x.textContent = '×';
    x.title = 'Remove';
    x.onclick = () => setCountry(c, false);
    chip.append(x);
    return chip;
  });
  if (!chips.length) chips.push(Object.assign(document.createElement('span'), { className: 'muted', textContent: 'No countries selected' }));
  $('#chips').replaceChildren(...chips);
  for (const cb of document.querySelectorAll('#list input')) cb.checked = S.countries.includes(cb.dataset.code);
}

q.addEventListener('input', () => { q.classList.remove('bad'); renderList(); });
q.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = q.value.trim() && matches()[0];
  if (!first) { q.classList.add('bad'); return; }
  setCountry(first.code, true);
  q.value = '';
  renderList();
});
document.querySelectorAll('[name=mode]').forEach((r) => r.onchange = () => setMode(r.value));
document.querySelectorAll('[name=unknown]').forEach((r) => r.onchange = () => { S.unknown = r.value; save(); });
$('#flags').onchange = (e) => { S.flags = e.target.checked; save(); };
$('#dim').onchange = (e) => { S.dim = e.target.checked; save(); };

async function showCache() {
  const kb = Math.round((await chrome.storage.local.getBytesInUse(null)) / 1024);
  $('#cache').textContent = `Cache: ${kb} KB`;
}
$('#clear').onclick = async () => {
  const keys = chrome.storage.local.getKeys
    ? await chrome.storage.local.getKeys() : Object.keys(await chrome.storage.local.get(null));
  await chrome.storage.local.remove(keys.filter((k) => k.startsWith('o:'))); // keep mode
  showCache();
};

Promise.all([chrome.storage.sync.get(DEFAULTS), chrome.storage.local.get({ mode: 'off' })]).then(([prefs, { mode }]) => {
  S = { ...prefs, mode };
  renderList();
  renderSelection();
});
showCache();
