// Global request gate shared by all Amazon tabs: hands out jittered start slots and
// backs off exponentially when a tab reports throttling (503 / captcha).
const GAP_MIN = 700, GAP_MAX = 1800;          // ms between request starts, randomized
const BACKOFF_BASE = 60e3, BACKOFF_MAX = 15 * 60e3;

let next = 0;
const state = { pauseUntil: 0, strikes: 0 };
const loaded = chrome.storage.session.get(state).then((s) => Object.assign(state, s));
const save = () => chrome.storage.session.set(state);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  loaded.then(() => {
    const now = Date.now();
    if (msg === 'slot') {
      const at = Math.max(now, next, state.pauseUntil);
      next = at + GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN);
      reply(at - now);
    } else if (msg === 'throttled') {
      // Ignore duplicate reports from requests already in flight during a pause.
      if (now >= state.pauseUntil) {
        state.pauseUntil = now + Math.min(BACKOFF_BASE * 2 ** state.strikes, BACKOFF_MAX) * (0.9 + Math.random() * 0.2);
        state.strikes++;
        save();
        chrome.action.setBadgeText({ text: '!' });
        chrome.action.setTitle({ title: `Amazon is throttling lookups; paused until ${new Date(state.pauseUntil).toLocaleTimeString()}` });
      }
      reply(state.pauseUntil - now);
    } else if (msg === 'ok') {
      if (state.strikes) {
        state.strikes = 0;
        save();
        chrome.action.setBadgeText({ text: '' });
        chrome.action.setTitle({ title: 'Country of origin filter' });
      }
      reply(0);
    }
  });
  return true;
});
