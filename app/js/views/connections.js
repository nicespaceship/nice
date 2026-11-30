/* ═══════════════════════════════════════════════════════════════════
   NICE — Connections View
   The account menu's Connections: what La Forge connects to (apps and
   MCP servers, IntegrationsView) and the models (VaultView). Its own page
   since 2026-11-30 (Ben: Security and Wallet are pages of their own).
   Tab ids keep the old ?tab= values, so old links land on the same tab.
═══════════════════════════════════════════════════════════════════ */

const ConnectionsView = (() => {
  const title = 'Connections';
  const TABS = [
    { id: 'integrations', label: 'Connections', icon: 'icon-integrations' },
    { id: 'models', label: 'Models', icon: 'icon-stations' },
  ];
  let _activeTab = 'integrations';

  function render(el) {
    const tab = new URLSearchParams((window.location.hash || '').split('?')[1] || '').get('tab');
    // A link without a tab (the account menu) opens the first one.
    _activeTab = tab === 'vault' ? 'models' : TABS.some(t => t.id === tab) ? tab : 'integrations';

    el.innerHTML = `
      <div class="security-wrap">
        <div class="security-tabs" role="tablist" aria-label="Connections">
          ${TABS.map(t => `<button type="button" class="security-tab${t.id === _activeTab ? ' security-tab--active' : ''}" role="tab" aria-selected="${t.id === _activeTab}" data-conn-tab="${t.id}">
            <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><use href="#${t.icon}"/></svg>
            ${t.label}
          </button>`).join('')}
        </div>
        <div class="security-tab-content" id="conn-tab-content"></div>
      </div>`;

    // On narrow screens the bar fades at its right edge while there is more
    // to scroll to (app.css .security-tabs); .scroll-end lifts the fade.
    const bar = el.querySelector('.security-tabs');
    const atEnd = () => bar.classList.toggle('scroll-end', bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 4);
    bar.addEventListener('scroll', atEnd, { passive: true });
    atEnd();

    el.querySelectorAll('[data-conn-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        _activeTab = btn.dataset.connTab;
        el.querySelectorAll('[data-conn-tab]').forEach(b => {
          const on = b === btn;
          b.classList.toggle('security-tab--active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        history.replaceState(null, '', '#/connections?tab=' + _activeTab);
        if (typeof Router !== 'undefined' && Router.syncNav) Router.syncNav();
        _renderTab(el);
      });
    });

    _renderTab(el);
  }

  function _renderTab(el) {
    const box = el.querySelector('#conn-tab-content');
    if (!box) return;
    if (_activeTab === 'models') {
      if (typeof VaultView !== 'undefined') VaultView.render(box);
      else box.innerHTML = '<p class="text-muted">Models could not load.</p>';
    } else if (typeof IntegrationsView !== 'undefined') IntegrationsView.render(box);
    else box.innerHTML = '<p class="text-muted">Connections could not load.</p>';
  }

  return { title, render };
})();
