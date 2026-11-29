/* ═══════════════════════════════════════════════════════════════════
   NICE — Hash Router
   SPA routing with param extraction and view lifecycle.
═══════════════════════════════════════════════════════════════════ */

/**
 * @typedef {Object} RouterModule
 * @property {function(string, Object): void} on — Register a route pattern with a view object
 * @property {function(string): void} navigate — Navigate to a hash path programmatically
 * @property {function(): string} path — Get the current hash path (without query params)
 * @property {function(): Object.<string,string>} query — Parse query params from window.location.search
 * @property {function(): Object.<string,string>} hashQuery — Parse query params after the hash path
 * @property {function(HTMLElement): void} init — Start the router, rendering into the given container element
 * @property {function(): ?Object} drawn — The view the router has drawn (null while a swap is on its way)
 */

const Router = (() => {
  const _routes = [];
  // The view whose render ran, so the one to tear down: a route replaced
  // while its animated swap was still waiting never drew, and is not torn down.
  let _currentView = null;
  let _el = null;

  /* Register a route: Router.on('/agents/:id', AgentDetailView) */
  function on(pattern, view) {
    const keys = [];
    const regex = new RegExp(
      '^' + pattern.replace(/:([^/]+)/g, (_m, key) => {
        keys.push(key);
        return '([^/]+)';
      }) + '$'
    );
    _routes.push({ pattern, regex, keys, view });
  }

  /* Navigate programmatically */
  function navigate(path) {
    window.location.hash = path;
  }

  /* Get current path (strip leading # and any query params after hash path) */
  function path() {
    const raw = window.location.hash.replace(/^#/, '') || '/';
    // A sign-in callback (#access_token=…, or #error_description=… when the
    // provider refuses) isn't a route: Supabase reads the fragment and clears
    // it. Show home meanwhile, so no Page Not Found prints the tokens.
    if (/(?:^|[#&/])(?:access_token|error_description)=/.test(raw)) return '/';
    return raw.split('?')[0] || '/';
  }

  /* Decode a query token. In query strings '+' means a space (form-encoding;
     URLSearchParams does the same) — plain decodeURIComponent leaves it
     literal, corrupting e.g. utm_campaign=spring+launch. Tolerate a malformed
     '%' rather than throwing and losing the whole param set. */
  function _dec(s) {
    try { return decodeURIComponent((s || '').replace(/\+/g, ' ')); }
    catch { return (s || '').replace(/\+/g, ' '); }
  }

  /* Parse query string from window.location.search (e.g. ?ref=dashboard&utm_source=twitter) */
  function query() {
    const params = {};
    const qs = window.location.search.replace(/^\?/, '');
    if (!qs) return params;
    qs.split('&').forEach(pair => {
      const [k, v] = pair.split('=');
      if (k) params[_dec(k)] = _dec(v);
    });
    return params;
  }

  /* Parse query params after hash path (e.g. #/bridge?bp=code-reviewer) */
  function hashQuery() {
    const params = {};
    const hash = window.location.hash.replace(/^#/, '');
    const idx = hash.indexOf('?');
    if (idx === -1) return params;
    const qs = hash.slice(idx + 1);
    qs.split('&').forEach(pair => {
      const [k, v] = pair.split('=');
      if (k) params[_dec(k)] = _dec(v);
    });
    return params;
  }

  /* Match current hash to a route */
  function _match(p) {
    for (const route of _routes) {
      const m = p.match(route.regex);
      if (m) {
        const params = {};
        route.keys.forEach((key, i) => { try { params[key] = decodeURIComponent(m[i + 1]); } catch { params[key] = m[i + 1]; } });
        return { view: route.view, params };
      }
    }
    return null;
  }

  // A path with no view gets this page, through the same steps as a view.
  function _notFound(p) {
    return {
      title: 'Page Not Found',
      render: (el) => { el.innerHTML = `<div class="app-empty"><h2>Page Not Found</h2><p>No view for <code>${Utils.esc(p)}</code></p></div>`; },
    };
  }

  let _swapTimer = 0; // the animated swap still waiting to draw the last route

  /* Render the matched view (or the not-found page) */
  function _render() {
    const p = path();
    const match = _match(p);
    const view = match ? match.view : _notFound(p);
    const params = match ? match.params : {};

    // A newer route wins: a swap still waiting from the last one must not
    // draw its view over this one.
    if (_swapTimer) {
      clearTimeout(_swapTimer);
      _swapTimer = 0;
      _el.classList.remove('view-exit');
    }

    // Teardown previous view safely
    if (_currentView && _currentView.destroy) {
      try { _currentView.destroy(); } catch(e) { console.error('[NICE] View destroy error:', e); }
    }
    _currentView = null;
    // Clean up any scoped State subscriptions from the previous view
    if (typeof State !== 'undefined' && State.destroyScoped) {
      State.destroyScoped();
    }

    // Update page title in header
    const title = view.title || 'La Forge';
    const titleEl = document.getElementById('app-page-title');
    if (titleEl) titleEl.textContent = title;
    document.title = `${title} — La Forge`;

    // Announce route change to screen readers
    const announcer = document.getElementById('sr-announcer');
    if (announcer) announcer.textContent = 'Navigated to ' + title;

    // Update active states in sidebar + tab bar
    _updateNav(p);

    // Audit log: record navigation
    if (typeof AuditLog !== 'undefined') {
      AuditLog.log('navigation', { path: p, description: 'Navigated to ' + title });
    }

    // Render new view with error boundary + transition
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasContent = _el.children.length > 0;

    // Clean up view-specific state from previous render
    _el.classList.remove('view-no-scroll');
    document.getElementById('app-fixed-tabs')?.replaceChildren();

    // Reactor is opt-in per view. Default-hide before each render; views
    // that want it (Home / Schematic / SpaceshipDetail) call
    // CoreReactor.setVisible(true) in their render hook.
    if (typeof CoreReactor !== 'undefined') CoreReactor.setVisible(false);

    if (reducedMotion || !hasContent || !match) {
      // Instant swap (first render, reduced motion, or the not-found page)
      _el.innerHTML = '';
      _el.scrollTop = 0;
      _currentView = view;
      try {
        if (view.render) view.render(_el, params);
      } catch (err) {
        console.error('[NICE] View render error on ' + p + ':', err);
        _showError(p, err);
      }
    } else {
      // Animated transition
      _el.classList.add('view-exit');
      _swapTimer = setTimeout(() => {
        _swapTimer = 0;
        _el.innerHTML = '';
        _el.scrollTop = 0;
        _el.classList.remove('view-exit');
        _currentView = view;
        try {
          if (view.render) view.render(_el, params);
        } catch (err) {
          console.error('[NICE] View render error on ' + p + ':', err);
          _showError(p, err);
        }
        requestAnimationFrame(() => {
          _el.classList.add('view-enter');
          setTimeout(() => _el.classList.remove('view-enter'), 200);
        });
      }, 120);
    }
  }

  function _showError(path, err) {
    _el.innerHTML = _renderError(path, err);
    // Retry draws the current route again; the hash usually has not changed,
    // so navigating to it would do nothing.
    _el.querySelector('[data-err-action="retry"]')?.addEventListener('click', () => _render());
    _el.querySelector('[data-err-action="reload"]')?.addEventListener('click', () => location.reload());
  }

  function _renderError(path, err) {
    // Log render error to DB (non-blocking)
    try {
      if (typeof SB !== 'undefined' && SB.isReady()) {
        const user = typeof State !== 'undefined' ? State.get('user') : null;
        SB.db('error_log').create({
          user_id: user ? user.id : null,
          message: ('View render error: ' + (err.message || err)).slice(0, 500),
          source: 'router._renderError',
          stack: (err.stack || '').slice(0, 2000),
          url: location.href.slice(0, 200),
          user_agent: navigator.userAgent.slice(0, 200),
        }).catch(() => {});
      }
    } catch { /* don't recurse */ }

    const _e = (s) => { const t = document.createElement('div'); t.textContent = String(s); return t.innerHTML; };
    return '<div class="err-boundary">' +
      '<div class="err-boundary-icon">\u26A0</div>' +
      '<h2 class="err-boundary-title">Something went wrong</h2>' +
      '<p class="err-boundary-msg">Failed to render <code>' + _e(path) + '</code></p>' +
      '<pre class="err-boundary-detail">' + _e(err.message || err) + '</pre>' +
      '<div class="err-boundary-actions">' +
        '<button type="button" class="btn btn-sm btn-primary" data-err-action="retry">Retry</button>' +
        '<button type="button" class="btn btn-sm" data-err-action="reload">Reload</button>' +
        '<a href="#/" class="btn btn-sm">Go Home</a>' +
      '</div>' +
    '</div>';
  }

  /* Update active link in sidebar and tab bar. The single owner of nav
     highlighting: .active for styling, aria-current for screen readers.
     Links whose href carries a query (spaceship links: #/crew?ship=…)
     never match a bare path here; their owner highlights them on the
     nice:navsync event. */
  function _setCurrent(a, on) {
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }

  function _updateNav(p) {
    // Only links: a side-link button (New chat, Search) is never the page.
    document.querySelectorAll('a.side-link[href]').forEach(a => {
      const href = a.getAttribute('href').replace('#', '');
      _setCurrent(a, href === p || (p.startsWith(href + '/') && href !== '/'));
    });

    // Tab bar tabs — match by first path segment
    const seg = '/' + (p.split('/')[1] || '');
    document.querySelectorAll('.app-tabbar .tab').forEach(a => {
      const href = (a.getAttribute('href') || '').replace('#', '');
      _setCurrent(a, href === p || href === seg);
    });

    // Home has no nav item; NICE in the sidebar header links there (and the
    // NICE mark on the phone bar). It gets aria-current
    // only (no .active), so the mark looks the same on every page.
    document.querySelectorAll('[data-home-link]').forEach(a => {
      if (p === '/') a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });

    window.dispatchEvent(new CustomEvent('nice:navsync', { detail: { path: p } }));
  }

  /* Re-highlight the nav for the current URL without re-rendering, for
     views that rewrite the URL with history.replaceState. */
  function syncNav() {
    _updateNav(path());
  }

  /* The view the router has drawn, or null while a swap is still on its
     way. A view that redraws itself from outside the router (Space on a new
     chat) checks this first, so it never draws over a view the router owns
     and then goes untorn-down. */
  function drawn() {
    return _currentView;
  }

  /* Re-render the current view (e.g. after a theme change so any
     theme-specific DOM the previous view rendered gets rebuilt fresh). */
  function refresh() {
    if (_el) _render();
  }

  /* Start listening */
  function init(containerEl) {
    _el = containerEl;
    window.addEventListener('hashchange', _render);
    // path() normalizes empty hash to '/', so we don't force '#/' onto the URL
    // on first load — that was cosmetically polluting the address bar.
    _render();
  }

  return { on, navigate, path, query, hashQuery, init, refresh, syncNav, drawn };
})();
