/* ═══════════════════════════════════════════════════════════════════
   NICE — Agent Builder View
   No-code agent configuration: name, role, model, tools, memory.
═══════════════════════════════════════════════════════════════════ */

const AgentBuilderView = (() => {
  const title = 'Agent Builder';
  const _esc = Utils.esc;

  /* Models now sourced from global LLM_MODELS — see bottom of file */

  const TOOLS = [
    'Web Search','File Read','File Write','Code Exec','Database','API Call',
    'Email','Slack','GitHub','Calendar','Spreadsheet','Image Gen',
    'PDF Parse','Web Scrape','Shell','Memory Store'
  ];

  /**
   * Enumerate connected MCP tools from State, grouped by connection so
   * each provider (Google Workspace, Microsoft 365, custom MCPs) gets
   * its own section with real tool IDs as checkbox values. Selected MCP
   * tools save into the same `config.tools` array as the abstract
   * labels above — AgentExecutor resolves bare tool names via
   * ToolRegistry.registerAlias wired by McpBridge.
   */
  function _renderMcpToolGroups(selectedTools) {
    const conns = (typeof State !== 'undefined' ? State.get('mcp_connections') : null) || [];
    const connected = conns.filter(c => c.status === 'connected' && Array.isArray(c.available_tools) && c.available_tools.length);
    if (!connected.length) {
      return `
        <p class="builder-hint" style="margin-top:12px">
          <strong>MCP tools:</strong> none connected yet.
          <a href="#/security?tab=integrations">Connect an integration</a> to give this agent access to Gmail, Outlook, Calendar, Drive, OneDrive, etc.
        </p>
      `;
    }
    return connected.map(conn => {
      const chips = conn.available_tools.map(tool => `
        <label class="builder-tool-chip ${selectedTools.includes(tool) ? 'selected' : ''}" title="${Utils.escAttr(tool)}">
          <input type="checkbox" value="${Utils.escAttr(tool)}" ${selectedTools.includes(tool) ? 'checked' : ''} />
          <span class="mono" style="font-size:.85em">${_esc(tool)}</span>
        </label>
      `).join('');
      return `
        <div class="builder-mcp-group" style="margin-top:14px">
          <p class="builder-hint" style="margin-bottom:6px">
            <strong>${_esc(conn.name || conn.catalog_id || 'MCP')}</strong>
            <span style="opacity:.6">— ${conn.available_tools.length} tool${conn.available_tools.length === 1 ? '' : 's'}</span>
          </p>
          <div class="builder-tools-grid">${chips}</div>
        </div>
      `;
    }).join('');
  }

  const TYPES  = ['Specialist','General','Hybrid'];

  /* Role dropdown sources from `Roles.list()` (17-row SSOT backed by
     public.roles). Dropdown value = slug, display = role.label. The
     slug becomes `agent_blueprints.role_type` (FK) and its label seeds
     `config.role` + `category` for display-string consumers (system
     prompt rendering, card category chip). Falls back to the input
     string when not found in the catalog — preserves legacy values on
     edit without silently downgrading them. */
  function _roleLabel(slug) {
    if (!slug) return '';
    return (typeof Roles !== 'undefined' && Roles.get && Roles.get(slug)?.label) || slug;
  }
  // Screen-only: never written to config.role or category.
  function _roleDisplay(slug) {
    if (!slug) return '';
    return (typeof Roles !== 'undefined' && Roles.displayLabel) ? Roles.displayLabel(slug) : _roleLabel(slug);
  }
  function _resolveRoleSlug(val) {
    if (!val) return null;
    if (typeof Roles === 'undefined' || !Roles.list) return null;
    if (Roles.get && Roles.get(val)) return val; // already a slug
    const lower = String(val).toLowerCase();
    const match = Roles.list().find(r => r.label === val || (r.label || '').toLowerCase() === lower);
    return match?.slug || null;
  }

  function _randomSerial(prefix) {
    return prefix + '-' + Math.random().toString(36).slice(2, 10).toUpperCase();
  }
  function _kebab(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'agent';
  }

  /* Build the agent_blueprints row from the canonical form shape. Used
     for both INSERT (new agent) and UPDATE (edit). User-authored agents
     are `scope='community', visibility='private'` — private until the
     user publishes via the marketplace flow.

     `existingBlueprint` is passed for both UPDATE (owned) and FORK
     (catalog) paths and acts as a content backstop: the form exposes
     only a subset of the blueprint's fields (no system_prompt, no
     `card.art|stats|card_num`, no full role vocabulary), so on save we
     overlay form values on top of the blueprint's full shape rather
     than discarding everything the form can't represent. */
  function _buildBlueprintRow(form, user, existingBlueprint) {
    const existingConfig = existingBlueprint?.config || {};
    const existingCard = existingBlueprint?.card || {};
    // A fork is when we're cloning someone else's (catalog or another
    // user's) blueprint into the current user's private library. Forks
    // need fresh slug + serial_key (the catalog's would collide); updates
    // to a blueprint the user already owns keep theirs.
    const isFork = !!(existingBlueprint && existingBlueprint.creator_id !== user.id);
    const inheritIdentity = !!existingBlueprint && !isFork;
    // form.role is the dropdown value — a slug from the Roles SSOT, OR
    // a legacy raw value preserved as a synthetic option for non-standard
    // pre-existing agents (see _renderForm). Validate against the catalog
    // before writing to role_type — the FK to public.roles rejects unknown
    // slugs. Falling back to the existing blueprint's role_type preserves
    // the original on edits where the user didn't touch the dropdown.
    const formRoleIsKnown = (typeof Roles !== 'undefined' && Roles.get && Roles.get(form.role));
    const formRoleLabel = formRoleIsKnown ? Roles.get(form.role).label : (form.role || '');
    return {
      ...(inheritIdentity && existingBlueprint.slug ? { slug: existingBlueprint.slug } : { slug: _kebab(form.name) + '-' + Math.random().toString(36).slice(2, 8) }),
      name: form.name,
      description: form.description || '',
      flavor: form.instructions || '',
      category: formRoleLabel || existingBlueprint?.category || '',
      rarity: form.rarity,
      scope: 'community',
      creator_id: user.id,
      visibility: 'private',
      role_type: (formRoleIsKnown ? form.role : null) || existingBlueprint?.role_type || 'operations',
      capability_id: existingBlueprint?.capability_id || null,
      config: {
        // Carry catalog's full config first (system_prompt, role,
        // maxSteps, role-specific config), then overlay form fields.
        ...existingConfig,
        type: form.type,
        tools: form.tools,
        memory: form.memory,
        temperature: form.temperature,
        llm_engine: form.llm_engine,
        ...(form.persona ? { persona: form.persona } : {}),
        ...(form.model_profile ? { model_profile: form.model_profile } : {}),
        ...(form.output_schema ? { output_schema: form.output_schema } : {}),
        ...(form.example_io?.length ? { example_io: form.example_io } : {}),
        ...(form.eval_criteria?.length ? { eval_criteria: form.eval_criteria } : {}),
      },
      card: {
        ...existingCard,
        caps: form.skills?.length ? form.skills : (existingCard.caps || []),
      },
      ...(inheritIdentity && existingBlueprint.serial_key ? { serial_key: existingBlueprint.serial_key } : { serial_key: _randomSerial('USER') }),
      tags: form.tags?.length ? form.tags : (existingBlueprint?.tags || []),
    };
  }

  function render(el, params) {
    // Guest mode: allow building agents without sign-in (saves to localStorage)

    // Check if editing an existing agent (via query param)
    const editId = new URLSearchParams(window.location.hash.split('?')[1] || '').get('edit');

    if (editId) {
      el.innerHTML = `<div class="loading-state"><p>Loading agent...</p></div>`;
      _loadForEdit(el, editId);
    } else {
      _renderForm(el, null);
      // Check for imported blueprint from Bridge
      const importJson = sessionStorage.getItem(Utils.KEYS.importBp);
      if (importJson) {
        sessionStorage.removeItem(Utils.KEYS.importBp);
        try { const bp = JSON.parse(importJson); if (bp.type === 'agent' || !bp.type) _populateForm(bp); } catch(e) {}
      }
    }
  }

  async function _loadForEdit(el, id) {
    try {
      const agent = await SB.db('user_agents').get(id);
      // Activation rows are thin denormalized projections — for
      // catalog-derived agents the `config` carries form defaults
      // (role=Research, type=Specialist, empty caps) rather than the
      // blueprint's real content. Hydrate from agent_blueprints so the
      // edit form renders with the catalog's persona, role, caps, and
      // system_prompt, and so save preserves them under the fork path.
      let blueprint = null;
      if (agent?.blueprint_id) {
        try { blueprint = await SB.db('agent_blueprints').get(agent.blueprint_id); } catch (_) { blueprint = null; }
      }
      _renderForm(el, _mergeAgentWithBlueprint(agent, blueprint));
    } catch (err) {
      el.innerHTML = `
        <div class="app-empty">
          <h2>Agent Not Found</h2>
          <p>${_esc(err.message)}</p>
          <div class="app-empty-acts"><a href="#/bridge/agents" class="btn btn-sm">Back to Agents</a></div>
        </div>
      `;
    }
  }

  /* Hoist blueprint content onto the agent object the form renders
     from. The activation row's config can carry form-default values
     (role: "Research", type: "Specialist", memory: false, temperature:
     0.7, llm_engine: "nice-auto") that aren't meaningful customizations
     and shouldn't shadow the catalog's real values. Treat the blueprint
     as the source of truth whenever it exists — for owned blueprints
     the builder writes both rows in sync, and for catalog/community
     blueprints the activation is just a linkage row that doesn't carry
     persona at all. Carry `_sourceBlueprint` so `_submitAgent` can pass
     it to `_buildBlueprintRow` as a content backstop. */
  /* Whether a save keeps the agent's model as the user's own pick: it was
     already (a team card or an earlier save), or the user chose another
     model than the menu showed when the form opened. A save that leaves
     the menu alone never pins the model, whatever the menu could show. */
  // Older blueprints carry legacy model ids (gemini-2.5-flash); the menu
  // lists canonical ones, so match through LLMConfig's aliases.
  function _canonModel(id) {
    return (id && typeof LLMConfig !== 'undefined' && LLMConfig.canonicalize) ? LLMConfig.canonicalize(id) : id;
  }

  function _modelPinned(existingAgent, model, loadedModel) {
    if (!existingAgent) return false;
    if (existingAgent._modelChosen) return true;
    return loadedModel !== undefined && model !== loadedModel;
  }

  function _mergeAgentWithBlueprint(agent, blueprint) {
    if (!blueprint) {
      // No blueprint (crew-generator agents keep it NULL): the row's own
      // config holds the model, which the form reads top-level.
      const cfg = agent.config || {};
      return { ...agent, llm_engine: agent.llm_engine || cfg.llm_engine, _modelChosen: !!(cfg.model_chosen && cfg.llm_engine) };
    }
    const bpConfig = blueprint.config || {};
    const merged = { ...agent };
    merged._sourceBlueprint = blueprint;
    merged.description = blueprint.description || '';
    merged.flavor = blueprint.flavor || '';
    merged.category = blueprint.category || '';
    merged.role = blueprint.category || '';
    merged.type = bpConfig.type || '';
    // A model the user picked on a team card is theirs (config.model_chosen,
    // set by Blueprints.setAgentModel) and wins over the blueprint's.
    const agentCfg = agent.config || {};
    merged._modelChosen = !!(agentCfg.model_chosen && agentCfg.llm_engine);
    merged.llm_engine = merged._modelChosen ? agentCfg.llm_engine : (bpConfig.llm_engine || 'nice-auto');
    merged.role_type = blueprint.role_type || '';
    if (Array.isArray(blueprint.tags) && blueprint.tags.length) {
      merged.tags = [...blueprint.tags];
    }
    // Config: spread blueprint's full config (preserves system_prompt,
    // role-specific config, maxSteps), then re-attach caps from the
    // blueprint's card.caps where the blueprint's config didn't include
    // them inline.
    merged.config = { ...bpConfig };
    if (!(Array.isArray(merged.config.caps) && merged.config.caps.length) && Array.isArray(blueprint.card?.caps) && blueprint.card.caps.length) {
      merged.config.caps = [...blueprint.card.caps];
    }
    return merged;
  }

  /* ── Helpers for schema/examples editors ── */
  function _serializeSchema(schema) {
    if (!schema || typeof schema !== 'object') return '';
    try { return JSON.stringify(schema, null, 2); } catch { return ''; }
  }
  function _exampleRowHTML(input, output) {
    return `
      <div class="b-example-pair">
        <textarea class="b-ex-input" rows="2" placeholder="Input">${_esc(input || '')}</textarea>
        <textarea class="b-ex-output" rows="2" placeholder="Output">${_esc(output || '')}</textarea>
        <button type="button" class="btn btn-sm b-ex-remove" aria-label="Remove example">×</button>
      </div>`;
  }
  function _renderExampleRows(examples) {
    if (!Array.isArray(examples) || !examples.length) return _exampleRowHTML('', '');
    return examples.slice(0, 3).map(ex => {
      const input  = ex.input  !== undefined ? ex.input  : ex.in;
      const output = ex.output !== undefined ? ex.output : ex.out;
      const inStr  = typeof input  === 'string' ? input  : (input  != null ? JSON.stringify(input,  null, 2) : '');
      const outStr = typeof output === 'string' ? output : (output != null ? JSON.stringify(output, null, 2) : '');
      return _exampleRowHTML(inStr, outStr);
    }).join('');
  }
  function _capChipHTML(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    return `<span class="builder-cap-chip" data-value="${Utils.escAttr(v)}"><span class="builder-cap-chip-text">${_esc(v)}</span><button type="button" class="builder-cap-remove" aria-label="Remove ${Utils.escAttr(v)}">×</button></span>`;
  }
  function _readCaps() {
    return [...document.querySelectorAll('#b-caps .builder-cap-chip')]
      .map(el => el.dataset.value || '')
      .filter(Boolean);
  }
  function _rebuildCapChips(caps) {
    const wrap = document.getElementById('b-caps');
    const input = document.getElementById('b-cap-input');
    if (!wrap || !input) return;
    wrap.querySelectorAll('.builder-cap-chip').forEach(el => el.remove());
    (caps || []).forEach(c => {
      const html = _capChipHTML(c);
      if (html) input.insertAdjacentHTML('beforebegin', html);
    });
  }
  function _addCapFromInput() {
    const input = document.getElementById('b-cap-input');
    if (!input) return;
    const v = (input.value || '').trim();
    if (!v) return;
    const existing = _readCaps().map(s => s.toLowerCase());
    if (!existing.includes(v.toLowerCase())) {
      const html = _capChipHTML(v);
      if (html) input.insertAdjacentHTML('beforebegin', html);
    }
    input.value = '';
  }

  function _readExamplesFromForm() {
    const rows = document.querySelectorAll('#b-examples .b-example-pair');
    const out = [];
    rows.forEach(row => {
      const input  = (row.querySelector('.b-ex-input')?.value  || '').trim();
      const output = (row.querySelector('.b-ex-output')?.value || '').trim();
      if (input && output) out.push({ input, output });
    });
    return out;
  }
  function _readSchemaFromForm() {
    const raw = (document.getElementById('b-output-schema')?.value || '').trim();
    const status = document.getElementById('b-output-schema-status');
    if (!raw) { if (status) status.classList.remove('error'); return null; }
    try {
      const parsed = JSON.parse(raw);
      if (status) { status.textContent = 'Valid JSON.'; status.classList.remove('error'); }
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (e) {
      if (status) {
        status.textContent = 'Invalid JSON: ' + e.message;
        status.classList.add('error');
      }
      return null;
    }
  }

  function _renderForm(el, agent) {
    const isEdit = !!agent;
    const config = agent?.config || {};
    const selectedTools = config.tools || [];
    // Roles dropdown sources from the SSOT (Roles.list()). For the
    // selected value, prefer the canonical role_type slug; fall back to
    // matching role/category against the Roles catalog by label. If
    // nothing matches (legacy non-standard value like "Performance Lead"),
    // preserve the raw value as a synthetic option so the user sees the
    // original instead of a silent downgrade to the first option.
    // _buildBlueprintRow validates against the FK before saving.
    const resolvedSlug = _resolveRoleSlug(agent?.role_type)
                      || _resolveRoleSlug(agent?.role)
                      || _resolveRoleSlug(agent?.category);
    const rawRoleValue = agent?.role_type || agent?.role || agent?.category || '';
    const selectedRole = resolvedSlug || rawRoleValue;
    const selectedType = agent?.type || config.type || '';
    const roleCatalog = (typeof Roles !== 'undefined' && Roles.list) ? Roles.list() : [];
    const allRoles = selectedRole && !roleCatalog.some(r => r.slug === selectedRole)
      ? [...roleCatalog, { slug: selectedRole, label: selectedRole }]
      : roleCatalog;
    const allTypes = Array.from(new Set([...TYPES, ...(selectedType ? [selectedType] : [])]));

    el.innerHTML = `
      <div class="builder-wrap">
        <div class="detail-back">
          <a href="#/bridge/agents" class="btn btn-sm">
            <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5"><use href="#icon-arrow-left"/></svg>
            Back to Agents
          </a>
        </div>

        <div class="builder-header">
          <svg class="builder-header-icon" fill="none" stroke="currentColor" stroke-width="1.2"><use href="#icon-build"/></svg>
          <div>
            <h2 class="builder-title">${isEdit ? 'Edit Agent' : 'Create New Agent'}</h2>
            <p class="builder-sub">Configure your agent's identity, engine, and capabilities.</p>
          </div>
          <div class="builder-header-actions">
            <button type="button" class="btn btn-sm" id="btn-view-md" title="View as text">View as Text</button>
            <button type="button" class="btn btn-sm" id="btn-import-md" title="Import blueprint from text">Import</button>
          </div>
        </div>

        ${!isEdit ? (() => {
          const tmpls = _getTemplates();
          return tmpls.length ? `
            <div class="builder-template-row">
              <label class="builder-template-label">Load Template</label>
              <select id="b-template" class="filter-select builder-select">
                <option value="">Start from scratch</option>
                ${tmpls.map(t => '<option value="' + t.id + '">' + _esc(t.name) + ' (' + _esc(_roleDisplay(t.role) || 'Agent') + ')</option>').join('')}
              </select>
              <button class="btn btn-sm" id="btn-delete-template" type="button">Delete</button>
            </div>
          ` : '';
        })() : ''}

        <form id="builder-form" class="builder-form">
          <!-- IDENTITY -->
          <fieldset class="builder-section">
            <legend class="builder-legend">Identity</legend>
            <div class="builder-row">
              <div class="auth-field">
                <label for="b-name">Agent Name</label>
                <input type="text" id="b-name" required maxlength="40" placeholder="e.g. NOVA, ATLAS, CIPHER" value="${Utils.escAttr(agent?.name || '')}" />
              </div>
              <div class="auth-field">
                <label for="b-role">Role</label>
                <select id="b-role" class="filter-select builder-select">
                  ${allRoles.map(r => `<option value="${Utils.escAttr(r.slug)}" ${selectedRole === r.slug ? 'selected' : ''}>${_esc(_roleDisplay(r.slug) || r.label)}</option>`).join('')}
                </select>
              </div>
              <div class="auth-field">
                <label for="b-type">Type</label>
                <select id="b-type" class="filter-select builder-select">
                  ${allTypes.map(t => `<option value="${Utils.escAttr(t)}" ${selectedType === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="auth-field">
              <label for="b-description">Description</label>
              <input type="text" id="b-description" maxlength="200" placeholder="One-line summary of what this agent does" value="${Utils.escAttr(agent?.description || config.description || '')}" />
              <p class="builder-hint">Surfaces in cards and the system prompt.</p>
            </div>
          </fieldset>

          <!-- BEHAVIOR -->
          <fieldset class="builder-section">
            <legend class="builder-legend">Behavior</legend>
            <div class="auth-field">
              <label for="b-instructions">Instructions</label>
              <textarea id="b-instructions" rows="4" maxlength="2000" placeholder="Persona, tone, rules. e.g. &quot;Be concise. Cite sources. Never speculate.&quot;">${_esc(agent?.flavor || config.flavor || '')}</textarea>
              <p class="builder-hint">Free-form behavior guidance. Appended last in the system prompt to color tone.</p>
            </div>
            <div class="auth-field">
              <label for="b-cap-input">Skills</label>
              <div class="builder-caps-input" id="b-caps">
                ${(config.caps || agent?.metadata?.caps || agent?.caps || []).map(_capChipHTML).join('')}
                <input type="text" id="b-cap-input" class="builder-cap-add" maxlength="120" placeholder="Add a capability, press Enter" />
              </div>
              <p class="builder-hint">Press Enter to add. Each entry is one capability, commas inside the text are preserved. Distinct from tools.</p>
            </div>
          </fieldset>

          <!-- ENGINE -->
          <fieldset class="builder-section">
            <legend class="builder-legend">Engine</legend>
            <div class="builder-row">
              <div class="auth-field">
                <label for="b-model">LLM Model</label>
                <select id="b-model" class="filter-select builder-select">
                  <option value="nice-auto" ${(!agent?.llm_engine || agent?.llm_engine === 'nice-auto') ? 'selected' : ''}>NICE Auto (recommended)</option>
                  ${_getAvailableModels().map(m => `<option value="${m.id}" ${!m.available ? 'disabled' : ''} ${_canonModel(agent?.llm_engine) === m.id ? 'selected' : ''}>${m.label}${!m.available ? ' (not connected)' : ''}</option>`).join('')}
                  ${_ownModelOptions(agent?.llm_engine)}
                </select>
                <p class="builder-hint" id="auto-model-hint" ${(!agent?.llm_engine || agent?.llm_engine === 'nice-auto') ? '' : 'style="display:none"'}>NICE Auto selects the best model based on mission history.</p>
                <p class="builder-hint" id="own-model-hint" ${_isOwnKey(agent?.llm_engine) ? '' : 'hidden'}>${_ownModelHint()}</p>
                ${_getAvailableModels().filter(m => m.enabled).length === 0 ? '<p class="builder-hint"><a href="#/security?tab=models">Enable a model</a> to run missions.</p>' : ''}
              </div>
              <div class="auth-field">
                <label for="b-temp">Temperature</label>
                <input type="range" id="b-temp" min="0" max="1" step="0.1" value="${config.temperature ?? 0.7}" class="builder-range" />
                <span class="builder-range-val" id="b-temp-val">${config.temperature ?? 0.7}</span>
              </div>
              <div class="auth-field builder-toggle-field">
                <label>Memory</label>
                <button type="button" class="builder-toggle ${config.memory ? 'on' : ''}" id="b-memory" data-val="${config.memory ? '1' : '0'}">
                  <span class="builder-toggle-knob"></span>
                  <span class="builder-toggle-label">${config.memory ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            </div>
          </fieldset>

          <!-- TOOLS -->
          <fieldset class="builder-section">
            <legend class="builder-legend">Tools</legend>
            <p class="builder-hint">Select the tools this agent can access.</p>
            <div class="builder-tools-grid" id="b-tools">
              ${TOOLS.map(t => `
                <label class="builder-tool-chip ${selectedTools.includes(t) ? 'selected' : ''}">
                  <input type="checkbox" value="${t}" ${selectedTools.includes(t) ? 'checked' : ''} />
                  ${t}
                </label>
              `).join('')}
            </div>
            ${_renderMcpToolGroups(selectedTools)}
          </fieldset>

          <!-- ADVANCED -->
          <details class="builder-section builder-advanced" ${(config.persona || agent?.tags?.length || config.tags?.length || config.model_profile) ? 'open' : ''}>
            <summary class="builder-legend">Advanced</summary>
            <p class="builder-hint" style="margin-top:8px">Persona, search, and sampling overrides.</p>
            <div class="auth-field">
              <label for="b-tone">Tone</label>
              <input type="text" id="b-tone" maxlength="120" placeholder="e.g. dry and concise · warm and encouraging · clinical" value="${Utils.escAttr(config.persona?.tone || agent?.persona?.tone || '')}" />
              <p class="builder-hint">Short phrase. Joins the system prompt as <code>Tone: …</code>.</p>
            </div>
            <div class="auth-field">
              <label for="b-constraints">Constraints</label>
              <textarea id="b-constraints" rows="3" maxlength="1000" placeholder="One rule per line. e.g.&#10;Never invent statistics&#10;Always cite the source URL">${_esc((config.persona?.constraints || agent?.persona?.constraints || []).join('\n'))}</textarea>
              <p class="builder-hint">Hard rules. One per line. Renders as a bullet list in the system prompt.</p>
            </div>
            <div class="builder-row">
              <div class="auth-field">
                <label for="b-tags">Tags</label>
                <input type="text" id="b-tags" maxlength="200" placeholder="e.g. research, b2b, q1-launch" value="${Utils.escAttr((agent?.tags || config.tags || []).join(', '))}" />
                <p class="builder-hint">Search keywords. Comma-separated.</p>
              </div>
              <div class="auth-field">
                <label for="b-max-tokens">Max output tokens</label>
                <input type="number" id="b-max-tokens" min="256" max="32000" step="128" placeholder="auto" value="${config.model_profile?.max_output_tokens || ''}" />
                <p class="builder-hint">Hard cap on response length. Leave blank to derive from stats.</p>
              </div>
            </div>
          </details>

          <!-- SCHEMA & EVALS -->
          <details class="builder-section builder-advanced" ${(config.output_schema || agent?.output_schema || config.example_io?.length || agent?.example_io?.length || config.eval_criteria?.length || agent?.eval_criteria?.length) ? 'open' : ''}>
            <summary class="builder-legend">Schema &amp; Evals</summary>
            <p class="builder-hint" style="margin-top:8px">Structured output, few-shot examples, and quality criteria. Power-user fields — leave empty for free-form agents.</p>
            <div class="auth-field">
              <label for="b-output-schema">Output schema (JSON)</label>
              <textarea id="b-output-schema" rows="4" placeholder='{ "title": "string", "summary": "string", "tags": "string[]" }' spellcheck="false">${_esc(_serializeSchema(config.output_schema || agent?.output_schema))}</textarea>
              <p class="builder-hint" id="b-output-schema-status">JSON Schema or shorthand <code>{ field: "type" }</code>. Tells the agent to respond with this shape.</p>
            </div>
            <div class="auth-field">
              <label>Example I/O</label>
              <p class="builder-hint" style="margin-bottom:8px">Few-shot pairs. Cap of 3 — extras are dropped from the prompt.</p>
              <div id="b-examples">
                ${_renderExampleRows(config.example_io || agent?.example_io || [])}
              </div>
              <button type="button" class="btn btn-sm" id="b-example-add">+ Add example</button>
            </div>
            <div class="auth-field">
              <label for="b-eval-criteria">Eval criteria</label>
              <textarea id="b-eval-criteria" rows="3" maxlength="1000" placeholder="One criterion per line. e.g.&#10;Cites at least one source&#10;Stays under 200 words">${_esc((config.eval_criteria || agent?.eval_criteria || []).join('\n'))}</textarea>
              <p class="builder-hint">How output quality is judged. Renders as a bullet rubric in the system prompt.</p>
            </div>
          </details>

          <!-- ACTIONS -->
          <div class="builder-actions">
            <div class="builder-rarity-preview" id="builder-rarity-preview"></div>
            <div class="auth-error" id="builder-error"></div>
            <button type="submit" class="btn btn-primary" id="builder-submit">
              <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5"><use href="#icon-check"/></svg>
              ${isEdit ? 'Save Changes' : 'Create Agent'}
            </button>
          </div>
        </form>

        <!-- Markdown Editor (hidden by default) -->
        <div id="builder-md-editor" class="builder-md-editor" style="display:none">
          <div class="builder-md-toolbar">
            <button type="button" class="btn btn-sm" id="btn-md-back">Back to Form</button>
            <button type="button" class="btn btn-sm" id="btn-md-copy">Copy</button>
            <button type="button" class="btn btn-sm" id="btn-md-download">Download Blueprint</button>
          </div>
          <textarea id="builder-md-textarea" class="builder-md-textarea" spellcheck="false"></textarea>
          <div id="builder-md-status" class="builder-md-status"></div>
        </div>

        <!-- Import Modal -->
        <div id="builder-import-modal" class="builder-import-modal" style="display:none">
          <div class="builder-import-content">
            <h3>Import Agent Blueprint</h3>
            <textarea id="import-md-textarea" class="builder-md-textarea" spellcheck="false" placeholder="Paste blueprint text here..."></textarea>
            <div id="import-md-status" class="builder-md-status"></div>
            <div class="builder-actions-row">
              <button type="button" class="btn btn-primary" id="btn-import-confirm">Import</button>
              <button type="button" class="btn btn-sm" id="btn-import-cancel">Cancel</button>
            </div>
          </div>
        </div>
      </div>
    `;

    _bindForm(agent);
  }

  function _bindForm(agent) {
    const form = document.getElementById('builder-form');
    const tempSlider = document.getElementById('b-temp');
    const tempVal = document.getElementById('b-temp-val');
    const memoryBtn = document.getElementById('b-memory');

    // Temperature slider
    if (tempSlider && tempVal) {
      tempSlider.addEventListener('input', () => { tempVal.textContent = tempSlider.value; });
    }

    // Memory toggle
    if (memoryBtn) {
      memoryBtn.addEventListener('click', () => {
        const isOn = memoryBtn.dataset.val === '1';
        memoryBtn.dataset.val = isOn ? '0' : '1';
        memoryBtn.classList.toggle('on', !isOn);
        memoryBtn.querySelector('.builder-toggle-label').textContent = isOn ? 'OFF' : 'ON';
      });
    }

    // Model dropdown — toggle NICE Auto hint. What it showed on load is kept
    // so a save pins the model only when the user picked another one.
    const modelSel = document.getElementById('b-model');
    if (modelSel) modelSel.dataset.loaded = modelSel.value;
    modelSel?.addEventListener('change', _syncModelHints);
    _loadOwnModels();

    // Tool chip selection
    document.querySelectorAll('.builder-tool-chip input').forEach(cb => {
      cb.addEventListener('change', () => {
        cb.parentElement.classList.toggle('selected', cb.checked);
        _updateRarityPreview();
      });
    });

    // Skills chip editor — Enter to commit, Backspace on empty to pop last,
    // click X to remove. Comma is a literal character; chips preserve commas.
    const capsWrap = document.getElementById('b-caps');
    const capInput = document.getElementById('b-cap-input');
    if (capsWrap && capInput) {
      capInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          _addCapFromInput();
        } else if (e.key === 'Backspace' && !capInput.value) {
          const chips = capsWrap.querySelectorAll('.builder-cap-chip');
          const last = chips[chips.length - 1];
          if (last) last.remove();
        }
      });
      capInput.addEventListener('blur', _addCapFromInput);
      capsWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('.builder-cap-remove');
        if (!btn) {
          if (e.target === capsWrap) capInput.focus();
          return;
        }
        btn.closest('.builder-cap-chip')?.remove();
        capInput.focus();
      });
    }

    // Example I/O — add / remove rows (cap at 3, matching prompt cap)
    document.getElementById('b-example-add')?.addEventListener('click', () => {
      const wrap = document.getElementById('b-examples');
      if (!wrap) return;
      if (wrap.querySelectorAll('.b-example-pair').length >= 3) return;
      wrap.insertAdjacentHTML('beforeend', _exampleRowHTML('', ''));
    });
    document.getElementById('b-examples')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.b-ex-remove');
      if (!btn) return;
      const row = btn.closest('.b-example-pair');
      const wrap = document.getElementById('b-examples');
      // Always keep one empty row visible so the editor doesn't collapse to nothing
      if (wrap && wrap.querySelectorAll('.b-example-pair').length <= 1) {
        row.querySelector('.b-ex-input').value = '';
        row.querySelector('.b-ex-output').value = '';
      } else {
        row.remove();
      }
    });

    // Output schema — live JSON validation
    document.getElementById('b-output-schema')?.addEventListener('input', _debounce(_readSchemaFromForm, 250));

    // Live rarity preview — update on any form change
    ['b-model', 'b-type', 'b-role'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', _updateRarityPreview);
    });
    if (tempSlider) tempSlider.addEventListener('input', _updateRarityPreview);
    if (memoryBtn) memoryBtn.addEventListener('click', () => setTimeout(_updateRarityPreview, 10));
    _updateRarityPreview(); // initial render

    // Template loading
    document.getElementById('b-template')?.addEventListener('change', (e) => {
      const templates = _getTemplates();
      const tmpl = templates.find(t => t.id === e.target.value);
      if (!tmpl) return;
      document.getElementById('b-name').value = '';
      document.getElementById('b-role').value = _resolveRoleSlug(tmpl.role) || 'research';
      document.getElementById('b-type').value = tmpl.type || 'Specialist';
      _setModel(tmpl.llm_engine || 'gemini-2-5-flash');
      document.getElementById('b-temp').value = tmpl.config?.temperature ?? 0.7;
      if (tempVal) tempVal.textContent = tmpl.config?.temperature ?? 0.7;
      if (memoryBtn) {
        memoryBtn.dataset.val = tmpl.config?.memory ? '1' : '0';
        memoryBtn.classList.toggle('on', !!tmpl.config?.memory);
        memoryBtn.querySelector('.builder-toggle-label').textContent = tmpl.config?.memory ? 'ON' : 'OFF';
      }
      const tools = tmpl.config?.tools || [];
      document.querySelectorAll('#b-tools input[type="checkbox"]').forEach(cb => {
        cb.checked = tools.includes(cb.value);
        cb.parentElement.classList.toggle('selected', cb.checked);
      });
    });

    // Template delete
    document.getElementById('btn-delete-template')?.addEventListener('click', () => {
      const sel = document.getElementById('b-template');
      if (!sel || !sel.value) return;
      const templates = _getTemplates().filter(t => t.id !== sel.value);
      localStorage.setItem(Utils.KEYS.agentTemplates, JSON.stringify(templates));
      sel.querySelector('option[value="' + sel.value + '"]')?.remove();
      sel.value = '';
    });

    // Submit
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        _submitAgent(agent);
      });
    }

    // ── Markdown toggle ──
    document.getElementById('btn-view-md')?.addEventListener('click', () => {
      const bp = _formToBlueprint(agent);
      const md = BlueprintMarkdown.serialize(bp);
      document.getElementById('builder-md-textarea').value = md;
      document.getElementById('builder-form').style.display = 'none';
      document.getElementById('builder-md-editor').style.display = '';
      _updateMdStatus('builder-md-status', md);
    });

    document.getElementById('btn-md-back')?.addEventListener('click', () => {
      const md = document.getElementById('builder-md-textarea').value;
      const v = BlueprintMarkdown.validate(md);
      if (v.valid) {
        const bp = BlueprintMarkdown.parse(md);
        _populateForm(bp);
      }
      document.getElementById('builder-md-editor').style.display = 'none';
      document.getElementById('builder-form').style.display = '';
    });

    document.getElementById('btn-md-copy')?.addEventListener('click', () => {
      const ta = document.getElementById('builder-md-textarea');
      navigator.clipboard.writeText(ta.value).then(() => {
        if (typeof Notify !== 'undefined') Notify.send({ title: 'Copied to clipboard', type: 'success' });
      });
    });

    document.getElementById('btn-md-download')?.addEventListener('click', () => {
      const ta = document.getElementById('builder-md-textarea');
      const name = (document.getElementById('b-name')?.value || 'agent').toLowerCase().replace(/\s+/g, '-');
      const blob = new Blob([ta.value], { type: 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name + '.md';
      a.click();
      URL.revokeObjectURL(a.href);
    });

    // Live validation in md editor
    document.getElementById('builder-md-textarea')?.addEventListener('input', _debounce(() => {
      _updateMdStatus('builder-md-status', document.getElementById('builder-md-textarea').value);
    }, 300));

    // ── Import modal ──
    document.getElementById('btn-import-md')?.addEventListener('click', () => {
      document.getElementById('import-md-textarea').value = '';
      document.getElementById('import-md-status').textContent = '';
      document.getElementById('builder-import-modal').style.display = '';
    });

    document.getElementById('btn-import-cancel')?.addEventListener('click', () => {
      document.getElementById('builder-import-modal').style.display = 'none';
    });

    document.getElementById('import-md-textarea')?.addEventListener('input', _debounce(() => {
      _updateMdStatus('import-md-status', document.getElementById('import-md-textarea').value);
    }, 300));

    document.getElementById('btn-import-confirm')?.addEventListener('click', () => {
      const md = document.getElementById('import-md-textarea').value;
      const v = BlueprintMarkdown.validate(md);
      if (!v.valid) {
        document.getElementById('import-md-status').textContent = v.errors.join('; ');
        return;
      }
      const bp = BlueprintMarkdown.parse(md);
      _populateForm(bp);
      document.getElementById('builder-import-modal').style.display = 'none';
      if (typeof Notify !== 'undefined') Notify.send({ title: 'Blueprint imported', type: 'success' });
    });
  }

  function _getTemplates() {
    try { return JSON.parse(localStorage.getItem(Utils.KEYS.agentTemplates) || '[]'); }
    catch { return []; }
  }

  function _updateRarityPreview() {
    const el = document.getElementById('builder-rarity-preview');
    if (!el) return;
    const model = document.getElementById('b-model')?.value || 'nice-auto';
    const type = document.getElementById('b-type')?.value || 'Specialist';
    const temp = parseFloat(document.getElementById('b-temp')?.value ?? 0.7);
    const memory = document.getElementById('b-memory')?.dataset.val === '1';
    const tools = [...document.querySelectorAll('#b-tools input:checked')].map(cb => cb.value);
    const info = BlueprintUtils.getRarityInfo({ config: { tools, memory, temperature: temp }, llm_engine: model, type });
    el.innerHTML = `<span class="rarity-badge rarity-${info.name.toLowerCase()}" style="border-color:var(--mono, ${info.color})">${info.name}</span>`;
  }

  async function _submitAgent(existingAgent) {
    const errEl = document.getElementById('builder-error');
    const btn   = document.getElementById('builder-submit');
    errEl.textContent = '';
    btn.disabled = true;
    btn.textContent = existingAgent ? 'Saving...' : 'Creating...';

    const user = State.get('user');
    const name  = document.getElementById('b-name').value.trim();
    const role  = document.getElementById('b-role').value;
    const type  = document.getElementById('b-type').value;
    const model = document.getElementById('b-model').value;
    const temp  = parseFloat(document.getElementById('b-temp').value);
    const memory = document.getElementById('b-memory').dataset.val === '1';
    const tools = [...document.querySelectorAll('#b-tools input:checked')].map(cb => cb.value);
    const description  = (document.getElementById('b-description')?.value || '').trim();
    const instructions = (document.getElementById('b-instructions')?.value || '').trim();
    const skills = _readCaps();
    const tone = (document.getElementById('b-tone')?.value || '').trim();
    const constraints = (document.getElementById('b-constraints')?.value || '')
      .split('\n').map(s => s.trim()).filter(Boolean);
    const tags = (document.getElementById('b-tags')?.value || '')
      .split(',').map(s => s.trim()).filter(Boolean);
    const maxTokensRaw = (document.getElementById('b-max-tokens')?.value || '').trim();
    const maxTokens = maxTokensRaw ? parseInt(maxTokensRaw, 10) : null;
    const outputSchema = _readSchemaFromForm();
    const exampleIO = _readExamplesFromForm();
    const evalCriteria = (document.getElementById('b-eval-criteria')?.value || '')
      .split('\n').map(s => s.trim()).filter(Boolean);

    if (!name) {
      errEl.textContent = 'Agent name is required.';
      btn.disabled = false;
      btn.textContent = existingAgent ? 'Save Changes' : 'Create Agent';
      return;
    }
    if (!role) {
      errEl.textContent = 'Please select a role.';
      btn.disabled = false;
      btn.textContent = existingAgent ? 'Save Changes' : 'Create Agent';
      return;
    }
    if (!model) {
      errEl.textContent = 'Please select a model.';
      btn.disabled = false;
      btn.textContent = existingAgent ? 'Save Changes' : 'Create Agent';
      return;
    }
    // Reject save if the user typed something into Output Schema that
    // didn't parse as JSON — silently dropping their work would be worse.
    const rawSchema = (document.getElementById('b-output-schema')?.value || '').trim();
    if (rawSchema && !outputSchema) {
      errEl.textContent = 'Output schema is not valid JSON. Fix or clear it before saving.';
      btn.disabled = false;
      btn.textContent = existingAgent ? 'Save Changes' : 'Create Agent';
      return;
    }

    // Persona — only attach when there's actually content (avoids
    // littering the config with empty objects on minimal agents).
    const persona = {};
    if (tone) persona.tone = tone;
    if (constraints.length) persona.constraints = constraints;
    // model_profile — only set when the user overrode the stat-derived
    // envelope (LLMConfig falls back to stats when absent).
    const modelProfile = {};
    if (maxTokens && maxTokens > 0) modelProfile.max_output_tokens = maxTokens;

    const rarity = BlueprintUtils.getRarity({ config: { tools, memory, temperature: temp }, llm_engine: model, type });

    // Canonical form snapshot — passed to _buildBlueprintRow + mirrored
    // into user_agents.config below.
    const form = {
      name, description, instructions,
      role, type, tools, memory,
      temperature: temp, llm_engine: model,
      skills, tags, rarity,
      persona: Object.keys(persona).length ? persona : null,
      model_profile: Object.keys(modelProfile).length ? modelProfile : null,
      output_schema: outputSchema || null,
      example_io: exampleIO,
      eval_criteria: evalCriteria,
    };

    // user_agents row (the activation). config.role is the human label
    // (consumed as a display string by agent-executor / prompt-builder /
    // ship-log); role_type-style slug-keyed access goes through the
    // top-level agent_blueprints.role_type FK column.
    const roleLabel = _roleLabel(role);
    // The model stays the user's own pick once they made one, here or on a
    // team card, so mission runs and the builder keep it over the catalog's.
    const modelChosen = _modelPinned(existingAgent, model, document.getElementById('b-model')?.dataset.loaded);
    const row = {
      name,
      status: existingAgent?.status || 'idle',
      config: {
        role: roleLabel,
        type,
        tools, memory, temperature: temp,
        llm_engine: model,
        ...(modelChosen ? { model_chosen: true } : {}),
        description,
        flavor: instructions,
        caps: skills,
        tags,
        ...(outputSchema ? { output_schema: outputSchema } : {}),
        ...(exampleIO.length ? { example_io: exampleIO } : {}),
        ...(evalCriteria.length ? { eval_criteria: evalCriteria } : {}),
        ...(Object.keys(persona).length ? { persona } : {}),
        ...(Object.keys(modelProfile).length ? { model_profile: modelProfile } : {}),
      },
      rarity,
    };

    try {
      if (user && typeof SB !== 'undefined' && SB.isReady()) {
        // Authenticated path — writes both agent_blueprints (the
        // template) AND user_agents (the activation). User-authored
        // agents are scope='community' + visibility='private' until
        // the user publishes via the marketplace flow.
        //
        // For legacy user_agents (created before this PR, blueprint_id
        // IS NULL), the edit path lazily creates an agent_blueprints
        // row and links it — backfills on first edit.
        //
        // Edit path: if the existing user_agents row points at a catalog
        // blueprint (creator_id != user.id), we *fork* — insert a new
        // private blueprint and repoint user_agents.blueprint_id.
        // Mutating the catalog row would silently no-op under RLS and
        // also corrupt a shared template. Only blueprints the user
        // already owns can be updated in place.
        let saved;
        if (existingAgent) {
          // Prefer the blueprint hydrated during _loadForEdit (carries
          // catalog content the activation row doesn't); fall back to
          // a fresh fetch when the user lands here via an unusual
          // surface (e.g. State agent without _sourceBlueprint).
          let blueprintId = existingAgent.blueprint_id || null;
          let existingBlueprint = existingAgent._sourceBlueprint || null;
          if (!existingBlueprint && blueprintId) {
            try { existingBlueprint = await SB.db('agent_blueprints').get(blueprintId); } catch (_) { existingBlueprint = null; blueprintId = null; }
          }
          const ownedByMe = !!(existingBlueprint && existingBlueprint.creator_id === user.id);
          // Always pass existingBlueprint — _buildBlueprintRow uses it
          // as a content backstop for fields the form can't represent
          // (system_prompt, capability_id, card art/stats) and detects
          // fork-vs-update internally via creator_id.
          const blueprintRow = _buildBlueprintRow(form, user, existingBlueprint);
          if (ownedByMe && blueprintId) {
            await SB.db('agent_blueprints').update(blueprintId, blueprintRow);
          } else {
            const inserted = await SB.db('agent_blueprints').create(blueprintRow);
            const forkedId = inserted?.id || null;
            if (forkedId) row.blueprint_id = forkedId;
          }
          saved = await SB.db('user_agents').update(existingAgent.id, row);
        } else {
          // Create path — insert the blueprint first so we have an id
          // to link from user_agents.blueprint_id.
          const blueprintRow = _buildBlueprintRow(form, user, null);
          const blueprintInserted = await SB.db('agent_blueprints').create(blueprintRow);
          row.user_id = user.id;
          if (blueprintInserted?.id) row.blueprint_id = blueprintInserted.id;
          saved = await SB.db('user_agents').create(row);
        }
        // Surface saved row back to State.agents (loader normalises
        // config.* back to top-level role/type/etc on read; the row
        // we just persisted carries the same shape).
        const finalRow = saved || row;
        const agents = State.get('agents') || [];
        const si = existingAgent
          ? agents.findIndex(a => a.id === existingAgent.id)
          : -1;
        if (si >= 0) agents[si] = finalRow; else agents.push(finalRow);
        State.set('agents', [...agents]);
        if (!existingAgent && finalRow.id && typeof Blueprints !== 'undefined') {
          Blueprints.activateAgent(finalRow.id);
        }
      } else {
        // Guest mode: save to localStorage
        const guestId = 'guest-agent-' + Date.now();
        row.id = existingAgent?.id || guestId;
        row._guest = true;
        const custom = JSON.parse(localStorage.getItem(Utils.KEYS.customAgents) || '[]');
        const idx = custom.findIndex(a => a.id === row.id);
        if (idx >= 0) custom[idx] = row; else custom.push(row);
        localStorage.setItem(Utils.KEYS.customAgents, JSON.stringify(custom));
        // Add to State
        const agents = State.get('agents') || [];
        const si = agents.findIndex(a => a.id === row.id);
        if (si >= 0) agents[si] = row; else agents.push(row);
        State.set('agents', agents);
        if (typeof Blueprints !== 'undefined') Blueprints.activateAgent(row.id);
      }
      Router.navigate('#/bridge/agents');
    } catch (err) {
      // Three-channel error surface so silent failures are impossible:
      //   1. inline form error (existing)
      //   2. console.error so devs see the stack in DevTools
      //   3. Notify toast that survives Router.navigate and is visible
      //      regardless of scroll position. Without (3), users who
      //      hit a stale-SW or schema-mismatch error saw nothing happen
      //      after clicking Create — exact symptom Benjamin reported.
      const msg = err?.message || 'Failed to save agent.';
      errEl.textContent = msg;
      console.error('[AgentBuilder] submit failed:', err);
      if (typeof Notify !== 'undefined' && Notify.send) {
        Notify.send({
          type: 'error',
          title: existingAgent ? 'Save failed' : 'Create failed',
          message: msg,
        });
      }
      btn.disabled = false;
      btn.textContent = existingAgent ? 'Save Changes' : 'Create Agent';
    }
  }

  function _debounce(fn, ms) { let t; return function() { clearTimeout(t); t = setTimeout(fn, ms); }; }

  /** Build a blueprint object from the current form state */
  function _formToBlueprint(agent) {
    const name  = document.getElementById('b-name')?.value?.trim() || '';
    const role  = document.getElementById('b-role')?.value || 'research';
    const type  = document.getElementById('b-type')?.value || 'Specialist';
    const model = document.getElementById('b-model')?.value || 'nice-auto';
    const temp  = parseFloat(document.getElementById('b-temp')?.value ?? 0.7);
    const memory = document.getElementById('b-memory')?.dataset?.val === '1';
    const tools = [...document.querySelectorAll('#b-tools input:checked')].map(cb => cb.value);
    const description  = (document.getElementById('b-description')?.value || '').trim();
    const instructions = (document.getElementById('b-instructions')?.value || '').trim();
    const skills = _readCaps();
    const tone = (document.getElementById('b-tone')?.value || '').trim();
    const constraints = (document.getElementById('b-constraints')?.value || '')
      .split('\n').map(s => s.trim()).filter(Boolean);
    const tags = (document.getElementById('b-tags')?.value || '')
      .split(',').map(s => s.trim()).filter(Boolean);
    const maxTokensRaw = (document.getElementById('b-max-tokens')?.value || '').trim();
    const maxTokens = maxTokensRaw ? parseInt(maxTokensRaw, 10) : null;
    const outputSchema = _readSchemaFromForm();
    const exampleIO = _readExamplesFromForm();
    const evalCriteria = (document.getElementById('b-eval-criteria')?.value || '')
      .split('\n').map(s => s.trim()).filter(Boolean);

    const persona = {};
    if (tone) persona.tone = tone;
    if (constraints.length) persona.constraints = constraints;
    const modelProfile = {};
    if (maxTokens && maxTokens > 0) modelProfile.max_output_tokens = maxTokens;

    const roleLabel = _roleLabel(role);
    return {
      type: 'agent',
      name: name,
      category: roleLabel,
      config: {
        role: roleLabel,
        type: type,
        llm_engine: model,
        temperature: temp,
        memory: memory,
        tools: tools,
        description: description,
        flavor: instructions,
        caps: skills,
        tags: tags,
        ...(outputSchema ? { output_schema: outputSchema } : {}),
        ...(exampleIO.length ? { example_io: exampleIO } : {}),
        ...(evalCriteria.length ? { eval_criteria: evalCriteria } : {}),
        ...(Object.keys(persona).length ? { persona } : {}),
        ...(Object.keys(modelProfile).length ? { model_profile: modelProfile } : {}),
      },
      stats: {},
      metadata: { agentType: type, caps: skills },
      description: description || agent?.description || '',
      flavor: instructions || agent?.flavor || '',
      tags: tags.length ? tags : (agent?.tags || []),
      rarity: agent?.rarity || 'Common',
      serial_key: agent?.serial_key || '',
    };
  }

  /** Populate the form from a parsed blueprint */
  function _populateForm(bp) {
    const cfg = bp.config || {};
    const el = (id) => document.getElementById(id);
    if (el('b-name')) el('b-name').value = bp.name || '';
    // The dropdown is now slug-valued. Resolve the imported blueprint's
    // role/category (likely a human label like "Research") to a slug;
    // fall back to 'research' if it doesn't match the Roles catalog.
    if (el('b-role')) el('b-role').value = _resolveRoleSlug(bp.role_type) || _resolveRoleSlug(cfg.role) || _resolveRoleSlug(bp.category) || 'research';
    if (el('b-type')) el('b-type').value = cfg.type || 'Specialist';
    if (el('b-model')) _setModel(cfg.llm_engine || 'nice-auto');
    if (el('b-temp')) {
      el('b-temp').value = cfg.temperature ?? 0.7;
      const tempVal = el('b-temp-val');
      if (tempVal) tempVal.textContent = cfg.temperature ?? 0.7;
    }
    const memBtn = el('b-memory');
    if (memBtn) {
      memBtn.dataset.val = cfg.memory ? '1' : '0';
      memBtn.classList.toggle('on', !!cfg.memory);
      const lbl = memBtn.querySelector('.builder-toggle-label');
      if (lbl) lbl.textContent = cfg.memory ? 'ON' : 'OFF';
    }
    const tools = cfg.tools || [];
    document.querySelectorAll('#b-tools input[type="checkbox"]').forEach(cb => {
      cb.checked = tools.includes(cb.value);
      cb.parentElement.classList.toggle('selected', cb.checked);
    });
    if (el('b-description')) el('b-description').value = bp.description || cfg.description || '';
    if (el('b-instructions')) el('b-instructions').value = bp.flavor || cfg.flavor || '';
    if (el('b-caps')) {
      const caps = cfg.caps || (bp.metadata && bp.metadata.caps) || bp.caps || [];
      _rebuildCapChips(caps);
    }
    const persona = cfg.persona || bp.persona || {};
    if (el('b-tone')) el('b-tone').value = persona.tone || '';
    if (el('b-constraints')) el('b-constraints').value = (persona.constraints || []).join('\n');
    if (el('b-tags')) el('b-tags').value = (bp.tags || cfg.tags || []).join(', ');
    if (el('b-max-tokens')) {
      const mp = cfg.model_profile || bp.model_profile || {};
      el('b-max-tokens').value = mp.max_output_tokens || '';
    }
    if (el('b-output-schema')) el('b-output-schema').value = _serializeSchema(cfg.output_schema || bp.output_schema);
    const examplesEl = document.getElementById('b-examples');
    if (examplesEl) examplesEl.innerHTML = _renderExampleRows(cfg.example_io || bp.example_io || []);
    if (el('b-eval-criteria')) el('b-eval-criteria').value = (cfg.eval_criteria || bp.eval_criteria || []).join('\n');
  }

  /** Show validation status for markdown textarea */
  function _updateMdStatus(elId, md) {
    const statusEl = document.getElementById(elId);
    if (!statusEl || !md) return;
    const v = BlueprintMarkdown.validate(md);
    if (!v.valid) {
      statusEl.textContent = v.errors.join('; ');
      statusEl.className = 'builder-md-status error';
    } else if (v.warnings.length) {
      statusEl.textContent = v.warnings.join('; ');
      statusEl.className = 'builder-md-status warn';
    } else {
      statusEl.textContent = 'Valid blueprint';
      statusEl.className = 'builder-md-status ok';
    }
  }

  /* ── Models on the user's own API keys (desktop app) ──
     The ones switched on in API keys join the list, under their own group.
     The list loads after the form draws, so a model already set on the
     agent gets its option at once and keeps it, even on a computer without
     that key: saving the form never swaps the agent's model quietly. */
  const _ownModelHint = () => {
    const missions = typeof Terminology !== 'undefined' ? Terminology.label('mission', { plural: true, lowercase: true }) : 'missions';
    return `Runs on your own key in the La Forge desktop app. Scheduled ${Utils.esc(missions)} run on La Forge's servers, which can't use your key.`;
  };
  const _isOwnKey = (id) => typeof id === 'string' && id.startsWith('byo:');

  function _ownLabel(id) {
    const name = typeof OwnKeys !== 'undefined' ? OwnKeys.label(id) : String(id).split(':').slice(2).join(':');
    const here = typeof OwnKeys !== 'undefined' && OwnKeys.available();
    return name + (here ? ' (your key)' : ' (your key, desktop app)');
  }

  function _ownModelOptions(current) {
    if (!_isOwnKey(current)) return '';
    return `<optgroup label="Your own API keys" id="b-model-own"><option value="${Utils.escAttr(current)}" selected>${_esc(_ownLabel(current))}</option></optgroup>`;
  }

  function _ownGroup(sel) {
    let g = sel.querySelector('#b-model-own');
    if (!g) {
      g = document.createElement('optgroup');
      g.id = 'b-model-own';
      g.label = 'Your own API keys';
      sel.appendChild(g);
    }
    return g;
  }

  function _addOwnOption(sel, id) {
    if ([...sel.options].some(o => o.value === id)) return;
    const o = document.createElement('option');
    o.value = id;
    o.textContent = _ownLabel(id);
    _ownGroup(sel).appendChild(o);
  }

  async function _loadOwnModels() {
    if (typeof OwnKeys === 'undefined' || !OwnKeys.available()) return;
    try { await OwnKeys.load(); } catch { return; }
    const sel = document.getElementById('b-model');
    if (!sel) return;
    OwnKeys.switchedOn().forEach(id => _addOwnOption(sel, id));
    // The loaded list knows the model's name now.
    [...sel.options].forEach(o => { if (_isOwnKey(o.value)) o.textContent = _ownLabel(o.value); });
  }

  function _setModel(id) {
    const sel = document.getElementById('b-model');
    if (!sel) return;
    if (_isOwnKey(id)) _addOwnOption(sel, id);
    sel.value = id;
    _syncModelHints();
  }

  // The NICE Auto hint and the own-key hint follow the model picked, by
  // hand or by a template or import.
  function _syncModelHints() {
    const sel = document.getElementById('b-model');
    if (!sel) return;
    const auto = document.getElementById('auto-model-hint');
    if (auto) auto.style.display = sel.value === 'nice-auto' ? '' : 'none';
    const own = document.getElementById('own-model-hint');
    if (own) own.hidden = !_isOwnKey(sel.value);
  }

  return { title, render,
    // Test seams: pure helpers for the agent_blueprints serialization path.
    _buildBlueprintRow, _kebab, _resolveRoleSlug, _roleLabel, _mergeAgentWithBlueprint, _modelPinned,
    _ownModelOptions, _loadOwnModels, _setModel };
})();

/* ── LLM Provider / Model Registry (backwards-compatible aliases from MODEL_CATALOG) ── */
const LLM_PROVIDERS = [...new Set((typeof VaultView !== 'undefined' ? VaultView.MODEL_CATALOG : []).map(m => m.provider))].map(p => {
  const model = VaultView.MODEL_CATALOG.find(m => m.provider === p);
  return { id: p.toLowerCase().replace(/\s/g, ''), name: p, icon: model?.icon || '🤖', color: '#666', url: '' };
});

const LLM_MODELS = (typeof VaultView !== 'undefined' ? VaultView.MODEL_CATALOG : []).map(m => ({
  id: m.id, label: m.name, provider: m.provider.toLowerCase().replace(/\s/g, ''),
  vision: m.vision === true,
  pdf:    m.pdf    === true,
  audio:  m.audio  === true,
  video:  m.video  === true,
}));

function _getConnectedProviders() {
  // New system: NICE provides all models, so all providers are "connected"
  return LLM_PROVIDERS;
}

function _getAvailableModels() {
  const enabled = State.get('enabled_models') || {};
  return LLM_MODELS.map(m => ({ ...m, available: true, enabled: !!enabled[m.id] }));
}
