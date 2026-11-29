/* ═══════════════════════════════════════════════════════════════════
   NICE — BrowserPanel
   The one browser, shared by every view that shows it (Code's Browser
   tab, and NICE's browser panel). The desktop app keeps one web page per
   window (window.NiceDesktop.browser, desktop/browser-host.js) and draws
   it over the panel's viewport; this module draws the address bar, keeps
   the page's last state, and places the page every frame while a panel is
   mounted and showing, hidden whenever anything covers it.
═══════════════════════════════════════════════════════════════════ */

const BrowserPanel = (() => {
  // The page is drawn by the desktop app above the whole page, so it is
  // hidden while anything could be under it: a modal dialog that shows (any
  // aria-modal), the command palette, a toast, or anything else that sits
  // over the viewport where the browser goes (checked at a few points).
  const COVERS = '.modal-overlay.open, .auth-modal-overlay.open, .upgrade-modal-overlay.open, .cmd-palette.open, #notify-container > *';
  const ICON = (id, cls = '') => `<svg class="icon icon-sm${cls}" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><use href="#${id}"/></svg>`;

  let _state = null;          // the page's last state, shared by every panel
  let _offState = null;
  const _listeners = new Set();
  let _mounted = null;        // the panel on screen, if any
  let _placed = '';           // bounds key last sent, or '' while hidden
  let _frame = 0;

  const browser = () => (typeof window !== 'undefined' && window.NiceDesktop && window.NiceDesktop.browser) || null;
  const available = () => !!browser();
  const state = () => _state;

  function _setState(st) {
    if (!st) return;
    _state = st;
    _listeners.forEach(fn => { try { fn(st); } catch {} });
    if (_mounted) _paint(_mounted, false);
  }

  function _subscribe() {
    const br = browser();
    if (br && !_offState) _offState = br.onState(_setState);
  }

  // Follow the page's state (url, title, loading, history), for views that
  // show it elsewhere. Returns an unsubscribe function.
  function onState(fn) {
    _subscribe();
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }

  // Opens raw in the page. Throws when it can't (after showing why in the
  // panel), so a caller can tell the user or the model.
  async function open(raw) {
    const br = browser();
    const text = String(raw || '').trim();
    if (!br || !text) return null;
    try { const st = await br.open(text); _setState(st); return st; }
    catch (e) { _setState({ ...(_state || {}), error: (e && e.message) || String(e) }); throw e; }
  }

  // Draw the address bar and viewport into body. opts:
  //   prefix      element ids ('code-browser' → #code-browser-url, …)
  //   emptyText   what the viewport says while nothing is open
  //   clip        selector of the box the page must stay inside
  //   isShown()   whether the panel is on screen (its tab picked, open)
  // Returns { unmount({ keep }) }: keep leaves the page where it is, for a
  // view that mounts again at once (re-rendering the same tab), so the page
  // doesn't blink.
  function mount(body, opts) {
    const br = browser();
    if (!body || !br) return { unmount() {} };
    _subscribe();
    const p = opts.prefix;
    body.innerHTML = `
      <div class="web-pane">
        <form class="web-pane-bar" id="${p}-form">
          <button type="button" class="web-pane-btn" data-nav="back" aria-label="Back" title="Back">${ICON('icon-arrow-left')}</button>
          <button type="button" class="web-pane-btn web-pane-fwd" data-nav="forward" aria-label="Forward" title="Forward">${ICON('icon-arrow-left')}</button>
          <button type="button" class="web-pane-btn" data-nav="reload" aria-label="Reload" title="Reload">${ICON('icon-refresh')}</button>
          <input id="${p}-url" type="text" inputmode="url" autocomplete="off" spellcheck="false" aria-label="Address" placeholder="Type an address">
        </form>
        <div class="web-pane-view" id="${p}-view"><p class="web-pane-empty" id="${p}-empty"></p></div>
      </div>`;
    const panel = { body, opts, box: body.querySelector('.web-pane') };
    const input = body.querySelector(`#${p}-url`);
    // The address follows the page until the user types in it.
    input.addEventListener('input', () => { input.dataset.edited = '1'; });
    body.querySelector(`#${p}-form`).addEventListener('submit', (e) => {
      e.preventDefault();
      delete input.dataset.edited;
      open(input.value).catch(() => {});
    });
    body.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      const act = b.dataset.nav === 'reload' && _state && _state.loading ? 'stop' : b.dataset.nav;
      Promise.resolve(br[act]()).then(_setState).catch(() => {});
    }));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      delete input.dataset.edited;
      input.value = (_state && _state.url) || '';
      input.select();
    });
    _mounted = panel;
    _paint(panel, true);
    Promise.resolve(br.state()).then(st => { if (st) _setState(st); }).catch(() => {});
    if (!_state || !_state.url) input.focus();
    _startPlacing();
    return {
      unmount(o) {
        if (_mounted !== panel) return;
        _mounted = null;
        if (!(o && o.keep)) _hide();
      },
    };
  }

  function _paint(panel, fresh) {
    const box = panel.box;
    if (!box || !box.isConnected) return;
    const p = panel.opts.prefix;
    const st = _state || {};
    const input = box.querySelector(`#${p}-url`);
    if (input && (fresh || !input.dataset.edited)) input.value = st.url || '';
    const nav = (n, on) => { const b = box.querySelector(`[data-nav="${n}"]`); if (b) b.setAttribute('aria-disabled', on ? 'false' : 'true'); };
    nav('back', !!st.canGoBack);
    nav('forward', !!st.canGoForward);
    const reload = box.querySelector('[data-nav="reload"]');
    if (reload) {
      reload.setAttribute('aria-label', st.loading ? 'Stop loading' : 'Reload');
      reload.title = st.loading ? 'Stop loading' : 'Reload';
      reload.setAttribute('aria-disabled', st.url ? 'false' : 'true');
    }
    const empty = box.querySelector(`#${p}-empty`);
    if (empty) empty.textContent = st.url ? '' : (st.error ? 'That page did not open: ' + st.error : panel.opts.emptyText);
  }

  // Where the page should be drawn now: over the mounted panel's viewport
  // while it shows a page and nothing covers it, else nowhere. Checked
  // every frame, since the panel can move without resizing (the sidebar
  // opening, a banner) and dialogs can open over it.
  function _target() {
    const panel = _mounted;
    if (!panel || !_state || !_state.url) return null;
    if (panel.opts.isShown && !panel.opts.isShown()) return null;
    const vp = panel.box && panel.box.querySelector('.web-pane-view');
    if (!vp || !vp.isConnected) return null;
    if (document.querySelector(COVERS)) return null;
    for (const m of document.querySelectorAll('[aria-modal="true"]')) if (m.getClientRects().length) return null;
    // Only the part of the viewport inside the window and the clip box.
    const v = vp.getBoundingClientRect();
    const clip = panel.opts.clip ? vp.closest(panel.opts.clip) : null;
    const c = clip ? clip.getBoundingClientRect() : { left: 0, top: 0, right: Infinity, bottom: Infinity };
    const left = Math.max(v.left, c.left, 0), top = Math.max(v.top, c.top, 0);
    const right = Math.min(v.left + v.width, c.right, window.innerWidth || Infinity);
    const bottom = Math.min(v.top + v.height, c.bottom, window.innerHeight || Infinity);
    if (right - left < 2 || bottom - top < 2) return null;
    if (typeof document.elementFromPoint === 'function') {
      const xs = [left + 4, (left + right) / 2, right - 4], ys = [top + 4, (top + bottom) / 2, bottom - 4];
      for (const x of xs) for (const y of ys) {
        const hit = document.elementFromPoint(x, y);
        if (hit && !vp.contains(hit)) return null;
      }
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  function _place() {
    const br = browser();
    if (!br) return;
    const t = _target();
    const key = t ? [t.x, t.y, t.width, t.height].map(Math.round).join(',') : '';
    if (key === _placed) return;
    // Nothing to hide before the browser was first used.
    if (!key && !_state) return;
    _placed = key;
    Promise.resolve(br.place(t)).catch(() => {});
  }

  function _startPlacing() {
    if (_frame || !browser() || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      _frame = 0;
      if (!_mounted) return;
      _place();
      _frame = requestAnimationFrame(tick);
    };
    _frame = requestAnimationFrame(tick);
  }

  function _hide() {
    if (_frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(_frame);
    _frame = 0;
    const br = browser();
    if (br && _placed) { _placed = ''; Promise.resolve(br.place(null)).catch(() => {}); }
  }

  // One agent drives the page at a time. Code holds it through its agent's
  // turn; a NICE chat takes it only for one read and reads through the
  // server instead while Code has it. Returns whether owner now holds it.
  let _lease = null;
  function lease(owner) {
    if (_lease && _lease !== owner) return false;
    _lease = owner;
    return true;
  }
  function release(owner) { if (_lease === owner) _lease = null; }
  function holder() { return _lease; }

  // Start following the page's state now, before any panel mounts, so a
  // page opened while no panel shows is known when one does.
  function watch() { _subscribe(); }

  // Tests: start from nothing.
  function _reset() {
    _mounted = null;
    _lease = null;
    _hide();
    if (_offState) { _offState(); _offState = null; }
    _state = null;
    _mounted = null;
    _placed = '';
    _listeners.clear();
  }

  return { available, browser, state, onState, watch, open, mount, lease, release, holder, _reset };
})();
