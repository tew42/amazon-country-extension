// Global request gate shared by all Amazon tabs: hands out jittered start slots and
// backs off exponentially when a tab reports throttling (503 / captcha).
const GAP_MIN = 700, GAP_MAX = 1800;          // ms between request starts, randomized
const BACKOFF_BASE = 60e3, BACKOFF_MAX = 15 * 60e3;
const CACHE_MAX_AGE = 180 * 864e5;            // matches the longest TTL in content.js

let next = 0, badge = false;
const state = { pauseUntil: 0, strikes: 0 };
const loaded = chrome.storage.session.get(state).then((s) => Object.assign(state, s));
const save = () => chrome.storage.session.set(state);

function showPaused(on) {
  if (on === badge) return;
  badge = on;
  chrome.action.setBadgeText({ text: on ? '!' : '' });
  chrome.action.setTitle({ title: on
    ? `Amazon is throttling lookups; paused until ${new Date(state.pauseUntil).toLocaleTimeString()}`
    : 'Country of origin filter' });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  loaded.then(() => {
    const now = Date.now();
    const paused = now < state.pauseUntil;
    if (!paused) showPaused(false);
    if (msg === 'slot') {
      const at = Math.max(now, next, state.pauseUntil);
      next = at + GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN);
      reply(at - now);
    } else if (msg === 'paused') {
      reply(paused ? state.pauseUntil - now : 0);
    } else if (msg === 'throttled') {
      // Ignore duplicate reports from requests already in flight during a pause.
      if (!paused) {
        state.pauseUntil = now + Math.min(BACKOFF_BASE * 2 ** state.strikes, BACKOFF_MAX) * (0.9 + Math.random() * 0.2);
        state.strikes++;
        save();
        showPaused(true);
      }
      reply(state.pauseUntil - now);
    } else if (msg === 'ok') {
      // Only a success after the pause proves Amazon is happy again; in-flight ones don't count.
      if (state.strikes && !paused) { state.strikes = 0; save(); }
      reply(0);
    }
  });
  return true;
});

// Drop cache entries nobody would use anymore (once per browser start / update).
async function prune() {
  const all = await chrome.storage.local.get(null);
  const now = Date.now();
  const old = Object.keys(all).filter((k) => k.startsWith('o:') && !(now - all[k].t < CACHE_MAX_AGE));
  if (old.length) await chrome.storage.local.remove(old);
}
chrome.runtime.onStartup.addListener(prune);
chrome.runtime.onInstalled.addListener(prune);
