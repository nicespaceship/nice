/* ═══════════════════════════════════════════════════════════════════
   NICE — Ship's Log
   Shared context window for agents within a spaceship.
   Entries persist to Supabase `ship_log` table; realtime subscriptions
   keep all connected clients in sync.
═══════════════════════════════════════════════════════════════════ */

const ShipLog = (() => {
  let _channel = null;
  let _listeners = [];

  /* ── Route synthetic scope ids to the right ship_log column ──
     MissionRunner passes `'mission-<uuid>'` as a scope id when a mission
     has no spaceship. ship_log.spaceship_id is UUID, so those inserts fail
     the type check and the entry drops into the local fallback only — the
     DB reader then shows an empty Execution Log even for successful runs.
     Detect the pattern and route to ship_log.mission_id (added in migration
     20260423190000). Legitimate UUIDs still route to spaceship_id; anything
     else (test ids like "ship-1", legacy non-UUID keys) falls straight to
     the local fallback because SB.db().create will reject it at the DB. */
  const _MISSION_ID_RE = /^mission-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  // ship_log.agent_id AND spaceship_id are both UUID columns. Catalog
  // blueprint ids ('bp-agent-inbox-captain' etc.) and stale sentinels
  // ('default-ship') are not UUIDs — passing them made every insert fail
  // with 400 / "invalid input syntax for type uuid". Coerce anything that
  // doesn't match the UUID shape to null so we bail to the local fallback
  // instead of spamming console errors.
  const _UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /* Stringify any value the user might end up seeing without producing
     '[object Object]'. Falls through to a tagged placeholder for
     circular structures rather than throwing. */
  function _safeStringify(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    try { return JSON.stringify(v, null, 2); }
    catch { return '[unserializable: ' + (v?.constructor?.name || typeof v) + ']'; }
  }

  function _resolveScope(scopeId) {
    if (!scopeId || typeof scopeId !== 'string') {
      return { spaceship_id: null, mission_id: null, persistable: false };
    }
    const m = _MISSION_ID_RE.exec(scopeId);
    if (m) return { spaceship_id: null, mission_id: m[1], persistable: true };
    if (_UUID_RE.test(scopeId)) return { spaceship_id: scopeId, mission_id: null, persistable: true };
    // Non-UUID, non-mission scope (test ids like 'ship-1', legacy keys,
    // stale sentinels like 'default-ship') — keep the raw id on the
    // entry for local-fallback readers, but flag as non-persistable so
    // we skip the DB write that would 400 on the UUID column.
    return { spaceship_id: scopeId, mission_id: null, persistable: false };
  }

  /* ── Write an entry to the log ── */
  async function append(spaceshipId, { agentId, role, content, metadata }) {
    if (!spaceshipId || !content) return null;

    const scope = _resolveScope(spaceshipId);
    const isUuid = typeof agentId === 'string' && _UUID_RE.test(agentId);
    const safeAgentId = isUuid ? agentId : null;
    const enrichedMetadata = (!isUuid && agentId)
      ? Object.assign({}, metadata || {}, { agent_blueprint_id: agentId })
      : (metadata || {});
    const entry = {
      spaceship_id: scope.spaceship_id,
      mission_id:   scope.mission_id,
      agent_id:     safeAgentId,
      role:         role || 'system',
      content:      content,
      metadata:     enrichedMetadata,
    };

    // Persist to Supabase only when the scope resolved to real UUID
    // columns. Non-UUID scopes ('default-ship' sentinels, test ids,
    // legacy keys) are kept as session-local traces only — the DB
    // attempt would 400 with "invalid input syntax for type uuid" and
    // spam the console. The raw scopeId still keys into sessionStorage
    // so read paths keep working.
    if (scope.persistable && typeof SB !== 'undefined' && SB.isReady()) {
      try {
        return await SB.db('ship_log').create(entry);
      } catch (err) {
        console.warn('[ShipLog] DB write failed, using local fallback:', err.message);
      }
    }

    // Local fallback (session storage). Key off the raw scope id so reads
    // by the same synthetic id hit the same bucket whether DB is on or off.
    entry.id = crypto.randomUUID ? crypto.randomUUID() : 'local-' + Date.now();
    entry.created_at = new Date().toISOString();
    const key = 'nice-ship-log-' + spaceshipId;
    const local = JSON.parse(sessionStorage.getItem(key) || '[]');
    local.push(entry);
    if (local.length > 200) local.splice(0, local.length - 200);
    sessionStorage.setItem(key, JSON.stringify(local));
    _notifyListeners(entry);
    return entry;
  }

  /* ── Read log entries for a spaceship ── */
  async function getEntries(spaceshipId, limit) {
    limit = limit || 50;
    if (!spaceshipId) return [];

    if (typeof SB !== 'undefined' && SB.isReady()) {
      try {
        const scope = _resolveScope(spaceshipId);
        // Fetch the most recent N (newest-first + limit), then restore
        // chronological order so callers get oldest→newest. The previous
        // asc:true+limit fetched the OLDEST N, which froze the agent's
        // context window at the start of the conversation and starved the
        // "recent activity" previews — and disagreed with the local
        // fallback below (`slice(-limit)` = most recent N).
        const filters = { orderBy: 'created_at', asc: false, limit };
        if (scope.mission_id)   filters.mission_id   = scope.mission_id;
        if (scope.spaceship_id) filters.spaceship_id = scope.spaceship_id;
        const rows = await SB.db('ship_log').list(filters);
        return Array.isArray(rows) ? rows.reverse() : (rows || []);
      } catch (err) {
        console.warn('[ShipLog] DB read failed, using local fallback:', err.message);
      }
    }

    // Local fallback
    const key = 'nice-ship-log-' + spaceshipId;
    const local = JSON.parse(sessionStorage.getItem(key) || '[]');
    return local.slice(-limit);
  }

  /* ── Build context window for an agent ── */
  // An agent run called off when the chat moved on leaves its tool rows for
  // the record. The model reads one note in their place, so it neither
  // replays them as turns nor takes the request that opened the run as
  // still waiting for an answer.
  const STOPPED_NOTE = 'That request was dropped: the chat moved on before it was answered, so none of it was done.';

  function buildContext(entries, currentAgentId) {
    if (!entries || !entries.length) return [];
    const ctx = [];
    let inStopped = false;
    for (const e of entries) {
      if (e && e.metadata && e.metadata.stopped) {
        if (!inStopped) ctx.push({ role: 'assistant', content: STOPPED_NOTE, name: e.agent_id || 'system' });
        inStopped = true;
        continue;
      }
      inStopped = false;
      ctx.push({
        role:    e.role === 'user' ? 'user' : 'assistant',
        content: e.content,
        name:    e.agent_id || 'system',
      });
    }
    return ctx;
  }

  /* ── Subscribe to realtime updates ── */
  function subscribe(spaceshipId, callback) {
    if (!callback) return;
    // A null spaceshipId is a valid "all ships" subscription (the Ship's Log
    // view uses it). _notifyListeners filters per-listener, so the channel
    // stays ship-agnostic instead of binding to the first id forever.
    _listeners.push({ spaceshipId: spaceshipId || null, callback });

    // Supabase realtime — one table-wide channel fans out to every listener.
    if (typeof SB !== 'undefined' && SB.isReady() && !_channel) {
      _channel = SB.realtime.subscribe('ship_log', payload => {
        if (payload.new) _notifyListeners(payload.new);
      });
    }
  }

  function unsubscribe() {
    _listeners = [];
    if (_channel && typeof SB !== 'undefined') {
      SB.realtime.unsubscribe(_channel);
      _channel = null;
    }
  }

  function _notifyListeners(entry) {
    _listeners.forEach(l => {
      if (!l.spaceshipId || l.spaceshipId === entry.spaceship_id) {
        try { l.callback(entry); } catch (e) { /* ignore */ }
      }
    });
  }

  /* ── Execute: prompt an agent via Ship's Log context ── */
  /* opts.onChunk(text) — called with each streaming text delta */
  async function execute(spaceshipId, agentBlueprint, prompt, opts) {
    if (!spaceshipId || !prompt) return null;
    opts = opts || {};

    const agentId = agentBlueprint ? agentBlueprint.id : null;
    const agentName = agentBlueprint ? agentBlueprint.name : 'NICE';

    // 1. Read prior context BEFORE logging the new user message. The
    //    current prompt is appended as the final turn by _buildLLMParams,
    //    so including the freshly-logged user row in `context` here would
    //    send it to the model twice.
    const entries = await getEntries(spaceshipId, 20);
    const context = buildContext(entries, agentId);

    // 2. Log the user message (after context is captured, before the LLM
    //    call so a failed call still leaves the turn in the log).
    await append(spaceshipId, {
      agentId: null,
      role:    'user',
      content: prompt,
    });

    // 3. Compute LLM config
    let llmConfig = {};
    if (typeof LLMConfig !== 'undefined' && agentBlueprint) {
      llmConfig = LLMConfig.forBlueprint(agentBlueprint);
    }

    // 3b. Rate limit check — block if too many LLM calls
    if (typeof RateLimiter !== 'undefined' && !RateLimiter.check('llm')) {
      return {
        agent: agentName, agentId,
        content: 'Rate limit exceeded. Please wait a moment before sending another message.',
        metadata: { source: 'system', model: 'none', tokens_used: 0 },
      };
    }

    // 3c. LLM availability check — NICE provides free models to all users
    const enabledModels = typeof State !== 'undefined' ? State.get('enabled_models') || {} : {};
    const hasEnabledModel = Object.values(enabledModels).some(Boolean);
    if (!hasEnabledModel) {
      // Free models are always available even if nothing is explicitly enabled
      // This check is a soft gate — proceed anyway since NICE provides Gemini free
    }

    // 4. Try real LLM via Edge Function, fall back to mock
    let response;
    let metadata = {};
    const startMs = Date.now();

    try {
      // A model on the user's own key answers in one piece (the desktop
      // host does not stream), so onChunk gets the whole reply at once.
      const ownKey = _isOwnKeyModel(llmConfig.model);
      if (!ownKey && opts.onChunk && typeof SB !== 'undefined' && SB.functions && SB.functions.invokeStream) {
        response = await _callLLMStream(agentBlueprint, prompt, context, llmConfig, opts.onChunk, opts.attachments);
      } else {
        response = await _callLLM(agentBlueprint, prompt, context, llmConfig, opts.attachments);
        const whole = ownKey && opts.onChunk && _firstText(response && response.content);
        if (whole) opts.onChunk(whole);
      }
      // Normalize content: Gemini returns string, Anthropic returns [{type:"text",text:"..."}]
      // Unknown shapes (object content, missing fields) fall through to JSON
      // serialization rather than the implicit String() coercion that turned
      // user-visible replies into the literal '[object Object]' on 2026-05-08
      // (M365 calendar dispatch via Falcon).
      const rawContent = response.content;
      let textContent;
      if (typeof rawContent === 'string') {
        textContent = rawContent;
      } else if (Array.isArray(rawContent)) {
        const firstText = rawContent.find(p => p && typeof p === 'object' && typeof p.text === 'string');
        if (firstText) {
          textContent = firstText.text;
        } else {
          textContent = rawContent
            .map(p => (typeof p === 'string' ? p : _safeStringify(p)))
            .filter(Boolean).join('\n');
        }
      } else if (rawContent && typeof rawContent === 'object') {
        console.warn('[ShipLog] Unexpected non-string/non-array content from nice-ai — JSON-stringifying instead of coercing to "[object Object]". Shape:', Object.keys(rawContent));
        textContent = _safeStringify(rawContent);
      } else {
        textContent = '';
      }
      response.content = textContent;

      // Prefer API-reported token counts; fall back to length estimate only as last resort
      let tokensUsed = 0;
      if (response.usage && (response.usage.input_tokens || response.usage.output_tokens)) {
        tokensUsed = (response.usage.input_tokens || 0) + (response.usage.output_tokens || 0);
      } else if (response.usage && response.usage.total_tokens) {
        tokensUsed = response.usage.total_tokens;
      } else {
        tokensUsed = Math.floor(textContent.length / 4);
      }
      metadata = {
        model:       response.model || llmConfig.model || 'gemini-2.5-flash',
        tokens_used: tokensUsed,
        duration_ms: Date.now() - startMs,
        context_len: context.length,
        source:      'llm',
      };
      response = response.content;

    } catch (e) {
      console.error('[ShipLog] LLM call failed:', e.message || e);
      let msg = e?.message;
      if (!msg) {
        if (typeof e === 'string') msg = e;
        else { try { msg = JSON.stringify(e); } catch {} }
      }
      throw new Error('AI call failed: ' + (msg || 'Unknown error. Check your connection and try again.'));
    }

    // 5. Log agent response
    const logEntry = await append(spaceshipId, {
      agentId:  agentId,
      role:     'agent',
      content:  response,
      metadata: opts.replyMeta ? Object.assign({}, metadata, opts.replyMeta) : metadata,
    });

    return {
      agent:    agentName,
      agentId:  agentId,
      content:  response,
      metadata: logEntry ? logEntry.metadata : metadata,
    };
  }

  /* ── Build LLM request params (shared between stream/non-stream) ── */
  function _buildLLMParams(blueprint, prompt, context, config, attachments) {
    const role = (blueprint && blueprint.config && blueprint.config.role) || 'General';
    const systemPrompt = typeof PromptBuilder !== 'undefined'
      ? PromptBuilder.build(blueprint)
      : `You are ${blueprint ? blueprint.name : 'NICE AI'}, a ${role} agent. ${blueprint && blueprint.flavor ? blueprint.flavor : 'Provide helpful, concise responses.'}`;

    // System prompt goes as top-level param (nice-ai handles per-provider)
    const messages = [];
    if (context && context.length) {
      context.forEach(entry => {
        messages.push({
          role: entry.role === 'agent' ? 'assistant' : 'user',
          content: entry.content,
        });
      });
    }
    // Attachments become multimodal parts on the final user turn; the plain
    // text was already persisted to ship_log by execute().
    messages.push({ role: 'user', content: AttachmentUtils.buildUserContent(prompt, attachments) });

    return {
      model:          config.model || 'gemini-2.5-flash',
      system:         systemPrompt,
      messages,
      temperature:    config.temperature || 0.7,
      // A model on the user's own key leaves the limit to the desktop host.
      max_tokens:     config.max_tokens || (_isOwnKeyModel(config.model) ? null : 1024),
      // Blueprint-assigned model: if the user can't pay for it, fall back to
      // Gemini Flash inside nice-ai and surface a toast. Without this, the
      // catalog's llm_engine would 402 every dispatch for non-subscribers.
      auto_downgrade: true,
    };
  }

  /* Returns true for errors that warrant a model swap.
     Mirrors agent-executor.js's _isRetryableError — keep the two in sync.
     YES — 404/429/503; NO — 402 (billing), 400/401/403 (validation/auth). */
  function _isRetryableError(error, data) {
    const httpStatus = error?.context?.status;
    if (httpStatus === 402 || httpStatus === 400 || httpStatus === 401 || httpStatus === 403) return false;
    if (httpStatus === 404 || httpStatus === 429 || httpStatus === 503) return true;
    const dataErr = data && data.error;
    const msg = String(
      (typeof dataErr === 'string' ? dataErr : dataErr?.message) ||
      error?.message ||
      ''
    );
    return /\b(404|429|503)\b|overload|unavailable|high.?demand|rate.?limit|capacity|not.?found|unknown.?model/i.test(msg);
  }

  /* Backoff base (ms) for same-model retries. Zeroed under Vitest so retry
     tests stay fast; real browsers (where `process` is undefined) get the
     full backoff. */
  const _RETRY_BASE_MS = (typeof process !== 'undefined' && process.env && process.env.VITEST) ? 0 : 600;

  /* True only for TRANSIENT overload (503/429, "high demand", rate-limit).
     The SAME model usually succeeds on a short retry, so we back off and retry
     in place before walking the fallbackChain — which can't help when the user
     has only one model enabled (e.g. free-tier Gemini Flash). 404/unknown-model
     is NOT transient (only a model swap helps), so it skips straight to
     fallback. Keep in sync with agent-executor.js's copy. */
  function _isTransientOverload(error, data) {
    const httpStatus = error?.context?.status;
    if (httpStatus === 503 || httpStatus === 429) return true;
    if (httpStatus === 404) return false;
    const dataErr = data && data.error;
    const msg = String((typeof dataErr === 'string' ? dataErr : dataErr?.message) || error?.message || '');
    if (/\b404\b|not.?found|unknown.?model/i.test(msg)) return false;
    return /\b(429|503)\b|overload|unavailable|high.?demand|rate.?limit|capacity/i.test(msg);
  }

  /* Invoke nice-ai with bounded same-model exponential backoff on transient
     overload (up to 3 attempts: immediate, +600ms, +1200ms). */
  async function _invokeWithBackoff(params) {
    if (_isOwnKeyModel(params.model)) return _invokeOwnKey(params);
    let res = await SB.functions.invoke('nice-ai', { body: params });
    for (let i = 1; i <= 2; i++) {
      if (!((res.error || res.data?.error) && _isTransientOverload(res.error, res.data))) break;
      await new Promise(r => setTimeout(r, _RETRY_BASE_MS * Math.pow(2, i - 1)));
      res = await SB.functions.invoke('nice-ai', { body: params });
    }
    return res;
  }

  /* Models on the user's own API keys ('byo:<provider>:<model>') are
     answered by the desktop app (OwnKeys.chat), never nice-ai: no plan
     check, no fallback to NICE's models, no auto_downgrade. Its
     { code, message, status } failures come back as { error }. */
  function _isOwnKeyModel(id) {
    return typeof id === 'string' && id.startsWith('byo:');
  }

  async function _invokeOwnKey(params) {
    if (typeof OwnKeys === 'undefined') return { data: null, error: { message: 'Models on your own key run in the La Forge desktop app.' } };
    const body = { ...params };
    delete body.auto_downgrade;
    delete body.stream;
    // The desktop host reads the system prompt from a 'system' message.
    delete body.system;
    if (params.system) body.messages = [{ role: 'system', content: params.system }, ...(params.messages || [])];
    try {
      return { data: await OwnKeys.chat(body), error: null };
    } catch (e) {
      return { data: null, error: { message: (e && e.message) || String(e), code: e && e.code, context: { status: e && e.status } } };
    }
  }

  function _firstText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      const t = content.find(p => p && typeof p.text === 'string');
      return t ? t.text : '';
    }
    return '';
  }

  /* ── Real LLM call via nice-ai Edge Function ──
     On HTTP 402 the body carries `{ error, code, ... }` identifying a
     billing gap (subscription_required | addon_required |
     insufficient_tokens | past_due). Subscription.handleBillingError
     shows the right CTA toast; we still throw so the caller knows the
     call failed.
     Auto-fallback: on 503/429/404 walks config.fallbackChain in capability
     order, capped at MAX_FALLBACKS. */
  async function _callLLM(blueprint, prompt, context, config, attachments) {
    if (!_isOwnKeyModel(config && config.model) && (typeof SB === 'undefined' || !SB.functions)) throw new Error('SB.functions not available');

    const params = _buildLLMParams(blueprint, prompt, context, config, attachments);
    const _activity = (typeof LLMActivity !== 'undefined')
      ? LLMActivity.start(params.model, blueprint?.id || blueprint?.name || null)
      : null;
    let _activityTokens = 0;

    try {
      let { data, error } = await _invokeWithBackoff(params);

      const fallbackChain = Array.isArray(config?.fallbackChain) ? config.fallbackChain : [];
      const MAX_FALLBACKS = 3;
      let tried = 0;
      let prevModel = params.model;
      for (const fb of fallbackChain) {
        if (tried >= MAX_FALLBACKS) break;
        if (!((error || data?.error) && _isRetryableError(error, data))) break;
        if (typeof Notify !== 'undefined') {
          Notify.send({ title: 'Switching model', message: prevModel + ' unavailable — retrying with ' + fb.id, type: 'info' });
        }
        params.model = fb.id;
        const fbRes = await _invokeWithBackoff(params);
        data  = fbRes.data;
        error = fbRes.error;
        prevModel = fb.id;
        tried++;
      }

      if (error) {
        let body = null;
        if (error.context && typeof error.context.json === 'function') {
          try { body = await error.context.json(); } catch { /* not JSON */ }
        }
        if (body && body.code && typeof Subscription !== 'undefined' && Subscription.handleBillingError) {
          Subscription.handleBillingError(body);
        }
        throw new Error((body && body.error) || (typeof error === 'string' ? error : error.message) || 'Edge function error');
      }
      if (!data || data.error) throw new Error(data?.error || 'Empty response from edge function');

      // v85 auto_downgrade: nice-ai fell back to Gemini Flash because the
      // user can't pay for the catalog-assigned model. Surface a one-shot
      // toast (deduped per from-model in Subscription.handleDowngrade).
      if (data.downgraded && typeof Subscription !== 'undefined' && Subscription.handleDowngrade) {
        Subscription.handleDowngrade(data.downgraded);
      }

      if (data.usage) {
        _activityTokens = (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0);
      }
      return data;
    } finally {
      if (_activity) _activity.end({ totalTokens: _activityTokens });
    }
  }

  /* ── Streaming LLM call via nice-ai Edge Function ──
     Pre-stream fallback only: if the initial fetch errors before any
     chunks have arrived, walks config.fallbackChain (404/429/503, capped
     at MAX_FALLBACKS). Mid-stream errors cannot fall back — partial
     chunks would interleave from two providers. */
  async function _callLLMStream(blueprint, prompt, context, config, onChunk, attachments) {
    if (typeof SB === 'undefined' || !SB.functions) throw new Error('SB.functions not available');

    const params = _buildLLMParams(blueprint, prompt, context, config, attachments);
    params.stream = true;

    const _activity = (typeof LLMActivity !== 'undefined')
      ? LLMActivity.start(params.model, blueprint?.id || blueprint?.name || null)
      : null;
    let _activityTokens = 0;
    try {

    // Use fetch directly for streaming (SB.functions.invoke doesn't support streams)
    const supabaseUrl = SB.client?.supabaseUrl || SB._url || '';
    const supabaseKey = SB.client?.supabaseKey || SB._key || '';
    // SB.auth.getSession is async — the previous SB.auth.session() call did not exist on
    // the wrapper, so accessToken silently fell back to the anon key and nice-ai's
    // strict auth.getUser() returned 401 on every streaming call.
    const session = (typeof SB.auth?.getSession === 'function') ? await SB.auth.getSession() : null;
    const accessToken = session?.access_token || supabaseKey;

    async function _doFetch(reqParams) {
      return await fetch(`${supabaseUrl}/functions/v1/nice-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify(reqParams),
      });
    }

    /* Same-model backoff on transient overload (503/429) before any
       model swap — mirrors _invokeWithBackoff for the streaming fetch path. */
    async function _doFetchWithBackoff(reqParams) {
      let r = await _doFetch(reqParams);
      for (let i = 1; i <= 2; i++) {
        if (r.ok || (r.status !== 503 && r.status !== 429)) break;
        await new Promise(res => setTimeout(res, _RETRY_BASE_MS * Math.pow(2, i - 1)));
        r = await _doFetch(reqParams);
      }
      return r;
    }

    let res = await _doFetchWithBackoff(params);

    const fallbackChain = Array.isArray(config?.fallbackChain) ? config.fallbackChain : [];
    const MAX_FALLBACKS = 3;
    let tried = 0;
    let prevModel = params.model;
    while (!res.ok && tried < MAX_FALLBACKS) {
      const status = res.status;
      if (status !== 404 && status !== 429 && status !== 503) break;
      const fb = fallbackChain[tried];
      if (!fb) break;
      if (typeof Notify !== 'undefined') {
        Notify.send({ title: 'Switching model', message: prevModel + ' unavailable — retrying with ' + fb.id, type: 'info' });
      }
      params.model = fb.id;
      res = await _doFetchWithBackoff(params);
      prevModel = fb.id;
      tried++;
    }

    if (!res.ok) {
      let body = null;
      try { body = await res.clone().json(); } catch { /* not JSON */ }
      if (res.status === 402 && body && body.code && typeof Subscription !== 'undefined' && Subscription.handleBillingError) {
        Subscription.handleBillingError(body);
        throw new Error(body.error || `Payment required`);
      }
      const err = body?.error || (await res.text());
      throw new Error(`Streaming error (${res.status}): ${err}`);
    }

    // Read the stream
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let fullContent = '';
    // params.model reflects the actually-used model (may differ from config.model after fallback)
    let model = params.model || 'gemini-2.5-flash';

    // nice-ai normalizes every provider's stream to Anthropic-shaped
    // `content_block_delta` events (delta.text); the raw OpenAI and bare
    // `content` shapes are kept as fallbacks. A carry buffer joins SSE
    // lines that straddle network chunks — dropping the partial tail lost
    // words mid-reply and the final usage event.
    let carry = '';
    const parseLine = (line) => {
      if (!line.startsWith('data: ')) return;
      const jsonStr = line.slice(6).trim();
      if (jsonStr === '[DONE]' || !jsonStr) return;
      try {
        const parsed = JSON.parse(jsonStr);
        const delta = (parsed.type === 'content_block_delta' && typeof parsed.delta?.text === 'string')
          ? parsed.delta.text
          : (parsed.choices?.[0]?.delta?.content
            || (typeof parsed.content === 'string' ? parsed.content : '')
            // Canonical parts array (the recurring nice-ai shape): join texts.
            || (Array.isArray(parsed.content)
              ? parsed.content.filter(p => p && typeof p.text === 'string').map(p => p.text).join('')
              : '')
            || '');
        if (delta) {
          fullContent += delta;
          if (onChunk) onChunk(delta);
        }
        if (parsed.model) model = parsed.model;
        if (parsed.usage) {
          const inT  = parsed.usage.input_tokens  || 0;
          const outT = parsed.usage.output_tokens || 0;
          if (inT + outT > 0) _activityTokens = inT + outT;
        }
      } catch { /* skip unparseable lines */ }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = carry + decoder.decode(value, { stream: true });
      const lines = text.split('\n');
      carry = lines.pop() ?? '';
      for (const line of lines) parseLine(line);
    }
    carry += decoder.decode();
    if (carry) parseLine(carry);

    // No end-of-stream usage event: fall back to a rough char-based estimate so
    // the chip shows *some* number rather than 0.
    if (_activityTokens === 0) _activityTokens = Math.floor(fullContent.length / 4);

    return { content: fullContent, model, usage: { input_tokens: 0, output_tokens: Math.floor(fullContent.length / 4) } };
    } finally {
      if (_activity) _activity.end({ totalTokens: _activityTokens });
    }
  }

  /**
   * Relay: send a message from one agent to another via the shared Ship's Log.
   * The receiving agent sees all prior context and responds.
   */
  async function relay(spaceshipId, fromAgent, toAgent, message) {
    if (!spaceshipId || !message) return null;
    const fromName = fromAgent ? fromAgent.name : 'System';

    // Log the relay message
    await append(spaceshipId, {
      agentId: fromAgent ? fromAgent.id : null,
      role: 'agent',
      content: `[→ ${toAgent ? toAgent.name : 'All'}] ${message}`,
      metadata: { type: 'relay', from: fromName, to: toAgent ? toAgent.name : 'all' },
    });

    // If a specific receiving agent is specified, have them respond
    if (toAgent) {
      return await execute(spaceshipId, toAgent, message);
    }

    return null;
  }

  /**
   * Chain: run a sequence of agents on the same prompt, each building on the prior.
   * Returns the final agent's response.
   */
  async function chain(spaceshipId, agents, initialPrompt, opts) {
    if (!spaceshipId || !agents || !agents.length || !initialPrompt) return null;
    opts = opts || {};

    let lastResult = null;
    for (const agent of agents) {
      const prompt = lastResult
        ? `${initialPrompt}\n\nPrevious agent (${lastResult.agent}) said:\n${lastResult.content}`
        : initialPrompt;
      lastResult = await execute(spaceshipId, agent, prompt, opts);
      if (!lastResult) break;
    }
    return lastResult;
  }

  return { append, getEntries, buildContext, subscribe, unsubscribe, execute, relay, chain };
})();
