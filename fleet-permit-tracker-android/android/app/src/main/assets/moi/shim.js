// Gives the extension scripts (content.js, violation.js) the bits of the Chrome extension API they use,
// on top of the app's own storage. Runs first, in the page, inside the in-app MOI browser.
(() => {
  if (window.__fleetShim) return; window.__fleetShim = true;
  if (!window.FleetNative) { console.warn('Fleet helper: app bridge not available'); return; }
  let seq = 0; const pend = {}; const listeners = [];
  FleetNative.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    const f = pend[m.id]; if (f) { delete pend[m.id]; f(m.result || {}); }
  };
  const call = (op, extra) => new Promise(res => {
    const id = ++seq; pend[id] = res;
    FleetNative.postMessage(JSON.stringify(Object.assign({ id, op }, extra)));
  });
  const keysOf = k => k == null ? [] : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k);
  const fire = ch => { if (ch && Object.keys(ch).length) listeners.slice().forEach(fn => { try { fn(ch, 'local'); } catch (e) {} }); };
  const wrap = (p, cb) => { if (typeof cb === 'function') p.then(r => cb(r)); return p; };
  const local = {
    get(k, cb) {
      const defaults = (k && typeof k === 'object' && !Array.isArray(k)) ? k : null;
      return wrap(call('get', { keys: keysOf(k) }).then(r => defaults ? Object.assign({}, defaults, r) : r), cb);
    },
    set(v, cb) { return wrap(call('set', { values: v }).then(r => { fire(r.changes); }), cb); },
    remove(k, cb) { return wrap(call('remove', { keys: keysOf(k) }).then(r => { fire(r.changes); }), cb); }
  };
  window.chrome = window.chrome || {};
  window.chrome.storage = { local, onChanged: { addListener: fn => listeners.push(fn) } };
  // clipboard: the WebView may block it, so go through the app
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => call('copy', { text: String(t) }).then(() => undefined) } });
  } catch (e) {}
})();
