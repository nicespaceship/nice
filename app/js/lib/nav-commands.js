/* ═══════════════════════════════════════════════════════════════════
   NICE — Navigation & UI Commands (command bus, Phase 2)

   SSOT for every human-surface navigation + UI-action verb in NICE.
   Each verb is registered ONCE as a ToolRegistry command here, so the
   command palette (Cmd+K), the chat NL resolver (Phase 3), and UI buttons
   (Phase 4) all dispatch the same command instead of each re-implementing
   "navigate to X" / "open Y". See docs/command-bus.md.

   - init(): self-registers each verb on the bus. surfaces:['human'] — the
     LLM must not drive the user's navigation by default (doc Open
     Decisions). sideEffect:false — navigation never mutates remote state,
     so it must never hit the approval gate even though some ids carry a
     mutation substring ("create-agent", "new-spaceship") that the registry
     would otherwise infer as a write.
   - list(): projects the verbs into display descriptors for a front-end,
     resolving theme-aware labels (Terminology noun overrides + Skin text)
     on every call — never frozen at module load.

   tool-registry.js loads AFTER this module, so registration runs at
   runtime from init() (called once at bootstrap), not at IIFE eval. The
   command `name`/`keywords` are canonical English; the themed display
   label comes from list(), so the bus stays theme-agnostic.
═══════════════════════════════════════════════════════════════════ */

const NavCommands = (() => {

  // Cycle to the next built-in theme. Owned here because "Toggle Theme" is a
  // bus command now, not a palette-private thunk.
  function _cycleTheme() {
    const themes = ['nice', 'hal-9000', 'grid', 'solar', 'matrix', 'retro', 'lcars', 'pixel'];
    const current = document.documentElement.getAttribute('data-theme');
    const idx = themes.indexOf(current);
    if (typeof Theme !== 'undefined') Theme.set(themes[(idx + 1) % themes.length]);
  }

  function _navigate(hash) {
    if (typeof Router !== 'undefined') Router.navigate(hash);
  }

  // The dispatch behavior for a nav command: navigate to its route hash.
  function _navExecute(route) {
    return async () => {
      _navigate(route.charAt(0) === '#' ? route : '#' + route);
      return { ok: true, navigated: route };
    };
  }

  /* Canonical command set. `route` (nav) navigates; `run` (action) fires a
     side-effect-free UI action. Routes mirror the command palette's existing
     paths byte-for-byte so palette behavior is unchanged. */
  const COMMANDS = [
    // ── Navigation ──
    { id: 'open-bridge',            name: 'Bridge',            kind: 'nav', route: '/',                      icon: '#icon-home',      skinKey: 'titles.home',       keywords: 'home dashboard bridge',                                  desc: 'Open Home.' },
    { id: 'open-space',             name: 'Space',             kind: 'nav', route: '/space',                 icon: '#icon-space',     skinKey: null,                keywords: 'space', search: 'chat workspace models cards', desc: 'Open Space, where the model cards work.' },
    { id: 'open-ship',              name: 'Ship',              kind: 'nav', route: '/ship',                  icon: '#icon-ship',      skinKey: null,                keywords: 'ship outbox', search: 'approvals review deliver', desc: 'Open Ship, where finished work goes out.' },
    { id: 'open-agents',            name: 'Agents',            kind: 'nav', route: '/blueprints/agents',     icon: '#icon-agent',     skinKey: 'nav.agents',        keywords: 'agents agent list manage',                                     desc: 'Open the Agents roster.' },
    { id: 'open-agent-builder',     name: 'New Agent',         kind: 'nav', route: '/blueprints/agents/new', icon: '#icon-plus',      skinKey: 'newAgent',          keywords: 'create new agent builder',                               desc: 'Open the Agent Builder.' },
    { id: 'open-shipyard',          name: 'Project Blueprints', kind: 'nav', route: '/blueprints/spaceships', icon: '#icon-spaceship', skinKey: 'nav.spaceships',    keywords: 'spaceships shipyard fleet ships',                        desc: 'Open the project blueprints.' },
    { id: 'open-missions',          name: 'Missions',          kind: 'nav', route: '/missions',              icon: '#icon-task',      skinKey: 'nav.missions',      keywords: 'missions tasks assignments queue jobs',                  desc: 'Open the mission board.' },
    { id: 'open-blueprint-catalog', name: 'Blueprint Catalog', kind: 'nav', route: '/blueprints',            icon: '#icon-blueprint', skinKey: 'nav.blueprints',    keywords: 'blueprints catalog agents orchestrator templates',       desc: 'Open the Blueprint catalog.' },
    { id: 'open-operations',        name: 'Operations',        kind: 'nav', route: '/analytics',             icon: '#icon-analytics', skinKey: 'nav.analytics',     keywords: 'operations analytics charts stats performance',          desc: 'Open Operations analytics.' },
    { id: 'open-cost',              name: 'Cost Tracker',      kind: 'nav', route: '/cost',                  icon: '#icon-dollar',    skinKey: 'nav.cost',          keywords: 'cost budget spending money',                             desc: 'Open the Cost Tracker.' },
    { id: 'open-wallet',            name: 'Wallet',            kind: 'nav', route: '/wallet',                icon: '#icon-dollar',    skinKey: null,                keywords: 'wallet balance credits payment billing purchase',        desc: 'Open your Wallet.' },
    { id: 'open-vault',             name: 'Vault',             kind: 'nav', route: '/vault',                 icon: '#icon-key',       skinKey: 'nav.vault',         keywords: 'vault secrets keys api tokens',                          desc: 'Open the Vault.' },
    { id: 'open-connections',       name: 'Connections',       kind: 'nav', route: '/connections',           icon: '#icon-integrations', skinKey: null,             keywords: 'connections integrations', search: 'apps mcp servers models plugins', desc: 'Open Connections.' },
    { id: 'open-security',          name: 'Security',          kind: 'nav', route: '/security',              icon: '#icon-lock',      skinKey: null,                keywords: 'security agent permissions threat audit compliance access policies', desc: 'Open Security.' },
    { id: 'open-log',               name: 'Log',               kind: 'nav', route: '/log',                   icon: '#icon-monitor',   skinKey: 'nav.log',           keywords: 'log audit captain history events operations', search: 'activity', desc: "Open the Captain's Log." },
    { id: 'open-profile',           name: 'Profile',           kind: 'nav', route: '/profile',               icon: '#icon-profile',   skinKey: 'nav.profile',       keywords: 'profile account user avatar',                            desc: 'Open your Profile.' },
    { id: 'open-settings',          name: 'Settings',          kind: 'nav', route: '/settings',              icon: '#icon-settings',  skinKey: 'nav.settings',      keywords: 'settings preferences config',                            desc: 'Open Settings.' },
    { id: 'open-theme-editor',      name: 'Theme Editor',      kind: 'nav', route: '/theme-editor',          icon: '#icon-settings',  skinKey: 'nav.theme-creator', keywords: 'theme editor creator custom colors builder',             desc: 'Open the Theme Editor.' },
    { id: 'open-workflows',         name: 'Workflows',         kind: 'nav', route: '/workflows',             icon: '#icon-build',     skinKey: 'nav.workflows',     keywords: 'workflows pipelines automation nodes',                   desc: 'Open Workflows.' },
    { id: 'open-dashboard',         name: 'Dashboard',         kind: 'nav', route: '/bridge',                icon: '#icon-dashboard', skinKey: null,                keywords: 'dashboard bridge',                                       desc: 'Open the Dashboard: diagram, blueprints, missions, operations and log.' },
    // ── UI actions ──
    { id: 'create-agent',      name: 'Create Agent',       kind: 'action', icon: '#icon-plus',      keywords: 'new create agent build',                          desc: 'Open the Agent Builder.',           run: () => _navigate('#/bridge/agents/new') },
    { id: 'new-spaceship',     name: 'New Project',        kind: 'action', icon: '#icon-spaceship', keywords: 'new create spaceship fleet project',              desc: 'Open Blueprints to add a project.', run: () => _navigate('#/bridge/spaceships') },
    { id: 'cycle-theme',       name: 'Toggle Theme',       kind: 'action', icon: '#icon-settings',  keywords: 'theme dark light switch hud',                     desc: 'Cycle to the next theme.',          run: _cycleTheme },
    { id: 'show-shortcuts',    name: 'Keyboard Shortcuts', kind: 'action', icon: '#icon-build',     keywords: 'keyboard shortcuts help keys',                    desc: 'Show keyboard shortcuts.',          run: () => { if (typeof Keyboard !== 'undefined') Keyboard.showHelp(); } },
    { id: 'open-setup-wizard', name: 'Setup Wizard',       kind: 'action', icon: '#icon-zap',       keywords: 'setup wizard guided questionnaire new spaceship project', desc: 'Launch the guided Setup Wizard.',   run: () => { if (typeof SetupWizard !== 'undefined') SetupWizard.open(); } },
    { id: 'open-crew-designer', name: 'Crew Designer',     kind: 'action', icon: '#icon-spaceship', keywords: 'crew designer build team spaceship project describe deploy',
      desc: 'Open the Crew Designer to design a crew from a business description.',
      schema: { type: 'object', properties: { prompt: { type: 'string', description: 'Business description to seed the design (optional)' } } },
      run: (p) => {
        if (typeof CrewDesigner !== 'undefined') CrewDesigner.open({ prompt: (p && p.prompt) || '' });
        else if (typeof SetupWizard !== 'undefined') SetupWizard.open();
      } },
    { id: 'export-data',       name: 'Export Data',        kind: 'action', icon: '#icon-build',     keywords: 'export download backup data json',                desc: 'Export all your La Forge data as JSON.', run: () => { if (typeof DataIO !== 'undefined') DataIO.exportData(); } },
  ];

  let _registered = false;
  function init() {
    if (_registered || typeof ToolRegistry === 'undefined') return;
    _registered = true;
    COMMANDS.forEach(c => {
      ToolRegistry.register({
        id:          c.id,
        name:        c.name,
        description: c.desc || '',
        schema:      c.schema || { type: 'object', properties: {} },
        surfaces:    ['human'],
        sideEffect:  false,
        execute:     c.kind === 'nav' ? _navExecute(c.route) : async (input) => { c.run(input); return { ok: true }; },
      });
    });
  }

  // Active mission noun (themed) for the two mission-dependent labels/keywords.
  function _missionNoun() {
    const has = typeof Terminology !== 'undefined';
    return {
      plural:      has ? Terminology.label('mission', { plural: true }) : 'Missions',
      pluralLower: has ? Terminology.label('mission', { plural: true, lowercase: true }) : 'missions',
    };
  }

  // Only the sci-fi themes call the log the Captain's Log, so only they
  // navigate there on the word.
  function _captainWord() {
    return typeof Terminology !== 'undefined' ? Terminology.pick('', 'captain ') : '';
  }

  // Active spaceship noun (themed): "Project" in the default look.
  function _shipNoun() {
    const has = typeof Terminology !== 'undefined';
    return {
      singular:    has ? Terminology.label('spaceship') : 'Project',
      lower:       has ? Terminology.label('spaceship', { lowercase: true }) : 'project',
    };
  }

  /* Project commands into display descriptors for a front-end. Resolves
     Terminology + Skin per call so theme-aware labels are never frozen.
     Returns { id, label, keywords, search, icon, kind, route } — execute via
     ToolRegistry.execute(id). `keywords` are what chat may navigate on, so
     they stay narrow; `search` holds extra words only the palette matches
     ("chat", "models"), which are too common in conversation to navigate on. */
  function list() {
    const m = _missionNoun();
    const sh = _shipNoun();
    const skinOn = typeof Skin !== 'undefined' && Skin.isActive();
    const scifi = typeof Terminology !== 'undefined' && Terminology.pick(false, true);
    // The sci-fi themes keep their palette as it was: there Home is the Bridge.
    return COMMANDS.filter(c => !(scifi && c.id === 'open-dashboard')).map(c => {
      let label = c.name;
      let keywords = c.keywords;
      if (c.id === 'open-missions') { label = m.plural; keywords = `missions tasks assignments queue jobs ${m.pluralLower}`; }
      else if (c.id === 'open-log') { keywords = `log audit ${_captainWord()}history events ${m.pluralLower} operations`; }
      else if (c.id === 'open-shipyard') { label = `${sh.singular} blueprints`; }
      else if (c.id === 'new-spaceship') { label = `New ${sh.lower}`; }
      // This command opens Home; only the sci-fi themes call that the Bridge,
      // and there "dashboard" still lands on it. The plain looks send
      // "dashboard" and "bridge" to the page titled Dashboard instead.
      else if (c.id === 'open-bridge') {
        label = scifi ? 'Bridge' : 'Home';
        if (!scifi) keywords = 'home';
      }
      else if (c.id === 'open-crew-designer') { label = `${typeof Terminology !== 'undefined' ? Terminology.label('crew') : 'Team'} Designer`; }
      if (skinOn && c.skinKey) label = Skin.text(c.skinKey, label);
      return { id: c.id, label, keywords, search: c.search || '', icon: c.icon, kind: c.kind, route: c.route };
    });
  }

  // Function words that carry no destination — stripped before scoring so a
  // stray "the" / "a" doesn't fuzzy-match half the catalog. The nav verbs
  // ("open", "show", "view") live here too: they signal a nav request but are
  // never keywords, so they must not contribute to the match score.
  const _STOP = new Set([
    'the', 'a', 'an', 'to', 'my', 'our', 'me', 'us', 'i', 'of', 'for', 'and', 'on', 'in',
    'go', 'open', 'show', 'view', 'navigate', 'take', 'switch', 'jump', 'bring', 'up', 'please',
  ]);

  /* Resolve free text to the best-matching navigation command, by keyword
     token overlap. ONLY kind:'nav' commands are considered — UI actions
     (cycle-theme, export-data, open-crew-designer, …) have their own dedicated
     triggers and must not be reachable by fuzzy "show me …" phrasing (e.g.
     "switch to cyberpunk" is a theme verb, not a request to toggle the theme).

     Scoring: whole words only. A keyword scores 2 when a content token is
     that word, and 1 when the two differ by a plural "s" ("agent" ↔ "agents").
     Substrings never count: "spaceship" must not open Space or Ship, and
     "shipping" or "workspaces" inside a sentence must not navigate. Ties
     resolve to declaration order (COMMANDS is ordered specific-before-generic
     where it matters).

     Returns { id, label, route } of the top command, or null when nothing matches.
     The CALLER decides whether the surrounding phrasing actually warrants a
     navigation (a nav verb, or a one-word command) — resolve() is pure. */
  function resolve(text) {
    const lower = String(text || '').toLowerCase().trim();
    if (!lower) return null;
    const tokens = lower.split(/[^a-z0-9]+/).filter(t => t && !_STOP.has(t));
    if (!tokens.length) return null;
    let best = null, bestScore = 0;
    list().forEach(c => {
      if (c.kind !== 'nav') return;
      let score = 0;
      String(c.keywords || '').split(/\s+/).filter(Boolean).forEach(kw => {
        if (tokens.includes(kw)) score += 2;
        else if (tokens.some(t => t === kw + 's' || kw === t + 's')) score += 1;
      });
      if (score > bestScore) { bestScore = score; best = c; }
    });
    return best ? { id: best.id, label: best.label, route: best.route } : null;
  }

  return { init, list, resolve, COMMANDS };
})();
