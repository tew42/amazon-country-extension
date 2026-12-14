const DEFAULTS = { mode: 'off', countries: [], unknown: 'show', dim: false, flags: true };
const lang = navigator.language;
const list = COO.list(lang);
const byName = new Map(list.map((x) => [x.name.toLowerCase(), x.code]));
const $ = (s) => document.querySelector(s);
let S;

document.getElementById('countries').append(...list.map((x) => new Option(x.name)));

function save() { chrome.storage.sync.set(S); render(); }

function render() {
  document.querySelector(`[name=mode][value=${S.mode}]`).checked = true;
  document.querySelector(`[name=unknown][value=${S.unknown}]`).checked = true;
  $('#flags').checked = S.flags;
  $('#dim').checked = S.dim;
  $('#chips').replaceChildren(...S.countries.map((c) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = `${COO.flag(c)} ${COO.name(c, lang)}`;
    const x = document.createElement('button');
    x.textContent = '×';
    x.title = 'Remove';
    x.onclick = () => { S.countries = S.countries.filter((k) => k !== c); save(); };
    chip.append(x);
    return chip;
  }));
}

function add() {
  const input = $('#add'), v = input.value.trim();
  if (!v) return;
  const code = byName.get(v.toLowerCase()) || COO.toCode(v, lang) || COO.toCode(v.toUpperCase(), lang);
  if (!code) { input.classList.add('bad'); input.title = 'Unknown country'; return; }
  if (!S.countries.includes(code)) S.countries.push(code);
  input.value = '';
  save();
}

$('#add').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
$('#add').addEventListener('input', (e) => { e.target.classList.remove('bad'); e.target.title = ''; });
$('#add').addEventListener('change', () => { if (byName.has($('#add').value.trim().toLowerCase())) add(); });
document.querySelectorAll('[name=mode]').forEach((r) => r.onchange = () => { S.mode = r.value; save(); });
document.querySelectorAll('[name=unknown]').forEach((r) => r.onchange = () => { S.unknown = r.value; save(); });
$('#flags').onchange = (e) => { S.flags = e.target.checked; save(); };
$('#dim').onchange = (e) => { S.dim = e.target.checked; save(); };

async function showCache() {
  const kb = Math.round((await chrome.storage.local.getBytesInUse(null)) / 1024);
  $('#cache').textContent = `Cache: ${kb} KB`;
}
$('#clear').onclick = async () => { await chrome.storage.local.clear(); showCache(); };

chrome.storage.sync.get(DEFAULTS).then((s) => { S = s; render(); });
showCache();
