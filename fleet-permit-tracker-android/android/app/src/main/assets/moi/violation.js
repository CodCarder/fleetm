// Fleet Permit Tracker - violation page identifier for https://fees2.moi.gov.qa/
// When a violation list / details view is on screen, every plate number that belongs to your fleet
// is highlighted in the page with a small badge (vehicle + owner), and a side panel on the RIGHT
// lists those vehicles. Click a card in the panel to jump to that plate in the page.
(() => {
  if (window.__fleetViolation) return; window.__fleetViolation = true;
  const KEY = 'fleetData';
  let DATA = null, root, host, body, head, tg, timer, obs;
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const toLatin = s => String(s || '').replace(/[٠-٩]/g, d => AR.indexOf(d)); // same length, so indexes stay valid
  const digitsOf = p => { const m = toLatin(p).match(/\d+/g) || []; return m.sort((a, b) => b.length - a.length)[0] || ''; };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const left = exp => { const [y, m, d] = exp.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today) / 864e5); };
  const status = exp => { const d = left(exp); return d < 0 ? 'Permit expired' : d === 0 ? 'Permit expires today' : d <= 30 ? 'Permit: ' + d + (d === 1 ? ' day' : ' days') + ' left' : 'Permit valid'; };
  const fmt = exp => { const [y, m, d] = exp.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SKIP = 'script,style,noscript,textarea,input,select,option,code,[data-fleet-mark],[data-fleet-badge],#fleet-permit-helper,#fleet-violation-panel';

  /* ---------- side panel (right side, shadow DOM) ---------- */
  function build() {
    host = document.createElement('div');
    host.id = 'fleet-violation-panel';
    host.style.cssText = 'position:fixed;right:16px;top:80px;z-index:2147483646;direction:ltr;display:none';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
<style>
*{box-sizing:border-box}
.p{width:300px;max-width:calc(100vw - 32px);background:#fff;color:#10201f;border:1px solid #b9c7c5;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.22);font:13px/1.45 system-ui,Segoe UI,Arial,sans-serif;overflow:hidden}
.h{display:flex;justify-content:space-between;align-items:center;background:#0b6e6a;color:#fff;padding:8px 12px}
.h b{font-size:13px}
.h button{all:unset;cursor:pointer;padding:0 6px;font-size:18px;line-height:1}
.b{padding:10px 12px;display:grid;gap:8px;max-height:70vh;overflow:auto}
.b[hidden]{display:none}
.card{all:unset;display:block;cursor:pointer;border:1px solid #1c7a46;border-radius:8px;padding:8px 10px;background:#e9f6ee}
.card:hover{filter:brightness(.97)}
.card:focus-visible{outline:2px solid #0b6e6a}
.card b{font-size:14px}
.m{font-size:12px;color:#4b5b59}
.pill{display:inline-block;font-size:11px;font-weight:700;border-radius:99px;padding:1px 8px;margin-top:3px}
.s-exp{background:#fbe4e1;color:#c2352b}.s-soon{background:#fdebd9;color:#c75d0a}.s-ok{background:#dff1e6;color:#1c7a46}
.t{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#4b5b59;font-weight:600}
</style>
<div class="p"><div class="h"><b id="hd">Fleet vehicles on this page</b><button id="tg" title="Show or hide" aria-label="Show or hide">–</button></div>
<div class="b" id="bd"></div></div>`;
    document.documentElement.appendChild(host);
    body = root.getElementById('bd'); head = root.getElementById('hd'); tg = root.getElementById('tg');
    // on a phone start collapsed so the page stays readable
    if (window.innerWidth < 700) { body.hidden = true; tg.textContent = '+'; host.style.top = '12px'; }
    tg.onclick = () => { body.hidden = !body.hidden; tg.textContent = body.hidden ? '+' : '–'; };
    root.addEventListener('click', e => {
      const c = e.target.closest('[data-digits]'); if (!c) return;
      const m = [...document.querySelectorAll('[data-fleet-mark]')].filter(x => x.dataset.fleetDigits === c.dataset.digits);
      const n = (+c.dataset.i || 0) % (m.length || 1); c.dataset.i = n + 1;
      const el = m[n]; if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const old = el.style.background; el.style.background = '#ffb74d';
      setTimeout(() => { el.style.background = old; }, 1200);
    });
  }

  function render(found) {
    if (!found.size) { host.style.display = 'none'; return; }
    host.style.display = 'block';
    const list = [];
    found.forEach((f, d) => f.vs.forEach(v => list.push({ v, d, n: f.n })));
    head.textContent = 'Fleet vehicles on this page (' + list.length + ')';
    const groups = new Map();
    list.sort((a, b) => a.v.owner.localeCompare(b.v.owner) || b.n - a.n).forEach(x => { if (!groups.has(x.v.owner)) groups.set(x.v.owner, []); groups.get(x.v.owner).push(x); });
    body.innerHTML = [...groups].map(([o, xs]) => `<div class="t">${esc(o)} · ${xs.length} vehicle${xs.length === 1 ? '' : 's'}</div>` + xs.map(({ v, d, n }) => {
      const x = left(v.exp), c = x < 0 ? 's-exp' : x <= 30 ? 's-soon' : 's-ok';
      return `<button class="card" data-digits="${esc(d)}"><b>${esc(v.name)}</b><div class="m">Plate ${esc(v.plate)}${v.profile ? ' · ' + esc(v.profile) : ''} · seen ${n}×</div><span class="pill ${c}">${esc(status(v.exp))}${x <= 30 ? ' · ' + fmt(v.exp) : ''}</span></button>`;
    }).join('')).join('');
  }

  /* ---------- find and mark plates in the page ---------- */
  function scan() {
    if (obs) obs.disconnect();
    try {
      const idx = new Map();
      ((DATA && DATA.vehicles) || []).forEach(v => { const d = digitsOf(v.plate); if (d.length >= 4) { if (!idx.has(d)) idx.set(d, []); idx.get(d).push(v); } });
      if (!idx.size) { render(new Map()); return; }
      const re = new RegExp('(?<!\\d)(' + [...idx.keys()].sort((a, b) => b.length - a.length).join('|') + ')(?!\\d)', 'g');

      // collect fresh text nodes that contain a fleet plate
      const nodes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: n => {
          if (!n.nodeValue || n.nodeValue.length < 4) return NodeFilter.FILTER_REJECT;
          const p = n.parentElement; if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
          re.lastIndex = 0; return re.test(toLatin(n.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      while (w.nextNode()) nodes.push(w.currentNode);

      nodes.forEach(node => {
        const text = node.nodeValue, lat = toLatin(text), frag = document.createDocumentFragment();
        let m, last = 0; re.lastIndex = 0;
        while ((m = re.exec(lat))) {
          const s = m.index, e = s + m[0].length;
          if (s > last) frag.appendChild(document.createTextNode(text.slice(last, s)));
          const mark = document.createElement('span');
          mark.setAttribute('data-fleet-mark', '1'); mark.dataset.fleetDigits = m[1]; mark.textContent = text.slice(s, e);
          mark.style.cssText = 'background:#fff2a8;outline:2px solid #0b6e6a;border-radius:3px;padding:0 2px';
          const badge = document.createElement('span');
          badge.setAttribute('data-fleet-badge', '1');
          badge.textContent = '← ' + idx.get(m[1]).map(v => v.name + ' (' + v.owner + ')').join(' / ');
          badge.style.cssText = 'display:inline-block;background:#0b6e6a;color:#fff;font:600 11px system-ui,Segoe UI,Arial,sans-serif;border-radius:4px;padding:1px 6px;margin:0 6px;white-space:nowrap;direction:ltr;vertical-align:middle';
          frag.appendChild(mark); frag.appendChild(badge);
          last = e;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        if (node.parentNode) node.parentNode.replaceChild(frag, node);
      });

      // summary from marks that are really in the page now
      const found = new Map();
      document.querySelectorAll('[data-fleet-mark]').forEach(el => {
        const d = el.dataset.fleetDigits, vs = idx.get(d); if (!vs) return;
        const f = found.get(d) || { vs, n: 0 }; f.n++; found.set(d, f);
      });
      render(found);
    } finally {
      if (obs && document.body) obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(scan, 500); };

  /* ---------- start ---------- */
  function load() { chrome.storage.local.get(KEY, r => { DATA = r[KEY] || null; scan(); }); }
  build();
  obs = new MutationObserver(later);
  load();
  chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c[KEY]) load(); });
})();
