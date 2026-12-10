/* Android app glue: runs only inside the native app.
   1. chrome.storage.local on top of the app's own store, so tracker-bridge.js (below) works unchanged
      and the tracker exchanges data with the in-app MOI browser exactly as it does with the Chrome extension.
   2. Backup / share files, Open MOI site, daily permit notifications. */
(function () {
  if (!NATIVE) return;
  const Fleet = Capacitor.registerPlugin('Fleet');
  const LN = Capacitor.registerPlugin('LocalNotifications');

  /* ---------- error reporting: shows the real reason on the home screen ---------- */
  let bridgeErr = '';
  const errText = e => (e && (e.message || e.code || e.errorMessage)) || String(e);
  const showErr = (where, e) => {
    bridgeErr = where + ': ' + errText(e);
    const el = g('link');
    el.style.cssText = 'margin:0 0 12px;padding:10px 12px;border:2px solid var(--bad);border-radius:8px;font-size:12px;word-break:break-word;color:var(--bad)';
    el.textContent = 'Not connected. Error in ' + bridgeErr + '  (tap to retry)';
  };

  /* ---------- chrome.storage.local shim ---------- */
  const listeners = [];
  const keysOf = k => k == null ? [] : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k);
  const fire = ch => listeners.slice().forEach(fn => { try { fn(ch, 'local'); } catch (e) {} });
  window.chrome = window.chrome || {};
  window.chrome.storage = {
    local: {
      get: async k => Fleet.storageGet({ keys: keysOf(k) }),
      set: async v => { await Fleet.storageSet({ values: v }); const ch = {}; Object.keys(v).forEach(x => ch[x] = { newValue: v[x] }); fire(ch); },
      remove: async k => { await Fleet.storageRemove({ keys: keysOf(k) }); const ch = {}; keysOf(k).forEach(x => ch[x] = {}); fire(ch); }
    },
    onChanged: { addListener: fn => listeners.push(fn) }
  };
  // coming back from the MOI browser: look for new checks
  try { Promise.resolve(Fleet.addListener('resumed', () => fire({ fleetChanges: {}, fleetSiteChecks: {} }))).catch(() => {}); } catch (e) {}

  /* ---------- link between the tracker page and the store (same logic as tracker-bridge.js) ---------- */
  (() => {
    const KEY = 'fleetData', KID = 'fleetOwnerIds', KCH = 'fleetChanges', KSC = 'fleetSiteChecks';
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    async function pull() {
      try {
        const r = await chrome.storage.local.get([KCH, KSC]);
        window.postMessage({ source: 'fleet-bridge', type: 'pull', changes: r[KCH] || [], checks: Object.values(r[KSC] || {}) }, '*');
        bridgeErr = '';
      } catch (e) { if (!linked) showErr('reading app storage', e); }
    }
    window.__pull = pull;
    async function receive(m) {
      const r = await chrome.storage.local.get([KEY, KID, KCH]);
      const set = {};
      const done = m.handled || [];
      const rest = (r[KCH] || []).filter(c => !done.some(d => d.plate === c.plate && d.name === c.name && d.new === c.new));
      if (rest.length !== (r[KCH] || []).length) set[KCH] = rest;
      if (m.vehicles && m.vehicles.length && !same((r[KEY] || {}).vehicles, m.vehicles)) set[KEY] = { updated: Date.now(), vehicles: m.vehicles };
      const ids = Object.assign({}, r[KID] || {}, m.ownerIds || {});
      if (!same(r[KID] || {}, ids)) set[KID] = ids;
      if (Object.keys(set).length) await Fleet.storageSet({ values: set }); // no echo to listeners: avoids a loop
    }
    let queue = Promise.resolve();
    window.addEventListener('message', e => {
      const m = e.data;
      if (e.source !== window || !m || m.source !== 'fleet-tracker') return;
      if (m.type === 'changed') pull();
      if (m.type === 'state') queue = queue.then(() => receive(m)).catch(() => {});
    });
    chrome.storage.onChanged.addListener((c) => { if (c[KCH] || c[KSC]) pull(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
    pull();
    // retry for a few seconds in case the app side was still starting
    let tries = 0; const t = setInterval(() => { if (linked || ++tries > 8) return clearInterval(t); pull(); }, 1500);
    g('link').onclick = () => { if (!linked) { g('link').textContent = 'Connecting to the MOI browser…'; pull(); } };
    setTimeout(() => { if (!linked && bridgeErr) showErr('startup', bridgeErr); }, 3500);
  })();

  /* ---------- buttons ---------- */
  g('link').textContent = 'Connecting to the MOI browser…';
  g('c-dir').hidden = true; // folder picking does not exist on Android; choose the file instead
  g('moibtn').hidden = false;
  g('moibtn').onclick = () => Fleet.openMoi({}).catch(e => toast('Could not open the MOI browser: ' + (e.message || e)));
  g('testnotif').hidden = false;
  g('testnotif').onclick = async () => {
    try {
      if (!(await ensurePermission())) return toast('Notifications are blocked. Allow them in Android Settings > Apps > Fleet Permit Tracker.');
      await LN.schedule({ notifications: [{ id: 99, title: 'Fleet Permits: test', body: 'Notifications are working.', schedule: { at: new Date(Date.now() + 3000) }, channelId: 'permits', smallIcon: 'ic_stat_permit' }] });
      toast('Test notification in 3 seconds. Press Home to see it.');
    } catch (e) { toast('Notification test failed: ' + (e.message || e)); }
  };

  /* ---------- backup: save / share / restore ---------- */
  const MIME = { json: 'application/json', csv: 'text/csv', txt: 'text/plain' };
  async function saveOut(name, text, mime) {
    try {
      const r = await Fleet.saveFile({ name, text, mime: mime || MIME.json });
      if (r && r.saved) toast('Saved ' + r.name + '. Copy it to your computer to use it there.');
    } catch (e) { toast('Could not save: ' + (e.message || e)); }
  }
  window.saveToSharedFolder = async () => { persist(); await saveOut('tracker-database.json', exportText('json')); };
  window.saveAllToComputer = async () => { persist(); await saveOut('Fleet databases.json', exportText('all')); };
  window.shareBackup = async () => {
    persist();
    try { await Fleet.shareFile({ name: 'tracker-database.json', text: exportText('json'), mime: MIME.json }); }
    catch (e) { toast('Could not share: ' + (e.message || e)); }
  };
  g('x-save').onclick = async () => {
    const kind = g('x-kind').value, t = g('x-text').value;
    const ext = (kind === 'json' || kind === 'all') ? 'json' : kind === 'csv' ? 'csv' : 'txt';
    await saveOut(safe(kind === 'all' ? 'Fleet databases' : curName()) + '.' + ext, t, MIME[ext]);
  };

  /* ---------- daily permit notifications (one per morning while something is expired or due soon) ---------- */
  async function ensurePermission() {
    let p = await LN.checkPermissions();
    if (p.display !== 'granted') p = await LN.requestPermissions();
    if (p.display === 'granted') { try { await LN.createChannel({ id: 'permits', name: 'Permit expiry', description: 'Daily reminder of expired and expiring permits', importance: 4, visibility: 1 }); } catch (e) {} }
    return p.display === 'granted';
  }
  let scheduling = false;
  async function scheduleAlerts() {
    if (scheduling) return; scheduling = true;
    try {
      if (!(await ensurePermission())) return;
      const pend = await LN.getPending();
      const old = (pend.notifications || []).filter(n => n.id >= 100);
      if (old.length) await LN.cancel({ notifications: old.map(n => ({ id: n.id })) });
      const list = act(), items = [], nowT = new Date();
      for (let i = 0; i < 60; i++) {
        const day = new Date(T0.getFullYear(), T0.getMonth(), T0.getDate() + i);
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0, 0);
        if (at <= nowT) continue;
        const dl = v => Math.round((pd(v.exp) - day) / DAY);
        const by = (a, b) => a.exp.localeCompare(b.exp);
        const exp = list.filter(v => dl(v) < 0).sort(by), soon = list.filter(v => dl(v) >= 0 && dl(v) <= ALERT_DAYS).sort(by);
        if (!exp.length && !soon.length) continue;
        const line = v => { const d = dl(v); return v.name + ' (' + v.plate + ') - ' + (d < 0 ? (-d) + ' days overdue' : d === 0 ? 'expires today' : 'in ' + d + ' days'); };
        const all = [...exp, ...soon], lines = all.slice(0, 5).map(line);
        if (all.length > 5) lines.push('+' + (all.length - 5) + ' more');
        items.push({
          id: 100 + i, channelId: 'permits', smallIcon: 'ic_stat_permit',
          title: 'Fleet Permits: ' + exp.length + ' expired, ' + soon.length + ' due within ' + ALERT_DAYS + ' days',
          body: lines[0], largeBody: lines.join('\n'), summaryText: all.length + ' permits need attention',
          schedule: { at, allowWhileIdle: true }
        });
      }
      if (items.length) await LN.schedule({ notifications: items });
    } catch (e) {} finally { scheduling = false; }
  }
  let sig = '';
  setInterval(() => {
    const s = JSON.stringify([ALERT_DAYS, act().map(v => [v.name, v.plate, v.exp])]);
    if (s !== sig) { sig = s; scheduleAlerts(); }
  }, 5000);
  setTimeout(() => { sig = JSON.stringify([ALERT_DAYS, act().map(v => [v.name, v.plate, v.exp])]); scheduleAlerts(); }, 1500);
})();
