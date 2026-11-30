/**
 * NICE Desktop — Code's browser
 *
 * One web page per window that the Code agent and the user share: the user
 * sees it in the Browser tab of Code's panel, and the agent opens, reads and
 * acts on it through NiceDesktop.browser. It is an Electron WebContentsView
 * owned by this process, laid over the spot the page reserves for it.
 *
 * The page it shows is any website, so it is kept apart from NICE:
 *  - its own session (cookies, storage, cache), never NICE's;
 *  - no preload, sandboxed, no Node, so it cannot reach NiceDesktop;
 *  - http and https only: it cannot open nice://, file:, or anything else;
 *  - no permissions (camera, location, notifications, ...), no Bluetooth,
 *    USB, HID or serial device choosers, and no downloads;
 *  - new windows open in the same view instead.
 * The scripts that read and point at the page run in an isolated world, so
 * the site's own scripts cannot see or change them.
 *
 * Opening, clicking, typing and keys can carry the site (host:port) the user
 * approved them for, and are refused when the page is on another one by the
 * time they run. A click lands only when the element it is for is what sits
 * at that point, never an overlay or a frame on top of it.
 *
 * Its session persists, so sites stay signed in between runs of the app.
 */

const PARTITION = 'persist:nice-code-browser';
const WORLD_ID = 1717;                 // the isolated world NICE's reading scripts run in, inside the web page
const LOAD_TIMEOUT_MS = 30000;
const SCRIPT_TIMEOUT_MS = 10000;
const SETTLE_MS = 400;                 // after a click or key, how long to look for a navigation
const TEXT_MAX = 20000;                // characters of page text the agent gets per read
const ELEMENTS_MAX = 250;              // interactive elements listed per read
const CONSOLE_MAX = 200;
const SHOT_MAX_WIDTH = 1280;           // screenshots wider than this are scaled down
const SHOT_JPEG_QUALITY = 70;
const PICK_TIMEOUT_MS = 10 * 60 * 1000;  // a pick nobody finishes ends on its own
const PICK_PAINT_MS = 150;            // after the toolbar goes, before the screenshot
const AGENT_INPUT_HOLD_MS = 300;       // how long the agent's input stays its own (see _asAgent)
const PICK_HTML_MAX = 6000;            // characters of the picked element's HTML
const PICK_TEXT_MAX = 600;
const DEFAULT_SIZE = { width: 1024, height: 768 };
const SHOW_WAIT_MS = 3000;             // how long input waits for the browser's first showing

// Addresses typed without a scheme that load over http: this machine.
// CodeTools.siteOf keeps the same rule, so a site is approved by the host
// it loads as.
const LOCAL_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|[a-z0-9-]+\.localhost)(:\d+)?$/i;

const _err = (code, message) => Object.assign(new Error(message), { code });

/** True for an http or https URL. */
function isWebUrl(url) {
  try { const u = new URL(String(url)); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}

/**
 * What the user or the agent typed, as a URL to load, or null.
 * "localhost:3000" becomes http://localhost:3000/, "example.com/docs"
 * https://example.com/docs. Only http and https, and never a URL with a
 * user name or password in it.
 */
function normalizeUrl(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const hostPart = s.split(/[/?#]/)[0];
    if (LOCAL_HOST.test(hostPart)) s = 'http://' + s;
    else if (/^[^/?#]+\.[a-z]{2,}(:\d+)?$/i.test(hostPart) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(hostPart)) s = 'https://' + s;
    else return null;
  }
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password || !u.hostname) return null;
  return u.href;
}

/** The host (with any port) of a web URL, or ''. */
function hostOf(url) {
  try { const u = new URL(String(url)); return (u.protocol === 'http:' || u.protocol === 'https:') ? u.host : ''; } catch { return ''; }
}

const KEY_NAMES = {
  enter: 'Enter', return: 'Enter', tab: 'Tab', escape: 'Escape', esc: 'Escape', backspace: 'Backspace',
  delete: 'Delete', space: 'Space', up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
};
// For the DevTools protocol's key events: the DOM key name, the Windows
// virtual key code Chromium matches on, and the modifier bits.
const CDP_KEYS = {
  Enter: ['Enter', 13], Tab: ['Tab', 9], Escape: ['Escape', 27], Backspace: ['Backspace', 8], Delete: ['Delete', 46],
  Space: [' ', 32], Up: ['ArrowUp', 38], Down: ['ArrowDown', 40], Left: ['ArrowLeft', 37], Right: ['ArrowRight', 39],
  Home: ['Home', 36], End: ['End', 35], PageUp: ['PageUp', 33], PageDown: ['PageDown', 34],
};
const CDP_MODIFIER_BITS = { alt: 1, control: 2, meta: 4, shift: 8 };

/** A parseKey result as { key, code, windowsVirtualKeyCode, modifiers, text } for Input.dispatchKeyEvent. */
function cdpKey(k) {
  let key, vk;
  if (CDP_KEYS[k.keyCode]) [key, vk] = CDP_KEYS[k.keyCode];
  else if (/^F\d+$/.test(k.keyCode)) { key = k.keyCode; vk = 111 + Number(k.keyCode.slice(1)); }
  else { key = k.char || k.keyCode; vk = k.keyCode.toUpperCase().charCodeAt(0); }
  const mods = k.modifiers.reduce((n, m) => n | (CDP_MODIFIER_BITS[m] || 0), 0);
  const code = /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^\d$/.test(key) ? 'Digit' + key : key === ' ' ? 'Space' : key;
  return { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, text: k.char || undefined };
}

const MODIFIERS = { ctrl: 'control', control: 'control', shift: 'shift', alt: 'alt', option: 'alt', cmd: 'meta', command: 'meta', meta: 'meta', super: 'meta' };

/**
 * "Enter", "ctrl+a", "Shift+Tab" → { keyCode, modifiers, char } for
 * webContents.sendInputEvent, or null for something it does not know.
 * `char` is the text a key types (a letter, a space, Enter's \r), sent as a
 * char event so forms submit and fields fill as if typed.
 */
function parseKey(spec) {
  const parts = String(spec || '').trim().split('+').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const modifiers = [];
  for (const p of parts.slice(0, -1)) {
    const m = MODIFIERS[p.toLowerCase()];
    if (!m) return null;
    if (!modifiers.includes(m)) modifiers.push(m);
  }
  const last = parts[parts.length - 1];
  const named = KEY_NAMES[last.toLowerCase()];
  const fn = /^f([1-9]|1[0-2])$/i.test(last) ? last.toUpperCase() : null;
  let keyCode, char = null;
  if (named) { keyCode = named; char = named === 'Enter' ? '\r' : named === 'Space' ? ' ' : null; }
  else if (fn) keyCode = fn;
  else if (last.length === 1) { keyCode = last; char = last; }
  else return null;
  // A shortcut (ctrl+a) types nothing; shift alone still types its key, as a capital.
  if (modifiers.some(m => m !== 'shift')) char = null;
  else if (char && modifiers.includes('shift')) char = char.toUpperCase();
  return { keyCode, modifiers, char };
}

/* ── Scripts run in the page's isolated world ──
   Written as functions so tests can run them in jsdom; the host sends their
   source. Refs live in a Map in the isolated world: the page's scripts
   cannot see it, and a new document starts it empty. */

function pageSnapshot(opts) {
  const o = opts || {};
  const W = window;
  if (!W.__niceRefs || W.__niceRefsDoc !== document) { W.__niceRefs = new Map(); W.__niceRefsDoc = document; W.__niceRefSeq = 0; W.__niceRefOf = new WeakMap(); }
  const refs = W.__niceRefs;
  const SEL = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="combobox"], [role="textbox"], [contenteditable=""], [contenteditable="true"], [onclick], [tabindex]:not([tabindex="-1"])';
  const editable = (el) => !!el.isContentEditable || ['', 'true', 'plaintext-only'].includes(el.getAttribute('contenteditable'));
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0 && el.getClientRects().length === 0) return false;
    const cs = W.getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const labelOf = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\s+/).map(id => { const x = document.getElementById(id); return x ? x.textContent : ''; }).join(' '); if (t.trim()) return t; }
    if (el.labels && el.labels.length) return el.labels[0].textContent;
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type)) return el.value;
    const img = el.querySelector('img[alt]');
    if (img && !el.textContent.trim()) return img.getAttribute('alt');
    return el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || el.getAttribute('name') || '';
  };
  const roleOf = (el) => {
    const r = el.getAttribute('role');
    if (r) return r;
    const t = el.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'input') { const ty = (el.type || 'text').toLowerCase(); return ty === 'checkbox' || ty === 'radio' ? ty : /^(submit|button|reset|image)$/.test(ty) ? 'button' : 'textbox'; }
    if (t === 'textarea') return 'textbox';
    if (t === 'select') return 'combobox';
    if (t === 'summary') return 'button';
    if (editable(el)) return 'textbox';
    return t === 'button' ? 'button' : 'clickable';
  };
  const elements = [];
  let more = 0;
  for (const el of document.querySelectorAll(SEL)) {
    if (el.disabled || !visible(el)) continue;
    if (elements.length >= (o.elementsMax || 250)) { more++; continue; }
    let ref = W.__niceRefOf.get(el);
    if (!ref) { ref = String(++W.__niceRefSeq); W.__niceRefOf.set(el, ref); refs.set(ref, el); }
    const role = roleOf(el);
    const item = { ref, role, name: clip(labelOf(el), 80) };
    if (role === 'link') item.href = clip(el.href, 200);
    if (role === 'textbox' || role === 'combobox') {
      const v = editable(el) ? el.textContent : el.value;
      if (v) item.value = clip(el.type === 'password' ? '••••' : v, 80);
      if (el.getAttribute('placeholder')) item.placeholder = clip(el.getAttribute('placeholder'), 60);
    }
    if (role === 'checkbox' || role === 'radio') item.checked = !!el.checked || el.getAttribute('aria-checked') === 'true';
    elements.push(item);
  }
  const body = document.body;
  let text = body ? (body.innerText || body.textContent || '') : '';
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const max = o.textMax || 20000;
  const cut = text.length > max;
  return {
    url: location.href, title: document.title,
    text: cut ? text.slice(0, max) : text, textCut: cut ? text.length - max : 0,
    elements, moreElements: more,
    scroll: { y: Math.round(W.scrollY), height: Math.round(document.documentElement.scrollHeight), view: Math.round(W.innerHeight) },
  };
}

// Finds a ref from the last read, scrolls it into view and says where its
// middle is, for a click. `focus` also focuses it; `select` selects what it
// holds, so typed text replaces it.
function pageLocate(args) {
  const W = window;
  const refs = (W.__niceRefsDoc === document && W.__niceRefs) || null;
  const el = refs && refs.get(String(args.ref));
  if (!el) return { error: 'ENOREF' };
  if (!el.isConnected) return { error: 'EGONE' };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  if (args.hitTest) {
    // What a click at the middle would land on. It counts when that is the
    // element, something inside it, or a label for it.
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    const ok = hit && (hit === el || el.contains(hit) || (hit.closest && hit.closest('label') && hit.closest('label').control === el));
    if (!ok) {
      const what = !hit ? 'nothing' : hit.tagName === 'IFRAME' ? 'a frame from another page' : (hit.getAttribute('aria-label') || (hit.textContent || '').trim() || hit.tagName.toLowerCase()).replace(/\s+/g, ' ').slice(0, 60);
      return { error: 'EOBSCURED', by: what };
    }
  }
  if (args.focus && typeof el.focus === 'function') el.focus();
  if (args.select) {
    if (typeof el.select === 'function') el.select();
    else if (el.isContentEditable) { const range = document.createRange(); range.selectNodeContents(el); const s = W.getSelection(); s.removeAllRanges(); s.addRange(range); }
  }
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height, vw: W.innerWidth, vh: W.innerHeight };
}

function pageScroll(args) {
  const W = window;
  const dy = (args.direction === 'up' ? -1 : 1) * Math.round(W.innerHeight * 0.8);
  W.scrollBy(0, dy);
  return { y: Math.round(W.scrollY), height: Math.round(document.documentElement.scrollHeight), view: Math.round(W.innerHeight) };
}

// The user points at an element, or marks the page up, for the prompt:
// a toolbar and a layer over the page, in a closed shadow root the page's
// scripts can't look into. Only the user's own input counts (isTrusted),
// so the page can't pick for them. Resolves with the element picked (its
// selector, HTML, styles, size), { marks: true } when only marks are sent,
// or { cancelled: true }; the marks and the picked outline stay on screen
// for the host's screenshot until pageUnpick.
function pagePick(args) {
  const W = window, D = document;
  if (W.__nicePick) W.__nicePick.cancel();
  const BLUE = '#2563eb';
  const COLORS = [['Red', '#e5484d'], ['Orange', '#f2802f'], ['Yellow', '#f5c518'], ['Green', '#4caf50'], ['Blue', '#3b82f6'], ['Black', '#1f1f1f'], ['White', '#ffffff']];
  const LIGHT = ['#ffffff', '#f5c518'];   // inks that need a dark backing behind text
  const WIDTHS = [['Thin', 2], ['Medium', 4], ['Thick', 8]];
  const htmlMax = args.htmlMax || 6000, textMax = args.textMax || 600;
  return new Promise((resolve) => {
    const host = D.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const css = (el, props) => { for (const k in props) el.style.setProperty(k, props[k], 'important'); return el; };
    const make = (tag, props) => css(D.createElement(tag), props || {});
    css(host, { position: 'fixed', inset: '0', 'z-index': '2147483647', 'pointer-events': 'none', margin: '0', padding: '0', border: '0', background: 'transparent' });
    const dpr = W.devicePixelRatio || 1;
    const canvas = make('canvas', { position: 'fixed', inset: '0', width: '100vw', height: '100vh', 'pointer-events': 'none', cursor: 'crosshair' });
    canvas.width = Math.round(W.innerWidth * dpr); canvas.height = Math.round(W.innerHeight * dpr);
    const g = canvas.getContext('2d');
    if (g) { g.scale(dpr, dpr); g.lineCap = 'round'; g.lineJoin = 'round'; }
    const box = make('div', { position: 'fixed', display: 'none', border: '2px solid ' + BLUE, background: 'rgba(37,99,235,0.08)', 'border-radius': '2px', 'pointer-events': 'none', 'box-sizing': 'border-box' });
    const label = make('div', { position: 'fixed', display: 'none', 'pointer-events': 'none', background: BLUE, color: '#fff', font: '600 11px/1.4 -apple-system, system-ui, sans-serif', padding: '2px 6px', 'border-radius': '4px', 'white-space': 'nowrap' });
    const bar = make('div', { position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)', display: 'flex', gap: '4px', padding: '6px', background: '#fff', 'border-radius': '14px', border: '1px solid rgba(0,0,0,0.12)', 'box-shadow': '0 6px 24px rgba(0,0,0,0.18)', 'pointer-events': 'auto', font: '13px -apple-system, system-ui, sans-serif', 'align-items': 'center', 'max-width': 'calc(100vw - 16px)', 'box-sizing': 'border-box', 'z-index': '2' });
    const ICONS = {
      select: ['M5 3l14 7-6 2-2 6z'],
      pen: ['M16 3l5 5L8 21H3v-5z', 'M13 6l5 5'],
      rect: ['M4 4h16v16H4z'],
      text: ['M5 6V4h14v2', 'M12 4v16', 'M9 20h6'],
      send: ['M5 12l5 5L20 7'],
      close: ['M6 6l12 12', 'M18 6L6 18'],
    };
    const NAMES = { select: 'Select an element', pen: 'Draw', rect: 'Rectangle', text: 'Text', color: 'Color', width: 'Line width', send: 'Add to chat', close: 'Close' };
    let ink = COLORS[0][1], lineW = WIDTHS[1][1];
    const svgOf = (paths, filled) => {
      const svg = D.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20');
      svg.setAttribute('fill', filled ? 'currentColor' : 'none'); svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.75'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
      for (const d of paths) { const path = D.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', d); svg.appendChild(path); }
      return svg;
    };
    const swatch = (color, size) => make('span', { display: 'inline-block', width: size + 'px', height: size + 'px', 'border-radius': '50%', background: color, 'box-sizing': 'border-box', border: color === '#ffffff' ? '1.5px solid #888' : '0', 'flex-shrink': '0' });
    const stroke = (w) => make('span', { display: 'inline-block', width: '20px', height: w + 'px', 'border-radius': w + 'px', background: '#111', 'flex-shrink': '0' });
    const buttons = {};
    for (const k of ['select', 'pen', 'rect', 'text', 'color', 'width', 'send', 'close']) {
      const b = make('button', { display: 'flex', 'align-items': 'center', 'justify-content': 'center', 'min-width': '36px', height: '36px', padding: k === 'send' ? '0 12px' : '0', border: '0', 'border-radius': '10px', background: k === 'send' ? '#f2f2f2' : 'transparent', color: '#111', cursor: 'pointer', font: '500 14px -apple-system, system-ui, sans-serif', 'white-space': 'nowrap' });
      b.type = 'button'; b.title = NAMES[k]; b.setAttribute('aria-label', NAMES[k]);
      if (k === 'send') {
        // Its words when there is room, a check when the panel is narrow.
        const words = make('span', {}); words.textContent = NAMES[k];
        const tick = svgOf(ICONS.send); tick.style.setProperty('display', 'none', 'important');
        b.append(words, tick); b._words = words; b._tick = tick;
      } else if (ICONS[k]) b.appendChild(svgOf(ICONS[k], k === 'select'));
      if (k === 'color' || k === 'width') { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); }
      buttons[k] = b; bar.appendChild(b);
    }
    // The browser panel can be 320px wide: there the toolbar packs tighter.
    const fit = () => { pack(false); if (bar.scrollWidth > W.innerWidth - 16) pack(true); };
    const pack = (narrow) => {
      css(bar, { gap: narrow ? '0px' : '4px', padding: narrow ? '4px' : '6px', bottom: narrow ? '12px' : '24px' });
      for (const k in buttons) css(buttons[k], { 'min-width': narrow ? '32px' : '36px', height: narrow ? '32px' : '36px' });
      css(buttons.send, { padding: narrow ? '0' : '0 12px', background: narrow ? 'transparent' : '#f2f2f2' });
      buttons.send._words.style.setProperty('display', narrow ? 'none' : 'inline', 'important');
      buttons.send._tick.style.setProperty('display', narrow ? 'inline' : 'none', 'important');
    };
    // The colour and width menus open above the toolbar, as Claude's do.
    const menu = make('div', { position: 'absolute', bottom: 'calc(100% + 8px)', display: 'none', 'flex-direction': 'column', padding: '6px', background: '#fff', 'border-radius': '14px', border: '1px solid rgba(0,0,0,0.12)', 'box-shadow': '0 6px 24px rgba(0,0,0,0.18)', 'min-width': '180px', 'overflow-y': 'auto', 'box-sizing': 'border-box' });
    menu.setAttribute('role', 'menu');
    bar.appendChild(menu);
    let menuFor = null;
    const paintPickers = () => {
      buttons.color.replaceChildren(swatch(ink, 20));
      buttons.width.replaceChildren(stroke(lineW));
      const on = marks;
      css(buttons.send, { opacity: on ? '1' : '0.45', cursor: on ? 'pointer' : 'default' });
      buttons.send.setAttribute('aria-disabled', on ? 'false' : 'true');
    };
    const closeMenu = (refocus) => {
      const was = menuFor;
      menuFor = null; css(menu, { display: 'none' });
      if (refocus && was) (typing || buttons[was]).focus();
      for (const k of ['color', 'width']) { css(buttons[k], { background: 'transparent' }); buttons[k].setAttribute('aria-expanded', 'false'); }
    };
    const openMenu = (which) => {
      if (menuFor === which) { closeMenu(); return; }
      menuFor = which;
      const list = which === 'color' ? COLORS : WIDTHS;
      const current = which === 'color' ? ink : lineW;
      const items = list.map(([name, v]) => {
        const it = make('button', { display: 'flex', 'align-items': 'center', gap: '12px', height: '40px', 'flex-shrink': '0', padding: '0 10px', border: '0', 'border-radius': '8px', background: 'transparent', color: '#111', cursor: 'pointer', font: '15px -apple-system, system-ui, sans-serif', 'text-align': 'left' });
        it.type = 'button'; it.setAttribute('role', 'menuitemradio'); it.setAttribute('aria-checked', v === current ? 'true' : 'false');
        it.dataset.menu = which; it.dataset.value = String(v);
        const name_ = make('span', { flex: '1' }); name_.textContent = name;
        const tick = make('span', { width: '18px', color: BLUE, visibility: v === current ? 'visible' : 'hidden' });
        tick.appendChild(svgOf(['M5 12l5 5L20 7']));
        it.append(which === 'color' ? swatch(v, 22) : stroke(v), name_, tick);
        it.addEventListener('mouseenter', () => css(it, { background: 'rgba(0,0,0,0.05)' }));
        it.addEventListener('mouseleave', () => css(it, { background: 'transparent' }));
        return it;
      });
      menu.replaceChildren(...items);
      menu.setAttribute('aria-label', NAMES[which]);
      const b = buttons[which];
      // Above the toolbar, scrolling when the page is too short for all of it,
      // and inside the window sideways.
      const room = Math.max(120, bar.getBoundingClientRect().top - 16);
      const barLeft = bar.getBoundingClientRect().left;
      const want = b.offsetLeft + b.offsetWidth / 2 - 90;
      const left = Math.min(Math.max(want, 8 - barLeft), W.innerWidth - 8 - 180 - barLeft);
      css(menu, { display: 'flex', left: left + 'px', 'max-height': room + 'px' });
      for (const k of ['color', 'width']) { css(buttons[k], { background: k === which ? 'rgba(0,0,0,0.08)' : 'transparent' }); buttons[k].setAttribute('aria-expanded', k === which ? 'true' : 'false'); }
      const on = items.find(it => it.getAttribute('aria-checked') === 'true') || items[0];
      if (on) on.focus();
    };
    // Arrow keys move through an open menu.
    menu.addEventListener('keydown', (e) => {
      if (!e.isTrusted || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      const items = [...menu.children];
      const at = items.indexOf(root.activeElement);
      const next = items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
      if (next) next.focus();
    });
    // An open text box takes the colour and size as they change.
    const textStyle = () => {
      const back = LIGHT.includes(ink) ? '#1f1f1f' : '#ffffff';
      const size = 12 + lineW * 2;
      return { back, size, font: '600 ' + size + 'px -apple-system, system-ui, sans-serif' };
    };
    const restyleTyping = () => {
      if (!typing) return;
      const t = textStyle();
      css(typing, { font: t.font, color: ink, background: t.back, border: '1px solid ' + ink, top: (typing._y - t.size) + 'px' });
    };
    root.append(canvas, box, label, bar);
    (D.body || D.documentElement).appendChild(host);
    // What happens on the layer stays on it: the page's own bubbling
    // handlers never see the toolbar, the marks or the typed text. (A
    // capture listener the page set on window or document still sees the
    // event first; nothing in the page can stop that.)
    for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'contextmenu', 'keydown', 'keypress', 'keyup', 'input']) {
      host.addEventListener(t, (e) => e.stopPropagation());
    }
    // The pen must not scroll the page out from under the marks.
    canvas.addEventListener('wheel', (e) => { if (mode !== 'select') e.preventDefault(); }, { passive: false });

    let mode = 'select', hovered = null, drawing = null, marks = false, typing = null, done = false;
    const setMode = (m) => {
      mode = m;
      for (const k of ['select', 'pen', 'rect', 'text']) css(buttons[k], { background: k === m ? 'rgba(37,99,235,0.12)' : 'transparent', color: k === m ? BLUE : '#111' });
      css(canvas, { 'pointer-events': m === 'select' ? 'none' : 'auto' });
      if (m !== 'select') { hovered = null; css(box, { display: 'none' }); css(label, { display: 'none' }); }
    };
    const showMarks = () => { marks = true; paintPickers(); };

    const selectorOf = (el) => {
      const esc = (W.CSS && W.CSS.escape) ? W.CSS.escape : (v) => String(v).replace(/[^\w-]/g, '\\$&');
      const parts = [];
      for (let n = el; n && n.nodeType === 1 && parts.length < 8; n = n.parentElement) {
        if (n.id && D.querySelectorAll('#' + esc(n.id)).length === 1) { parts.unshift('#' + esc(n.id)); break; }
        let part = n.tagName.toLowerCase();
        if (n === D.body || n === D.documentElement) { parts.unshift(part); break; }
        const p = n.parentElement;
        if (p) {
          const same = [...p.children].filter(c => c.tagName === n.tagName);
          if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
        }
        parts.unshift(part);
      }
      return parts.join(' > ');
    };
    const STYLES = ['display', 'position', 'box-sizing', 'width', 'height', 'margin', 'padding', 'border', 'border-radius', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'flex-direction', 'justify-content', 'align-items', 'gap', 'grid-template-columns', 'z-index', 'opacity', 'overflow', 'box-shadow'];
    const describe = (el) => {
      const cs = W.getComputedStyle(el);
      const styles = {};
      for (const k of STYLES) { const v = cs.getPropertyValue(k); if (v && v !== 'none' && v !== 'normal' && v !== 'auto') styles[k] = v; }
      const r = el.getBoundingClientRect();
      let html = el.outerHTML || '';
      if (html.length > htmlMax) html = html.slice(0, htmlMax) + '\n<!-- cut: ' + (html.length - htmlMax) + ' more characters -->';
      return {
        tag: el.tagName.toLowerCase(), selector: selectorOf(el), html,
        text: String(el.innerText || el.textContent || '').trim().slice(0, textMax),
        styles, rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      };
    };
    const under = (x, y) => {
      const el = D.elementFromPoint(x, y);
      return el && el !== host && el !== D.documentElement ? el : null;
    };
    const outline = (el) => {
      if (!el) { css(box, { display: 'none' }); css(label, { display: 'none' }); return; }
      const r = el.getBoundingClientRect();
      css(box, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      label.textContent = el.tagName.toLowerCase() + ' ' + Math.round(r.width) + '×' + Math.round(r.height);
      css(label, { display: 'block', left: Math.max(0, r.left) + 'px', top: Math.max(0, r.top - 22) + 'px' });
    };

    const finish = (value) => {
      if (done) return;
      done = true;
      css(bar, { display: 'none' }); css(label, { display: 'none' });
      if (typing) { typing.remove(); typing = null; }
      for (const [t, fn] of listeners) W.removeEventListener(t, fn, true);
      if (value && value.cancelled) { remove(); resolve(value); return; }
      // The screenshot comes next: answer once the page has drawn itself
      // without the toolbar.
      let sent = false;
      const go = () => { if (!sent) { sent = true; resolve(value); } };
      if (W.requestAnimationFrame) W.requestAnimationFrame(() => W.requestAnimationFrame(go));
      setTimeout(go, 150);
    };
    const remove = () => { host.remove(); if (W.__nicePick === api) delete W.__nicePick; };
    const api = { cancel: () => { finish({ cancelled: true }); remove(); }, remove };
    W.__nicePick = api;

    // Seen from the page, anything in the closed layer is the host itself.
    const onBar = (e) => e.target === host;
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const listeners = [
      ['mousemove', (e) => {
        if (!e.isTrusted || mode !== 'select' || onBar(e)) return;
        hovered = under(e.clientX, e.clientY);
        outline(hovered);
      }],
      ['pointerdown', (e) => { if (e.isTrusted && mode === 'select' && !onBar(e)) stop(e); }],
      ['mousedown', (e) => { if (e.isTrusted && mode === 'select' && !onBar(e)) stop(e); }],
      ['mouseup', (e) => { if (e.isTrusted && mode === 'select' && !onBar(e)) stop(e); }],
      ['click', (e) => {
        if (!e.isTrusted || mode !== 'select' || onBar(e)) return;
        stop(e);
        // A click away from an open menu only closes it.
        if (menuFor) { closeMenu(true); return; }
        const el = under(e.clientX, e.clientY);
        if (!el) return;
        outline(el);
        finish({ element: describe(el), marks });
      }],
      ['keydown', (e) => {
        if (!e.isTrusted) return;
        if (e.key === 'Escape') { stop(e); if (menuFor) closeMenu(true); else if (typing) { typing.remove(); typing = null; } else api.cancel(); }
      }],
      // Marks are drawn for the window's size: a new size starts them over.
      ['resize', () => {
        canvas.width = Math.round(W.innerWidth * dpr); canvas.height = Math.round(W.innerHeight * dpr);
        if (g) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round'; }
        marks = false; drawing = null; paintPickers(); closeMenu(); fit();
      }],
    ];
    for (const [t, fn] of listeners) W.addEventListener(t, fn, true);

    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || !g) return;
      e.preventDefault();
      if (menuFor) { closeMenu(true); return; }
      if (mode === 'text') {
        if (typing) typing.remove();
        const x = e.clientX, y = e.clientY;
        // Text sits on a backing it can be read on: white, or dark for light inks.
        const input = make('input', { position: 'fixed', left: x + 'px', 'min-width': '160px', 'border-radius': '4px', padding: '2px 6px', outline: 'none', 'pointer-events': 'auto' });
        input._y = y;
        input.type = 'text';
        input.addEventListener('keydown', (k) => {
          if (!k.isTrusted) return;
          k.stopPropagation();
          if (k.key === 'Enter') {
            const t = input.value.trim();
            if (t) {
              const { back, size, font } = textStyle();
              g.font = font;
              const w = g.measureText(t).width;
              g.fillStyle = back; g.fillRect(x - 4, y - size, w + 8, size * 1.3);
              g.fillStyle = ink; g.fillText(t, x, y);
              showMarks();
            }
            input.remove(); if (typing === input) typing = null;
          } else if (k.key === 'Escape') { input.remove(); if (typing === input) typing = null; }
        });
        root.appendChild(input);
        typing = input;
        restyleTyping();
        setTimeout(() => input.focus(), 0);
        return;
      }
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
      drawing = { x: e.clientX, y: e.clientY, snap: mode === 'rect' ? g.getImageData(0, 0, canvas.width, canvas.height) : null };
      g.strokeStyle = ink; g.lineWidth = lineW;
      if (mode === 'pen') { g.beginPath(); g.moveTo(e.clientX, e.clientY); }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!e.isTrusted || !drawing || !g) return;
      if (mode === 'pen') { g.lineTo(e.clientX, e.clientY); g.stroke(); }
      else if (mode === 'rect') {
        g.putImageData(drawing.snap, 0, 0);
        g.strokeRect(drawing.x, drawing.y, e.clientX - drawing.x, e.clientY - drawing.y);
      }
    });
    const endDraw = (e) => {
      if (!drawing || (e && !e.isTrusted)) return;
      if (Math.abs(e.clientX - drawing.x) > 2 || Math.abs(e.clientY - drawing.y) > 2 || mode === 'pen') showMarks();
      drawing = null;
    };
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);

    bar.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const b = e.composedPath().find(n => n && n.tagName === 'BUTTON');
      if (!b) return;
      if (b.dataset.menu) {
        if (b.dataset.menu === 'color') ink = b.dataset.value;
        else lineW = Number(b.dataset.value) || lineW;
        closeMenu(); paintPickers(); restyleTyping();
        if (typing) setTimeout(() => typing && typing.focus(), 0);
        // Picking a colour or width means drawing: Select turns into the pen.
        if (mode === 'select') setMode('pen');
        return;
      }
      const k = Object.keys(buttons).find(n => buttons[n] === b);
      if (k === 'color' || k === 'width') { openMenu(k); return; }
      closeMenu();
      if (k === 'close') api.cancel();
      else if (k === 'send') { if (marks) finish({ marks: true }); }
      else if (k) setMode(k);
    });
    // The page took the layer off (a framework re-rendering <body>).
    const watch = setInterval(() => { if (done) clearInterval(watch); else if (!host.isConnected) { clearInterval(watch); finish({ cancelled: true }); } }, 500);
    paintPickers();
    fit();
    setMode('select');
  });
}

function pageUnpick() {
  if (window.__nicePick) window.__nicePick.cancel();
  return true;
}

const _script = (fn, arg) => '(' + fn.toString() + ')(' + JSON.stringify(arg || {}) + ')';

function _withTimeout(promise, ms, what) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(_err('ETIMEDOUT', what + ' took too long. The page may be showing a dialog or still loading.')), ms); }),
  ]).finally(() => clearTimeout(t));
}

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Clamps bounds the page sends: whole, non-negative pixels, or null. */
function cleanBounds(b, zoom) {
  if (!b || typeof b !== 'object') return null;
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const n = (v) => Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v) * z)) : NaN;
  const out = { x: n(b.x), y: n(b.y), width: n(b.width), height: n(b.height) };
  if (Object.values(out).some(Number.isNaN) || out.width < 1 || out.height < 1) return null;
  return out;
}

let _sessionReady = null;
function _guestSession(session) {
  if (_sessionReady) return _sessionReady;
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((wc, permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  if (typeof ses.setDevicePermissionHandler === 'function') ses.setDevicePermissionHandler(() => false);
  ses.on('will-download', (e, item) => { e.preventDefault(); try { item.cancel(); } catch {} });
  // Device choosers answer "none chosen".
  ses.on('select-hid-device', (e, details, callback) => { e.preventDefault(); callback(null); });
  ses.on('select-usb-device', (e, details, callback) => { e.preventDefault(); callback(); });
  ses.on('select-serial-port', (e, ports, wc, callback) => { e.preventDefault(); callback(''); });
  _sessionReady = ses;
  return ses;
}

/**
 * The browser for one window. `win` is its BrowserWindow, `notify(state)`
 * tells the page what changed; Electron's WebContentsView and session come
 * in so tests can stand in for them.
 */
function createBrowser({ win, WebContentsView, session, notify, zoom, onPickKey }) {
  let view = null;
  let shown = false;
  let lastBounds = null;
  let lastStatus = null;
  let lastError = null;
  const consoleLines = [];
  let destroyed = false;
  let everShown = false;           // a view takes input only once it has been on screen

  const wc = () => view && view.webContents;

  function state() {
    const c = wc();
    if (!c || c.isDestroyed()) return { url: '', title: '', host: '', loading: false, canGoBack: false, canGoForward: false, status: null, error: null };
    const url = c.getURL();
    const h = c.navigationHistory || c;
    return {
      url: isWebUrl(url) ? url : '',
      title: c.getTitle(),
      host: hostOf(url),
      loading: c.isLoading(),
      canGoBack: typeof h.canGoBack === 'function' ? h.canGoBack() : false,
      canGoForward: typeof h.canGoForward === 'function' ? h.canGoForward() : false,
      status: lastStatus,
      error: lastError,
    };
  }

  const _tell = () => { if (!destroyed) notify(state()); };

  function ensure() {
    if (destroyed) throw _err('EGONE', 'The browser closed.');
    if (view && !view.webContents.isDestroyed()) return view;
    // A view whose page crashed for good is replaced, not stacked under the new one.
    if (view) { try { win.contentView.removeChildView(view); } catch {} }
    everShown = false;
    view = new WebContentsView({
      webPreferences: {
        session: _guestSession(session),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        backgroundThrottling: false,
        safeDialogs: true,
        spellcheck: false,
        webviewTag: false,
        // No device APIs at all: on macOS a page starting a Bluetooth scan
        // aborts the whole app when the build has no Bluetooth usage string.
        disableBlinkFeatures: 'WebBluetooth,WebUSB,WebHID,Serial',
      },
    });
    const c = view.webContents;
    const guard = (e, url) => { if (!isWebUrl(url)) e.preventDefault(); };
    c.on('will-navigate', (e, url) => guard(e, (e && e.url) || url));
    c.on('will-redirect', (e, url) => guard(e, (e && e.url) || url));
    c.on('will-frame-navigate', (e) => { if (e && e.url && !isWebUrl(e.url) && !/^(about:|data:|blob:)/.test(e.url)) e.preventDefault(); });
    c.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) setImmediate(() => { if (!c.isDestroyed()) c.loadURL(url).catch(() => {}); });
      return { action: 'deny' };
    });
    c.on('will-attach-webview', (e) => e.preventDefault());
    c.on('did-start-navigation', (details) => {
      if (details && details.isMainFrame && !details.isSameDocument) { lastError = null; consoleLines.length = 0; _endPick(); }
    });
    // ⇧⌘S (⇧Ctrl+S off the Mac) while the page has the keyboard: the
    // user asks to pick, as from the button by the address bar.
    c.on('before-input-event', (e, input) => {
      if (!onPickKey || _agentInput || !input || input.type !== 'keyDown' || !input.shift || input.alt) return;
      const mod = process.platform === 'darwin' ? (input.meta && !input.control) : (input.control && !input.meta);
      if (mod && String(input.key).toLowerCase() === 's') { e.preventDefault(); onPickKey(); }
    });
    c.on('did-navigate', (e, url, code) => { lastStatus = Number.isInteger(code) ? code : null; _tell(); });
    c.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) { lastError = desc || 'The page did not load.'; _tell(); }
    });
    ['did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'].forEach(ev => c.on(ev, _tell));
    c.on('render-process-gone', () => { lastError = 'The page crashed.'; _tell(); });
    c.on('console-message', (e, level, message, line, sourceId) => {
      const m = (e && e.message) || message;
      const lv = (e && e.level) || ['debug', 'info', 'warning', 'error'][level] || 'info';
      consoleLines.push({ level: lv, message: String(m).slice(0, 2000), source: String((e && e.sourceId) || sourceId || '').slice(0, 300), line: (e && e.lineNumber) || line || 0 });
      if (consoleLines.length > CONSOLE_MAX) consoleLines.shift();
    });
    // Without a listener Electron picks the first Bluetooth device on its
    // own; with one that answers '', the page's request fails.
    c.on('select-bluetooth-device', (e, devices, callback) => { e.preventDefault(); callback(''); });
    win.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, ...DEFAULT_SIZE });
    view.setVisible(false);
    return view;
  }

  // Hidden, the page keeps the size it was last shown at, and still takes
  // input, so the agent can click on it while the user looks at another
  // tab. A view that has never been shown takes no input and has nothing to
  // capture, though, so clicks, typing, keys and screenshots wait for the
  // first showing (the Code view
  // brings the Browser tab up whenever the agent opens or acts on a page).
  function _park() {
    view.setVisible(false);
  }

  async function _whenShownOnce() {
    const start = Date.now();
    while (!everShown && !destroyed && Date.now() - start < SHOW_WAIT_MS) await _sleep(40);
    if (!everShown) throw _err('EHIDDEN', 'The browser has not been on screen yet, so it cannot take clicks, typing or screenshots. Open the Browser tab in Code\'s panel and try again.');
  }

  /** Where the page wants the browser drawn, in CSS pixels, or null to hide it. */
  function place(bounds) {
    const b = cleanBounds(bounds, zoom ? zoom() : 1);
    if (!b) {
      shown = false;
      if (view && !view.webContents.isDestroyed()) _park();
      return false;
    }
    lastBounds = b;
    ensure();
    view.setBounds(b);
    view.setVisible(true);
    shown = true;
    everShown = true;
    return true;
  }

  async function _waitLoaded(ms) {
    const c = wc();
    const start = Date.now();
    while (c && !c.isDestroyed() && c.isLoading() && Date.now() - start < ms) await _sleep(50);
  }

  async function open(raw, opts) {
    const url = normalizeUrl(raw);
    if (!url) throw _err('EINVAL', 'Code\'s browser opens http and https addresses only.');
    const expectHost = opts && opts.expectHost;
    if (expectHost != null && hostOf(url).toLowerCase() !== String(expectHost).toLowerCase()) {
      throw _err('ESITE', url + ' is not on ' + expectHost + ', which this was allowed for.');
    }
    ensure();
    const c = wc();
    lastError = null;
    try {
      await _withTimeout(c.loadURL(url), LOAD_TIMEOUT_MS, 'Loading ' + url);
    } catch (e) {
      // ERR_ABORTED: a redirect or a newer navigation took over; the page that
      // ends up loading is what counts.
      if (!/ERR_ABORTED|\(-3\)/.test(String(e && e.message)) && e.code !== 'ETIMEDOUT') {
        lastError = String((e && e.message) || e).replace(/^Error:\s*/, '');
      }
      if (e.code === 'ETIMEDOUT') lastError = 'The page is still loading after ' + (LOAD_TIMEOUT_MS / 1000) + ' seconds.';
    }
    _tell();
    return state();
  }

  function _nav(fn) {
    const c = wc();
    if (!c || c.isDestroyed()) return state();
    const h = c.navigationHistory || c;
    fn(c, h);
    return state();
  }
  const back = () => _nav((c, h) => { if (h.canGoBack()) h.goBack(); });
  const forward = () => _nav((c, h) => { if (h.canGoForward()) h.goForward(); });
  const reload = () => _nav((c) => c.reload());
  const stop = () => _nav((c) => c.stop());

  function _page() {
    const c = wc();
    if (!c || c.isDestroyed() || !isWebUrl(c.getURL())) throw _err('ENOPAGE', 'No page is open. Open one with browser_open first.');
    return c;
  }

  // An action approved for one site runs only while the page is still on it.
  function _onSite(c, expectHost) {
    if (expectHost == null) return;
    const now = hostOf(c.getURL()).toLowerCase();
    if (now !== String(expectHost).toLowerCase()) {
      throw _err('ESITE', 'The page is on ' + (now || 'no website') + ' now, not ' + expectHost + ', which this was allowed for. Nothing was done; read the page and try again.');
    }
  }

  function _run(fn, arg, what) {
    const c = _page();
    return _withTimeout(c.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: _script(fn, arg) }]), SCRIPT_TIMEOUT_MS, what);
  }

  async function read() {
    _page();
    await _waitLoaded(5000);
    const r = await _run(pageSnapshot, { textMax: TEXT_MAX, elementsMax: ELEMENTS_MAX }, 'Reading the page');
    return { ...r, status: lastStatus, ...(lastError ? { error: lastError } : {}) };
  }

  async function _locate(ref, extra) {
    const r = await _run(pageLocate, { ref: String(ref), ...extra }, 'Finding the element');
    if (!r || r.error === 'ENOREF') throw _err('ENOREF', 'There is no element ' + ref + ' on this page. Read the page again for fresh refs.');
    if (r.error === 'EGONE') throw _err('EGONE', 'Element ' + ref + ' is no longer on the page. Read the page again.');
    if (r.error === 'EOBSCURED') throw _err('EOBSCURED', 'Element ' + ref + ' is covered by ' + r.by + ', so a click would land on that instead. Nothing was clicked; deal with what covers it first (a banner or dialog), then read the page again.');
    return r;
  }

  async function _settle() {
    await _sleep(SETTLE_MS);
    await _waitLoaded(LOAD_TIMEOUT_MS / 3);
    _tell();
    return state();
  }

  // Input goes in through the DevTools protocol where it can: unlike
  // sendInputEvent, it reaches the page while NICE's window is not the
  // focused one (the user working in another app while the agent clicks).
  // The agent's own input (it comes in trusted, as the user's does) never
  // reaches the picker: ⇧⌘S from it is not the user's, and while the user
  // picks, the agent's clicks and keys wait for them.
  let _agentInput = 0;
  // Held a little past the call: an event sent with sendInputEvent can
  // reach before-input-event after the call returns.
  async function _asAgent(fn) {
    _notPicking();
    _agentInput++;
    try { return await fn(); } finally { setTimeout(() => { _agentInput--; }, AGENT_INPUT_HOLD_MS); }
  }
  function _notPicking() {
    if (_pickEnd) throw _err('EBUSY', 'The user is picking something in the page. Wait for them to finish, then try again.');
  }

  function _cdp(c) {
    const d = c.debugger;
    if (!d) return null;
    try { if (!d.isAttached()) d.attach('1.3'); return d; } catch { return null; }
  }

  async function _mouse(c, x, y) { return _asAgent(() => _mouseRaw(c, x, y)); }
  async function _mouseRaw(c, x, y) {
    const d = _cdp(c);
    if (d) {
      await d.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
      await d.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      await d.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      return;
    }
    c.sendInputEvent({ type: 'mouseMove', x, y });
    c.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    c.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  }

  async function _insert(c, text) { return _asAgent(() => _insertRaw(c, text)); }
  async function _insertRaw(c, text) {
    const d = _cdp(c);
    if (d) return d.sendCommand('Input.insertText', { text });
    return c.insertText(text);
  }

  async function click(ref, opts) {
    const expectHost = opts && opts.expectHost;
    const c = _page();
    _notPicking();
    _onSite(c, expectHost);
    await _whenShownOnce();
    const at = await _locate(ref, { hitTest: true });
    if (at.x < 0 || at.y < 0 || at.x >= at.vw || at.y >= at.vh) throw _err('EOFFSCREEN', 'Element ' + ref + ' is outside the visible page and could not be scrolled into view.');
    _onSite(c, expectHost);
    await _mouse(c, at.x, at.y);
    return _settle();
  }

  async function _key(c, spec, expectHost) { return _asAgent(() => _keyRaw(c, spec, expectHost)); }
  async function _keyRaw(c, spec, expectHost) {
    _onSite(c, expectHost);
    const k = parseKey(spec);
    if (!k) throw _err('EINVAL', 'Unknown key: ' + spec + '. Use names like Enter, Tab, Escape, ArrowDown or ctrl+a.');
    const d = _cdp(c);
    if (d) {
      const e = cdpKey(k);
      await d.sendCommand('Input.dispatchKeyEvent', { ...e, type: e.text ? 'keyDown' : 'rawKeyDown' });
      await d.sendCommand('Input.dispatchKeyEvent', { ...e, type: 'keyUp', text: undefined });
      return;
    }
    c.sendInputEvent({ type: 'keyDown', keyCode: k.keyCode, modifiers: k.modifiers });
    if (k.char) c.sendInputEvent({ type: 'char', keyCode: k.char, modifiers: k.modifiers });
    c.sendInputEvent({ type: 'keyUp', keyCode: k.keyCode, modifiers: k.modifiers });
  }

  async function type(ref, text, opts) {
    const o = opts || {};
    const c = _page();
    _notPicking();
    if (typeof text !== 'string') throw _err('EINVAL', 'Text to type must be a string.');
    _onSite(c, o.expectHost);
    await _whenShownOnce();
    if (ref != null && ref !== '') {
      const at = await _locate(ref, { focus: true, select: !!o.clear, hitTest: !o.clear });
      if (!o.clear && at.x >= 0 && at.y >= 0 && at.x < at.vw && at.y < at.vh) {
        _onSite(c, o.expectHost);
        await _mouse(c, at.x, at.y);
        await _sleep(50);
        // A click puts the caret where it landed; typing goes at the end.
        await _run(function (a) { const el = window.__niceRefs.get(a.ref); if (el && typeof el.setSelectionRange === 'function' && typeof el.value === 'string') { try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} } return true; }, { ref: String(ref) }, 'Placing the caret');
      }
    }
    _onSite(c, o.expectHost);
    if (text) await _insert(c, text);
    if (o.submit) await _key(c, 'Enter', o.expectHost);
    return _settle();
  }

  async function key(spec, opts) {
    const expectHost = opts && opts.expectHost;
    const c = _page();
    _notPicking();
    const specs = String(spec || '').trim().split(/\s+/).filter(Boolean);
    if (!specs.length || specs.length > 20) throw _err('EINVAL', 'Give one to twenty keys, separated by spaces.');
    for (const s of specs) if (!parseKey(s)) throw _err('EINVAL', 'Unknown key: ' + s + '. Use names like Enter, Tab, Escape, ArrowDown or ctrl+a.');
    await _whenShownOnce();
    for (const s of specs) await _key(c, s, expectHost);
    return _settle();
  }

  async function scroll(direction) {
    _page();
    const r = await _run(pageScroll, { direction: direction === 'up' ? 'up' : 'down' }, 'Scrolling');
    return r;
  }

  /** The visible part of the page as a JPEG data URL, at most SHOT_MAX_WIDTH wide. */
  async function screenshot() {
    const c = _page();
    await _whenShownOnce();
    await _waitLoaded(5000);
    // stayHidden: capturing a hidden browser must not show it.
    let img = await _withTimeout(c.capturePage(undefined, { stayHidden: true }), SCRIPT_TIMEOUT_MS, 'Taking a screenshot');
    if (!img || img.isEmpty()) throw _err('ESHOT', 'The page could not be captured. Show the Browser tab and try again.');
    const size = img.getSize();
    if (size.width > SHOT_MAX_WIDTH) img = img.resize({ width: SHOT_MAX_WIDTH, quality: 'good' });
    const out = img.getSize();
    return {
      url: c.getURL(), title: c.getTitle(), width: out.width, height: out.height,
      dataUrl: 'data:image/jpeg;base64,' + img.toJPEG(SHOT_JPEG_QUALITY).toString('base64'),
    };
  }

  // The user picks an element or marks the page up, for the prompt; the
  // page's own toolbar ends it, as do Escape, a navigation, a second pick
  // or cancelPick. Only the user starts it (the page's button or ⇧⌘S): it
  // is not an agent tool.
  let _pickEnd = null;
  function _endPick() { if (_pickEnd) { const end = _pickEnd; _pickEnd = null; end({ cancelled: true }); } }

  async function pick() {
    const c = _page();
    await _whenShownOnce();
    _endPick();
    const ended = new Promise((res) => { _pickEnd = res; });
    const mine = _pickEnd;
    c.focus();
    let r, timer;
    try {
      r = await Promise.race([
        c.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: _script(pagePick, { htmlMax: PICK_HTML_MAX, textMax: PICK_TEXT_MAX }) }]),
        ended,
        new Promise((res) => { timer = setTimeout(() => res({ cancelled: true }), PICK_TIMEOUT_MS); }),
      ]);
    } catch { r = { cancelled: true }; }
    clearTimeout(timer);
    // A newer pick took over: its layer is the one on the page now.
    const replaced = !!_pickEnd && _pickEnd !== mine;
    if (_pickEnd === mine) _pickEnd = null;
    try {
      if (!r || r.cancelled || c.isDestroyed()) return { cancelled: true };
      // The toolbar is gone from the page; give the new frame time to reach the screen.
      await _sleep(PICK_PAINT_MS);
      let img = await _withTimeout(c.capturePage(undefined, { stayHidden: true }), SCRIPT_TIMEOUT_MS, 'Taking a screenshot');
      if (!img || img.isEmpty()) return { cancelled: true, error: 'The page could not be captured.' };
      if (img.getSize().width > SHOT_MAX_WIDTH) img = img.resize({ width: SHOT_MAX_WIDTH, quality: 'good' });
      return {
        url: c.getURL(), title: c.getTitle(),
        image: 'data:image/jpeg;base64,' + img.toJPEG(SHOT_JPEG_QUALITY).toString('base64'),
        element: r.element || null, marks: !!r.marks,
      };
    } finally {
      if (!c.isDestroyed() && !replaced) {
        try { await _withTimeout(c.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: _script(pageUnpick) }]), SCRIPT_TIMEOUT_MS, 'Closing the picker'); } catch {}
      }
      // The keyboard goes back to La Forge, for the message about the pick.
      if (!replaced && win.webContents && !win.webContents.isDestroyed()) win.webContents.focus();
    }
  }

  async function cancelPick() {
    _endPick();
    const c = wc();
    if (c && !c.isDestroyed() && isWebUrl(c.getURL())) {
      try { await _withTimeout(c.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: _script(pageUnpick) }]), SCRIPT_TIMEOUT_MS, 'Closing the picker'); } catch {}
    }
    return true;
  }

  function consoleMessages() {
    _page();
    return consoleLines.slice();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    _endPick();
    if (!view) return;
    try { win.contentView.removeChildView(view); } catch {}
    try { if (!view.webContents.isDestroyed()) view.webContents.close(); } catch {}
    view = null;
  }

  return {
    state, place, open, back, forward, reload, stop, read, click, type, key, scroll, screenshot, pick, cancelPick,
    console: consoleMessages, destroy,
    get shown() { return shown; }, get bounds() { return lastBounds; },
  };
}

module.exports = {
  PARTITION, WORLD_ID, createBrowser, normalizeUrl, isWebUrl, hostOf, parseKey, cdpKey, cleanBounds,
  pageSnapshot, pageLocate, pageScroll, pagePick, pageUnpick,
  _resetSession: () => { _sessionReady = null; },
};
