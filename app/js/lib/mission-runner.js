/* ═══════════════════════════════════════════════════════════════════
   NICE — Mission Runner
   Executes missions by routing them through the Ship's Log LLM pipeline.
   MissionRunner.run(missionId) → queued → running → completed/failed
═══════════════════════════════════════════════════════════════════ */

const MissionRunner = (() => {

  /* ── Run a mission ── */
  async function run(missionId, opts) {
    if (!missionId) return null;
    const user = State.get('user');
    if (!user) return null;

    // 1. Load the mission
    let mission;
    try {
      mission = await SB.db('mission_runs').get(missionId);
    } catch (err) {
      console.error('[MissionRunner] Failed to load mission:', err.message);
      return null;
    }
    if (!mission) return null;

    // Respect a cancelled row — Run All / Retry / scheduled fires could
    // all land here for a mission the user already cancelled.
    if (mission.status === 'cancelled') return null;

    // 1b. DAG-shape missions (Inbox Captain and future multi-node
    // templates) dispatch through WorkflowEngine. `plan_snapshot` is
    // frozen at enqueue time (mission-composer.js activateMission), so
    // replays stay deterministic even if the template changes later.
    if (_isDagMission(mission)) {
      return await _runDag(mission, user, opts);
    }

    // 2. Find the assigned agent
    let agent = null;
    let agentId = mission.agent_id;
    const agents = State.get('agents') || [];

    // Strategy: agent_id → State lookup → Supabase lookup → spaceship crew → name match
    if (agentId) {
      agent = agents.find(a => a.id === agentId);
      if (!agent && agentId.startsWith('bp-') && typeof Blueprints !== 'undefined') {
        const uuid = Blueprints.getAgentUuid(agentId);
        if (uuid) {
          try { agent = await SB.db('user_agents').get(uuid); } catch {}
        }
        if (!agent) agent = agents.find(a => a.supabase_id === uuid) || agents.find(a => a.id === agentId);
      }
      if (!agent) {
        try { agent = await SB.db('user_agents').get(agentId); } catch {}
      }
    }

    // If no agent_id but has agent_name, find from spaceship crew slots or State
    if (!agent && mission.agent_name) {
      // Check spaceship crew slots first
      const spaceshipName = mission.metadata?.spaceship;
      if (spaceshipName) {
        const stateShips = State.get('spaceships') || [];
        const ship = stateShips.find(s => s.name === spaceshipName);
        if (ship?.slot_assignments) {
          const crewIds = Object.values(ship.slot_assignments);
          const crewAgent = agents.find(a => crewIds.includes(a.id) && a.name === mission.agent_name);
          if (crewAgent) agent = crewAgent;
        }
      }
      // Fallback: find by name in State agents
      if (!agent) agent = agents.find(a => a.name === mission.agent_name);
      // Fallback: search Supabase by name
      if (!agent && typeof SB !== 'undefined') {
        try {
          const results = await SB.db('user_agents').list({ user_id: user.id, name: mission.agent_name, limit: 1 });
          if (results?.[0]) agent = results[0];
        } catch {}
      }
    }

    // Build an agent blueprint-like object for ShipLog.
    // Resolution priority: catalog lookup (always current) → agent's own config.
    // captain_blueprint_id in metadata is set by _runShipChat so captain agents
    // that live only in localStorage (no user_agents row) still get their
    // up-to-date catalog config (model, tools, system_prompt).
    //
    // The catalog loads lazily — without this await, a chat fired right after
    // navigating to a ship would see Blueprints.listAgents() === [] and fall
    // through to the synthetic-stub branch below, which has no role_type and
    // therefore makes _isCaptainAgent return false. The captain-with-crew gate
    // at L302 then skips runWithDispatch entirely and the captain single-shots
    // every prompt without ever emitting [DISPATCH:] tokens. Surfaced
    // 2026-05-26 in the Death Star dispatch tests: first three prompts ran
    // single-shot, the fourth (after the catalog warmed up) dispatched
    // correctly.
    if (typeof Blueprints !== 'undefined' && Blueprints.ensureCatalogLoaded) {
      try { await Blueprints.ensureCatalogLoaded(); }
      catch { /* fall through — synthetic-stub path still works */ }
    }
    let agentBp = null;
    if (agent) {
      const catalogId = agent.blueprint_id || mission.metadata?.captain_blueprint_id;
      if (catalogId && typeof Blueprints !== 'undefined' && Blueprints.isReady()) {
        const candidate = Blueprints.getAgent(catalogId);
        // Blueprints.getAgent falls through to State/localStorage copies when the ID is
        // a UUID — those are stale activated copies that may have an outdated llm_engine.
        // Only accept if it's a proper catalog slug (not a UUID), so we always get the
        // catalog's current model/tools config.
        const isUUID = candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(candidate.id);
        if (candidate && !isUUID) agentBp = candidate;
      }
      // Name-based catalog fallback: catches wizard-created agents whose IDs are UUIDs.
      // getAgent() returns the stale State copy for those — search catalog by name instead.
      if (!agentBp && agent.name && typeof Blueprints !== 'undefined' && Blueprints.isReady()) {
        const needle = agent.name.toLowerCase();
        agentBp = Blueprints.listAgents().find(a => a.name.toLowerCase() === needle) || null;
      }
      agentBp = _keepChosenModel(agentBp, agent);
      if (!agentBp) {
        const cfg = agent.config || {};
        agentBp = {
          id: agent.id,
          name: agent.name,
          config: {
            role: cfg.role || agent.role || 'General',
            type: cfg.type || agent.type || 'Specialist',
            tools: cfg.tools || [],
            temperature: cfg.temperature || 0.3,
            llm_engine: cfg.llm_engine || agent.llm_engine || 'gemini-2.5-flash',
          },
          description: cfg.description || agent.description || '',
          flavor: '',
        };
      }
    }

    // Fail fast — every Mission Run is on a Ship with a known crew
    // (mission_runs.spaceship_id is NOT NULL post-ontology migration).
    // The three resolution paths above (agent_id → State → Supabase, and
    // agent_name fallback within those) cover every legitimate case. If
    // we still have nothing, the template references an agent that no
    // longer exists — surface that to the user instead of silently
    // running an "ephemeral" agent built from name keywords (which used
    // to mask renamed/deleted blueprints and produce surprising results).
    if (!agentBp) {
      const detail =
        'agent_id=' + (agentId || 'none') +
        ', agent_name=' + (mission.agent_name || 'none');
      const msg =
        'Could not resolve an agent for this mission (' + detail + '). ' +
        'Reassign the mission to an agent on the ' + Terminology.label('spaceship', { lowercase: true }) + '\'s ' + Terminology.label('crew', { lowercase: true }) + ', or rebuild ' +
        'the mission template in Mission Composer.';
      const now = new Date().toISOString();
      await SB.db('mission_runs').update(missionId, {
        status: 'failed', result: 'Error: ' + msg, updated_at: now,
      }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: 'Error: ' + msg });
      _notify(user.id, 'error', 'Mission Failed', mission.title + ' — ' + msg);
      return null;
    }

    // 2b. Resolve model — support NICE Auto
    const blueprintId = agent?.blueprint_id || agentBp?.id || null;
    let modelUsed = agentBp?.config?.llm_engine || agent?.llm_engine || 'gemini-2.5-flash';
    if (modelUsed === 'nice-auto' && blueprintId && typeof ModelIntel !== 'undefined') {
      const enabled = State.get('enabled_models') || {};
      const connected = Object.keys(enabled).filter(k => enabled[k]);
      modelUsed = ModelIntel.bestModel(blueprintId, connected) || 'gemini-2.5-flash';
    }

    // 3. Find a spaceship for context — prefer the mission's explicit spaceship_id
    let spaceshipId = null;
    let _ship = null;
    try {
      if (mission.spaceship_id) {
        _ship = await SB.db('user_spaceships').get(mission.spaceship_id);
        if (_ship) spaceshipId = _ship.id;
      }
      if (!_ship) {
        const ships = await SB.db('user_spaceships').list({ userId: user.id });
        if (ships && ships.length) { _ship = ships[0]; spaceshipId = _ship.id; }
      }
    } catch { /* proceed without spaceship */ }

    // Phase C.1 moved slot_assignments out of user_spaceships.config into the
    // user_ship_slots table. Rehydrate the legacy shape here so downstream
    // readers (the captain-with-crew gate at L286 and runWithDispatch at
    // L954) see the same {slotIndex: userAgentId} map they used to. Without
    // this, ships activated post-Phase-C.1 had _crewSlots=0 and the captain
    // skipped the dispatch loop entirely, single-shotting every prompt and
    // fabricating answers — the failure mode that surfaced 2026-05-25 in
    // the post-Option-M Galley test.
    if (_ship && typeof ShipSlots !== 'undefined') {
      try {
        const slotMap = await ShipSlots.getForShip(_ship.id);
        _ship.config = _ship.config || {};
        _ship.config.slot_assignments = slotMap;
      } catch { /* fall through with empty assignments */ }
    }

    // If no spaceship, create a temporary context ID
    if (!spaceshipId) spaceshipId = 'mission-' + missionId;

    // 3b. Enforce maxConcurrent (if configured for this spaceship)
    if (spaceshipId && typeof ShipBehaviors !== 'undefined') {
      const behaviors = ShipBehaviors.getBehaviors(spaceshipId);
      if (behaviors.maxConcurrent > 0) {
        const missions = State.get('missions') || [];
        // maxConcurrent is a per-ship behavior, so count only this ship's
        // running missions — a global count let a busy ship wrongly queue
        // another ship's runs.
        const runningCount = missions.filter(m => m.status === 'running' && m.spaceship_id === spaceshipId).length;
        if (runningCount >= behaviors.maxConcurrent) {
          const msg = 'Max concurrent missions reached (' + runningCount + '/' + behaviors.maxConcurrent + '). Mission queued — will run when a slot opens.';
          if (typeof Notify !== 'undefined') Notify.send({ title: 'Mission Queued', message: msg, type: 'info' });
          return null; // stays in queued status
        }
      }
    }

    // 3c. Enforce daily token budget (if configured for this spaceship)
    if (spaceshipId && typeof ShipBehaviors !== 'undefined') {
      const estimatedTokens = 2048; // conservative estimate for a single mission
      if (!ShipBehaviors.checkBudget(spaceshipId, estimatedTokens)) {
        const behaviors = ShipBehaviors.getBehaviors(spaceshipId);
        const failMsg = 'Daily token budget exceeded (' + behaviors.budgetUsedToday + '/' + behaviors.dailyBudget + '). Mission deferred until budget resets.';
        await SB.db('mission_runs').update(missionId, { status: 'failed', result: failMsg, updated_at: new Date().toISOString() }).catch(() => {});
        _updateLocalMission(missionId, { status: 'failed', result: failMsg });
        _notify(user.id, 'warning', 'Budget Exceeded', failMsg);
        return null;
      }
    }

    // 4. Transition to running
    try {
      await SB.db('mission_runs').update(missionId, { status: 'running', progress: 10, updated_at: new Date().toISOString() });
      _updateLocalMission(missionId, { status: 'running', progress: 10 });
    } catch (err) {
      console.warn('[MissionRunner] Status update failed:', err.message);
    }

    // 5. Check if this is a direct video/image generation task — bypass LLM entirely
    const hasVideoTool = agentBp?.config?.tools?.some(t => t.includes('generate-video'));
    const taskMentionsVideo = /\b(video|reel|clip|footage)\b/i.test(mission.title);

    if (hasVideoTool && taskMentionsVideo && typeof MediaTools !== 'undefined') {
      // Direct video generation — don't trust LLM to pick the right tool
      _updateLocalMission(missionId, { status: 'running', progress: 20 });
      try {
        const videoResult = await MediaTools.generate(mission.title, { type: 'video', aspect_ratio: '9:16', duration: 5 });
        if (videoResult && videoResult.url) {
          const resultText = 'Here is your generated video:\n\n[▶ Watch Video](' + videoResult.url + ')\n\n' +
            '**Model:** ' + (videoResult.model || 'veo-2') + '\n' +
            '**Duration:** ' + (videoResult.duration || 5) + 's\n' +
            '**Aspect Ratio:** ' + (videoResult.size || '9:16');
          _updateLocalMission(missionId, { status: 'review', progress: 100, result: resultText, completed_at: new Date().toISOString(), approval_status: 'draft' });
          SB.db('mission_runs').update(missionId, { status: 'review', progress: 100, result: resultText, completed_at: new Date().toISOString(), approval_status: 'draft' }).catch(() => {});
          // Return the result so the chat surface renders the video link.
          // A bare return left callers with `undefined` → "no output" message.
          return { content: resultText, agent: agentBp.name, agentId: agentBp.id, metadata: { type: 'video', model: videoResult.model || 'veo-2', url: videoResult.url } };
        }
      } catch (videoErr) {
        console.warn('[MissionRunner] Direct video generation failed:', videoErr.message, '— falling back to LLM');
      }
    }

    // 5b. Build a directive prompt from the mission title
    const hasMediaTools = agentBp?.config?.tools?.some(t => t.includes('generate-image') || t.includes('generate-video') || t.includes('generate-social'));
    const mediaInstruction = hasMediaTools
      ? '\n\nIMPORTANT: You MUST use your tools to create the actual media. Do NOT just describe what to create — actually call the tools. Create the deliverable, don\'t plan it.'
      : '';
    // Use full input text when available (title is truncated to 60 chars for display)
    const taskText = mission.metadata?.input || mission.title;
    const missionPrompt = 'Complete the following task thoroughly and provide the deliverable directly.\n\n' +
      'Task: ' + taskText + '\n' +
      (mission.priority ? 'Priority: ' + mission.priority + '\n' : '') +
      mediaInstruction +
      '\nProvide a detailed, actionable response. Do not ask clarifying questions — use your best judgment. Execute, don\'t advise.';

    // 6. Execute via Ship's Log
    let progressTimer = null;
    try {
      // Progress ticks
      progressTimer = setInterval(() => {
        const missions = State.get('missions') || [];
        const m = missions.find(t => t.id === missionId);
        if (m && m.status === 'running' && m.progress < 80) {
          const next = Math.min(m.progress + 15, 80);
          _updateLocalMission(missionId, { progress: next });
          SB.db('mission_runs').update(missionId, { progress: next }).catch(() => {});
        }
      }, 2000);

      // Check if agent has tools configured → use AgentExecutor
      // Also pull tools from mission metadata if agent config doesn't have them
      if (agentBp && (!agentBp.config?.tools?.length) && mission.metadata?.tools) {
        if (!agentBp.config) agentBp.config = {};
        agentBp.config.tools = mission.metadata.tools;
      }
      const _hasExplicitTools = agentBp && agentBp.config && agentBp.config.tools && agentBp.config.tools.length > 0;
      const _hasMcpTools = typeof McpBridge !== 'undefined' && ((State.get('mcp_connections') || []).some(c => c.status === 'connected'));
      const _hasTools = _hasExplicitTools || _hasMcpTools;
      let result;

      // Resolve approval mode from ShipBehaviors
      let _approvalMode = null;
      if (spaceshipId && typeof ShipBehaviors !== 'undefined') {
        _approvalMode = ShipBehaviors.getBehaviors(spaceshipId).approvalMode;
      }

      const _stepCallback = (step) => {
        const stepProgress = Math.min(10 + (step.index / (agentBp.config.maxSteps || 5)) * 70, 80);
        _updateLocalMission(missionId, { progress: Math.round(stepProgress) });
        SB.db('mission_runs').update(missionId, { progress: Math.round(stepProgress) }).catch(() => {});
      };

      // Captain with crew → dispatch orchestration loop
      const _execStart = Date.now();
      const _crewSlots = _ship && Object.keys(
        _ship.config?.slot_assignments || _ship.slots?.slot_assignments || _ship.slot_assignments || {}
      ).length;
      if (_isCaptainAgent(agentBp) && _crewSlots && typeof AgentExecutor !== 'undefined') {
        // Log a routing-style ship_log entry so the chat UI surfaces the captain's name
        if (typeof ShipLog !== 'undefined') {
          ShipLog.append(spaceshipId, {
            agentId: agentBp.id || null,
            role: 'system',
            content: Terminology.pick('', 'Captain ') + agentBp.name + ' is coordinating your request.',
            metadata: { type: 'routing', chosen_agent_id: agentBp.id, chosen_agent_name: agentBp.name, reasoning: Terminology.pick('Team lead', 'Captain dispatch') },
          }).catch(() => {});
        }
        const execResult = await runWithDispatch(agentBp, missionPrompt, _ship, {
          spaceshipId,
          approvalMode: _approvalMode,
          maxSteps: agentBp.config.maxSteps,
          onStep: _stepCallback,
          onDispatchProgress: opts && opts.onDispatchProgress,
          attachments: opts && opts.attachments,
        });
        result = {
          content: execResult.finalAnswer,
          agent: agentBp.name,
          agentId: agentBp.id,
          metadata: Object.assign({}, execResult.metadata, { steps: execResult.steps, dispatch_used: true }),
        };
      } else if (_hasTools && typeof AgentExecutor !== 'undefined') {
        const execResult = await AgentExecutor.execute(agentBp, missionPrompt, {
          tools: agentBp.config.tools,
          spaceshipId,
          approvalMode: _approvalMode,
          maxSteps: agentBp.config.maxSteps,
          onStep: _stepCallback,
        });
        result = {
          content: execResult.finalAnswer,
          agent: agentBp.name,
          agentId: agentBp.id,
          metadata: Object.assign({}, execResult.metadata, { steps: execResult.steps }),
        };
      } else {
        result = await ShipLog.execute(spaceshipId, agentBp, missionPrompt);
      }

      clearInterval(progressTimer);

      if (!result || !result.content) throw new Error('Empty response from agent');

      // 6. Transition to completed — log REAL model performance: measured
      // wall-clock and provider-reported tokens (the same field deductBudget
      // uses below). ModelIntel's model recommendations then learn from actual
      // runs instead of random noise; 0 tokens when the provider reported none.
      const now = new Date().toISOString();
      if (blueprintId && typeof ModelIntel !== 'undefined') {
        const speedMs = Date.now() - _execStart;
        const costTokens = result.metadata?.totalTokens || result.metadata?.tokens_used || 0;
        ModelIntel.log(blueprintId, modelUsed, { success: true, speedMs, costTokens });
      }
      const isChatRun = mission.metadata?.source === 'prompt_panel';
      const finalStatus = isChatRun ? 'completed' : 'review';
      const metadata = Object.assign({}, mission.metadata || {}, result.metadata || {}, { completed_at: now, model_used: modelUsed });
      const outcome = _deriveOutcome(mission, result.content);
      const update = {
        status: finalStatus,
        progress: 100,
        result: result.content,
        metadata,
        updated_at: now,
      };
      if (!isChatRun) update.approval_status = 'draft';
      if (isChatRun) update.completed_at = now;
      if (outcome) update.outcome = outcome;
      await SB.db('mission_runs').update(missionId, update);
      _updateLocalMission(missionId, {
        status: finalStatus, progress: 100, result: result.content, metadata,
        ...(isChatRun ? {} : { approval_status: 'draft' }),
        ...(outcome ? { outcome } : {}),
      });

      // Post-execution quality scoring using blueprint eval_criteria
      let qualityReview = null;
      if (typeof QualityGate !== 'undefined' && result.content) {
        const evalCriteria = agentBp?.config?.eval_criteria || agentBp?.eval_criteria;
        const criteria = Array.isArray(evalCriteria) && evalCriteria.length
          ? evalCriteria
          : ['relevance', 'quality', 'completeness'];
        try {
          qualityReview = await QualityGate.review(mission.title, result.content, { criteria });
          metadata.quality_score = qualityReview.score;
          metadata.quality_pass = qualityReview.pass;
          metadata.quality_feedback = qualityReview.feedback;
        } catch { /* non-critical */ }
      }

      // Deduct tokens from spaceship daily budget
      if (spaceshipId && typeof ShipBehaviors !== 'undefined') {
        const tokensUsed = result.metadata?.totalTokens || result.metadata?.tokens_used || 500;
        ShipBehaviors.deductBudget(spaceshipId, tokensUsed);
      }

      // Auto-learn from completed mission (memory updated on approval/rejection)
      if (typeof AgentMemory !== 'undefined' && agentBp && agentBp.id) {
        AgentMemory.learn(agentBp.id, { task: mission.title, content: result.content, metadata: result.metadata }, 'approved');
      }

      if (!isChatRun) {
        _notify(user.id, 'mission', 'Ready for Review', mission.title + ' — review and approve the results.');
      }

      return result;

    } catch (err) {
      if (progressTimer) clearInterval(progressTimer);
      console.error('[MissionRunner] Execution failed:', err.message);

      // Log failure to Model Intelligence
      if (blueprintId && typeof ModelIntel !== 'undefined') {
        ModelIntel.log(blueprintId, modelUsed, { success: false, speedMs: 0, costTokens: 0 });
      }

      // Transition to failed
      const now = new Date().toISOString();
      await SB.db('mission_runs').update(missionId, {
        status: 'failed',
        result: 'Error: ' + (err.message || 'Unknown failure'),
        updated_at: now,
      }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: 'Error: ' + (err.message || 'Unknown failure') });

      _notify(user.id, 'error', 'Mission Failed', mission.title + ': ' + (err.message || 'Unknown error'));

      return null;
    }
  }

  /* ── DAG detection + dispatch ── */
  // Soft cancel helper: re-reads mission_runs.status between
  // WorkflowEngine nodes. A 'cancelled' result short-circuits the DAG
  // loop. Failures (e.g. DB offline) return false so a flaky read never
  // silently kills a running mission — better to keep going than to
  // abort spuriously. State fallback catches the tests-and-dev-mode
  // case where SB isn't wired.
  async function _isCancelled(missionId) {
    try {
      const row = await SB.db('mission_runs').get(missionId);
      if (row && row.status === 'cancelled') return true;
    } catch { /* ignore */ }
    const missions = State.get('missions') || [];
    const local = missions.find(m => m.id === missionId);
    return !!(local && local.status === 'cancelled');
  }

  function _progressFromNodeResults(nodes, nodeResults) {
    const nonGate = nodes.filter(n => n.type !== 'approval_gate').length || 1;
    const done = Object.keys(nodeResults).filter(id => {
      const n = nodes.find(x => x.id === id);
      return n && n.type !== 'approval_gate';
    }).length;
    return 10 + Math.round((done / nonGate) * 70);
  }

  function _isDagMission(mission) {
    const snap = mission?.plan_snapshot;
    if (!snap || typeof snap !== 'object') return false;
    if (snap.shape === 'dag') return true;
    const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
    if (nodes.length <= 1) return false;
    // Any gate or persona_dispatch node means DAG regardless of shape hint.
    return nodes.some(n => n && (n.type === 'approval_gate' || n.type === 'persona_dispatch'));
  }

  /* True when run(mission.id) will actually dispatch something: a DAG
     mission runs through WorkflowEngine; a simple mission resolves an agent
     by id OR name. SSOT for the views' Run/Retry affordances — gating those
     on agent_id alone hid the controls from catalog-blueprint missions
     (agent_name only) and from DAG missions (neither id nor name). */
  function isRunnable(mission) {
    if (!mission) return false;
    if (_isDagMission(mission)) return true;
    return !!(mission.agent_id || mission.agent_name);
  }

  async function _runDag(mission, user, opts) {
    const missionId = mission.id;
    const snap = mission.plan_snapshot || {};
    const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
    const edges = Array.isArray(snap.edges) ? snap.edges : [];

    if (!nodes.length) {
      const msg = 'Plan snapshot missing nodes.';
      await SB.db('mission_runs').update(missionId, { status: 'failed', result: 'Error: ' + msg, updated_at: new Date().toISOString() }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: 'Error: ' + msg });
      _notify(user.id, 'error', 'Mission Failed', mission.title + ': ' + msg);
      return null;
    }

    try {
      await SB.db('mission_runs').update(missionId, { status: 'running', progress: 10, updated_at: new Date().toISOString() });
      _updateLocalMission(missionId, { status: 'running', progress: 10 });
    } catch (err) {
      console.warn('[MissionRunner] DAG status update failed:', err.message);
    }

    // WorkflowEngine expects `connections` — our schema uses `edges`.
    const workflow = { id: missionId, name: mission.title, nodes, connections: edges };
    const nodeResults = {};

    let result;
    try {
      result = await WorkflowEngine.execute(workflow, {
        skipSave: true,
        attachments: opts && opts.attachments,
        isCancelled: () => _isCancelled(missionId),
        onNodeComplete: (node, output) => {
          nodeResults[node.id] = output;
          // Rough progress: share the 10→80 band across non-gate nodes.
          const nonGate = nodes.filter(n => n.type !== 'approval_gate').length || 1;
          const done = Object.keys(nodeResults).filter(id => {
            const n = nodes.find(x => x.id === id);
            return n && n.type !== 'approval_gate';
          }).length;
          const pct = Math.min(10 + Math.round((done / nonGate) * 70), 80);
          _updateLocalMission(missionId, { progress: pct });
          SB.db('mission_runs').update(missionId, { progress: pct }).catch(() => {});
        },
      });
    } catch (err) {
      console.error('[MissionRunner] DAG execution failed:', err.message);
      const now = new Date().toISOString();
      await SB.db('mission_runs').update(missionId, { status: 'failed', result: 'Error: ' + (err.message || 'Unknown failure'), updated_at: now }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: 'Error: ' + (err.message || 'Unknown failure') });
      _notify(user.id, 'error', 'Mission Failed', mission.title + ': ' + (err.message || 'Unknown error'));
      return null;
    }

    return _finishDagRun(mission, user, result, nodeResults);
  }

  /* Persist the terminal/paused outcome of a DAG execution. Shared by the
     initial run (_runDag) and the post-approval resume (resumeDag), so both
     converge on one set of status transitions. */
  async function _finishDagRun(mission, user, result, nodeResults) {
    const missionId = mission.id;
    const snap = mission.plan_snapshot || {};
    const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
    const now = new Date().toISOString();

    // Charge the ship's daily budget for the real tokens this execution
    // consumed, regardless of outcome. The non-DAG path deducts only on
    // success; DAG runs (completed, failed, paused, cancelled) never reached a
    // deduction before, so any work they did went uncounted. resumeDag calls
    // this too, and each execution reports only the tokens its own nodes used,
    // so multi-step gated runs accumulate without double-counting.
    if (mission.spaceship_id && typeof ShipBehaviors !== 'undefined' && result.tokensUsed) {
      ShipBehaviors.deductBudget(mission.spaceship_id, result.tokensUsed);
    }

    if (result.status === 'cancelled') {
      // The UI already flipped status to 'cancelled' when the user clicked
      // Cancel. WorkflowEngine broke out of its loop on the next
      // isCancelled() check. Persist whatever nodes finished and stop —
      // don't overwrite the cancelled status or notify (the toast fired
      // at click time).
      await SB.db('mission_runs').update(missionId, {
        progress: Math.min(100, _progressFromNodeResults(nodes, nodeResults)),
        result: result.finalOutput || 'Cancelled.',
        node_results: nodeResults,
        metadata: Object.assign({}, mission.metadata || {}, { dag_status: 'cancelled', completed_at: now }),
        updated_at: now,
      }).catch(() => {});
      return result;
    }

    if (result.status === 'paused') {
      // Gate fired: pause at status='review' so the existing Missions review
      // UI takes over. node_results + branch_pruned are persisted so approval
      // can resume the DAG from the gate (MissionRunner.resumeDag), running
      // the downstream nodes. A terminal gate has no downstream, so approval
      // there just completes the run.
      await SB.db('mission_runs').update(missionId, {
        status: 'review',
        progress: 100,
        result: result.finalOutput || Terminology.pick('Awaiting your approval.', 'Awaiting captain approval.'),
        approval_status: 'draft',
        node_results: nodeResults,
        metadata: Object.assign({}, mission.metadata || {}, {
          dag_status: 'paused',
          paused_at: result.pausedAt,
          branch_pruned: result.resumePrune || [],
          completed_at: now,
        }),
        updated_at: now,
      }).catch(() => {});
      _updateLocalMission(missionId, {
        status: 'review',
        progress: 100,
        result: result.finalOutput || Terminology.pick('Awaiting your approval.', 'Awaiting captain approval.'),
        approval_status: 'draft',
      });
      _notify(user.id, 'mission', 'Ready for Review', mission.title + ' — review and approve the results.');
      return result;
    }

    if (result.status === 'failed') {
      await SB.db('mission_runs').update(missionId, {
        status: 'failed',
        result: result.finalOutput || 'Error: DAG node failed.',
        node_results: nodeResults,
        updated_at: now,
      }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: result.finalOutput || 'Error: DAG node failed.' });
      _notify(user.id, 'error', 'Mission Failed', mission.title + ': one or more steps failed');
      return result;
    }

    // Fully completed DAG. Two terminal states:
    //   - 'completed' for chat-sourced ephemeral runs (user already
    //     saw the answer in the chat monitor — review approval would be
    //     redundant and noisy in the Missions view).
    //   - 'review' for everything else, so the user still signs off on
    //     templated mission output before it's marked complete.
    const isChatRun = mission.metadata?.source === 'prompt_panel';
    const finalStatus = isChatRun ? 'completed' : 'review';
    const dagOutcome = _deriveOutcome(mission, result.finalOutput || '');
    const dagUpdate = {
      status: finalStatus,
      progress: 100,
      result: result.finalOutput || '',
      node_results: nodeResults,
      metadata: Object.assign({}, mission.metadata || {}, { dag_status: 'completed', completed_at: now }),
      updated_at: now,
    };
    if (!isChatRun) dagUpdate.approval_status = 'draft';
    if (isChatRun) dagUpdate.completed_at = now;
    if (dagOutcome) dagUpdate.outcome = dagOutcome;
    await SB.db('mission_runs').update(missionId, dagUpdate).catch(() => {});
    _updateLocalMission(missionId, Object.assign({
      status: finalStatus,
      progress: 100,
      result: result.finalOutput || '',
    }, isChatRun ? {} : { approval_status: 'draft' }, dagOutcome ? { outcome: dagOutcome } : {}));
    if (!isChatRun) {
      _notify(user.id, 'mission', 'Ready for Review', mission.title + ' — review and approve the results.');
    }
    return result;
  }

  /* Resume a DAG that paused at an approval gate, after the user approves it.
     Seeds the persisted node_results so the gate and all prior work are reused
     (the engine skips already-done nodes), then runs the post-gate nodes. The
     resume may pause again at a later gate, complete, or fail — _finishDagRun
     handles each. Reject does NOT come here; it terminates the run. */
  async function resumeDag(missionId) {
    if (!missionId) return null;
    const user = State.get('user');
    if (!user) return null;

    let mission;
    try { mission = await SB.db('mission_runs').get(missionId); } catch { return null; }
    if (!mission) return null;
    // Only a gate still waiting in review is resumable. Anything else is a
    // no-op, so a stray or second approval can't re-run a cancelled,
    // completed or failed mission, or one that already resumed.
    if (mission.status !== 'review') return null;
    if (!mission.metadata || mission.metadata.dag_status !== 'paused') return null;

    const snap = mission.plan_snapshot || {};
    const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
    const edges = Array.isArray(snap.edges) ? snap.edges : [];
    if (!nodes.length) return null;

    const prior = (mission.node_results && typeof mission.node_results === 'object') ? mission.node_results : {};
    const prunedSeed = Array.isArray(mission.metadata.branch_pruned) ? mission.metadata.branch_pruned : [];

    try {
      await SB.db('mission_runs').update(missionId, { status: 'running', updated_at: new Date().toISOString() });
      _updateLocalMission(missionId, { status: 'running' });
    } catch (err) {
      console.warn('[MissionRunner] DAG resume status update failed:', err.message);
    }

    const workflow = { id: missionId, name: mission.title, nodes, connections: edges };
    const nodeResults = Object.assign({}, prior); // seed for persistence + progress
    let result;
    try {
      result = await WorkflowEngine.execute(workflow, {
        skipSave: true,
        priorResults: prior,
        prunedSeed,
        isCancelled: () => _isCancelled(missionId),
        onNodeComplete: (node, output) => {
          nodeResults[node.id] = output;
          const nonGate = nodes.filter(n => n.type !== 'approval_gate').length || 1;
          const done = Object.keys(nodeResults).filter(id => {
            const n = nodes.find(x => x.id === id);
            return n && n.type !== 'approval_gate';
          }).length;
          const pct = Math.min(10 + Math.round((done / nonGate) * 70), 80);
          _updateLocalMission(missionId, { progress: pct });
          SB.db('mission_runs').update(missionId, { progress: pct }).catch(() => {});
        },
      });
    } catch (err) {
      console.error('[MissionRunner] DAG resume failed:', err.message);
      const now = new Date().toISOString();
      await SB.db('mission_runs').update(missionId, { status: 'failed', result: 'Error: ' + (err.message || 'Unknown failure'), updated_at: now }).catch(() => {});
      _updateLocalMission(missionId, { status: 'failed', result: 'Error: ' + (err.message || 'Unknown failure') });
      _notify(user.id, 'error', 'Mission Failed', mission.title + ': ' + (err.message || 'Unknown error'));
      return null;
    }

    return _finishDagRun(mission, user, result, nodeResults);
  }

  /* ── Update local State for immediate UI refresh ── */
  function _updateLocalMission(missionId, updates) {
    const missions = State.get('missions') || [];
    const idx = missions.findIndex(t => t.id === missionId);
    if (idx !== -1) {
      Object.assign(missions[idx], updates);
      State.set('missions', [...missions]);
    }
  }

  /* ── Create a notification entry ── */
  async function _notify(userId, type, title, body) {
    try {
      await SB.db('notifications').create({ user_id: userId, type, title, body });
    } catch { /* non-critical */ }

    if (typeof Notify !== 'undefined') {
      Notify.send({ title, message: body, type: type === 'error' ? 'error' : 'success' });
    }
  }

  /* ── Derive a structured outcome from the mission's final output ──
     Every mission should log what it actually produced ("2 drafts landed"),
     not just "completed: true". The mission's plan_snapshot.outcome_spec
     declares what kind of outcome is expected; this helper parses the
     resultText against that spec and returns the structured outcome row
     we persist into `tasks.outcome`. Returns null when nothing usable —
     e.g. non-DAG missions without an outcome_spec, or result text that
     doesn't match the expected shape. That's fine; outcome is an
     additive column and the UI handles null gracefully. */
  function _deriveOutcome(mission, resultText) {
    if (!mission || !resultText) return null;
    const snap = mission.plan_snapshot;
    const kind = snap && snap.outcome_spec && snap.outcome_spec.kind;
    if (!kind) return null;

    // Parse resultText as JSON (tolerant of markdown fences the agent
    // sometimes wraps the output in)
    let raw = String(resultText).trim();
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    let parsed;
    try { parsed = JSON.parse(match[0]); } catch { return null; }

    if (kind === 'drafts_reviewed') {
      const drafted = Array.isArray(parsed.drafted) ? parsed.drafted : [];
      const skipped = Array.isArray(parsed.skipped) ? parsed.skipped : [];
      const scanned = typeof parsed.threads_scanned === 'number'
        ? parsed.threads_scanned
        : drafted.length + skipped.length;
      if (!drafted.length && !skipped.length && !scanned) return null;
      return {
        kind,
        count: drafted.length,
        scanned,
        items: drafted.map(d => ({
          type: 'gmail_draft',
          id: d.draft_id || d.thread_id || null,
          thread_id: d.thread_id || null,
          subject: d.subject || null,
          from: d.from || null,
        })),
        summary: drafted.length === 0
          ? `Scanned ${scanned} threads — no drafts needed.`
          : `Drafted ${drafted.length} repl${drafted.length === 1 ? 'y' : 'ies'} from ${scanned} threads.`,
      };
    }

    // Unknown kind — stash the parsed JSON in items so no signal is lost
    return { kind, items: [parsed], summary: null };
  }

  /* ═══════════════════════════════════════════════════════════════════
     CAPTAIN DISPATCH PROTOCOL
     Captain LLM response may contain:
       [DISPATCH: <role>] <sub-prompt for that crew member>
     MissionRunner intercepts, runs the slot agent, feeds back:
       [CREW REPORT: <role>]
       <crew agent's answer>
     Captain then synthesizes. Up to MAX_DISPATCH_ROUNDS iterations.
  ═══════════════════════════════════════════════════════════════════ */

  const MAX_DISPATCH_ROUNDS = 3;

  /* Appended to every crew sub-prompt. Crew agents are often personas
     reskinned over a narrowly-scoped umbrella (e.g. a read-only Workspace or
     GitHub agent), so a bare drafting/advice sub-prompt made them refuse with
     "I'm a read-only agent" instead of just answering. This nudges them to do
     the work in-role and only report an inability when a real tool/data gap
     blocks them — surfaced on Galley + Enterprise during the 5-class test. */
  const _CREW_DISPATCH_GUIDANCE =
    '\n\n---\n' +
    'Complete this request directly when you can do it from your own knowledge, ' +
    'expertise, and reasoning — drafting, writing, advice, analysis, planning. ' +
    'Only report that you cannot when it specifically requires a tool or ' +
    'live/private data you do not have access to, and then say exactly what you ' +
    'would need. Do not refuse a task you can reasonably do in your role.';

  // A brief shown on a member's card (ship_log metadata is not capped like content).
  const _BRIEF_CAP = 2000;

  /* Parse all [DISPATCH: slot] sub-prompt pairs from a captain response. */
  function _extractDispatches(text) {
    const results = [];
    // Each dispatch runs until the next [DISPATCH: or end-of-string.
    const re = /\[DISPATCH:\s*([^\]]+)\]\s*([\s\S]*?)(?=\[DISPATCH:|$)/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const slot = m[1].trim().toLowerCase();
      const subPrompt = m[2].trim();
      if (slot && subPrompt) results.push({ slot, subPrompt });
    }
    return results;
  }

  /* Remove [DISPATCH: slot] sub-prompt blocks from a captain response.
     Safety net for the final synthesis round: if the captain emits a dispatch
     there (ignoring the "do not dispatch" instruction), the loop exits on the
     round cap and would otherwise return the raw protocol token to the user.
     A no-op on an already-synthesized answer (no tokens to strip). */
  function _stripDispatches(text) {
    if (!text || typeof text !== 'string') return text;
    return text.replace(/\[DISPATCH:\s*[^\]]+\][\s\S]*?(?=\[DISPATCH:|$)/gi, '').trim();
  }

  /* Find the crew agent filling a given slot name/role on a ship.
     Resolution order:
       1. role_type match within slotted agents
       2. name substring match within slotted agents
       3. direct slot-key lookup
       4. capability-based fallback: any activated agent whose tools match
          the role — lets captains dispatch to wired umbrella agents even when
          they're not explicitly in the ship's slot_assignments. */
  function _resolveSlotAgent(ship, slotName, agents) {
    if (!ship || !slotName || !agents) return null;
    const name = slotName.toLowerCase();
    const assignments = ship.config?.slot_assignments || ship.slots?.slot_assignments || ship.slot_assignments || {};

    for (const agentId of Object.values(assignments)) {
      const agent = agents.find(a => a.id === agentId);
      if (!agent) continue;
      const role = (agent.config?.role_type || agent.config?.role || agent.config?.agentRole || '').toLowerCase();
      if (role === name) return agent;
    }

    for (const agentId of Object.values(assignments)) {
      const agent = agents.find(a => a.id === agentId);
      if (!agent) continue;
      if ((agent.name || '').toLowerCase().includes(name)) return agent;
    }

    const directId = assignments[slotName] || assignments[name];
    if (directId) return agents.find(a => a.id === directId) || null;

    return _resolveByCapability(name, agents);
  }

  // Role → required capability_tags lives in `public.roles.required_capability_tags`
  // and is read through the `Roles` lib module. Adjust the data in the
  // role-seed migration (latest: 20260515034139); this file never
  // hardcodes the mapping anymore.

  // Legacy fallback. Used when an activated agent's catalog blueprint
  // can't be resolved (custom builds, missing blueprint_id, or the
  // blueprint exists but predates the capability_tags migration).
  // Removed once the soak confirms tag coverage is sufficient.
  const _ROLE_TOOL_HINTS = {
    communications: ['gmail', 'calendar', 'drive', 'outlook', 'sharepoint', 'microsoft', 'slack', 'email'],
    sales:          ['hubspot', 'salesforce', 'crm', 'deal'],
    engineering:    ['github', 'linear', 'jira', 'code', 'deploy'],
    analytics:      ['amplitude', 'bigquery', 'analytics'],
    marketing:      ['hubspot', 'mailchimp', 'klaviyo', 'campaign'],
    finance:        ['stripe', 'billing', 'invoice'],
    product:        ['notion', 'roadmap', 'feature'],
    research:       ['browser', 'web-search', 'search'],
    people:         ['slack', 'hr', 'recruit'],
  };

  // Resolve the capability_tags for an agent at dispatch time. Reads
  // (in order): top-level `capability_tags`, `config.capability_tags`,
  // catalog blueprint via `blueprint_id` or `id`. Returns an empty
  // array when nothing matches — caller falls back to substring
  // matching.
  function _getAgentCapabilityTags(agent) {
    if (!agent) return [];
    if (Array.isArray(agent.capability_tags) && agent.capability_tags.length) {
      return agent.capability_tags;
    }
    const cfgTags = agent.config?.capability_tags;
    if (Array.isArray(cfgTags) && cfgTags.length) return cfgTags;
    if (typeof Blueprints !== 'undefined' && Blueprints.isReady?.()) {
      const ids = [agent.blueprint_id, agent.id].filter(Boolean);
      for (const id of ids) {
        const bp = Blueprints.getAgent(id);
        if (bp && Array.isArray(bp.capability_tags) && bp.capability_tags.length) {
          return bp.capability_tags;
        }
      }
    }
    return [];
  }

  // Find an activated agent whose capability_tags match a role.
  // Falls back to substring-matching tool IDs against _ROLE_TOOL_HINTS
  // when no tagged agent is found (e.g. custom builds without a
  // catalog blueprint). Skips captains and tool-less stubs.
  //
  // Within a tag match, prefers kind='capability' (umbrella) over
  // kind='character' (persona overlay). When both are activated, the
  // umbrella is the canonical dispatch target — characters are only
  // surfaced as crew when they're explicitly slotted on the ship.
  function _resolveByCapability(roleName, agents) {
    if (!agents || !agents.length) return null;
    const requiredTags = (typeof Roles !== 'undefined') ? Roles.getRequiredTags(roleName) : [];
    if (Array.isArray(requiredTags) && requiredTags.length) {
      const tagMatches = [];
      for (const agent of agents) {
        if (_isCaptainAgent(agent)) continue;
        const tools = agent.config?.tools;
        if (!Array.isArray(tools) || !tools.length) continue;
        const tags = _getAgentCapabilityTags(agent);
        if (!tags.length) continue;
        if (tags.some(t => requiredTags.includes(t))) tagMatches.push(agent);
      }
      if (tagMatches.length) {
        const capability = tagMatches.find(a => _agentKind(a) === 'capability');
        return capability || tagMatches[0];
      }
    }
    const hints = _ROLE_TOOL_HINTS[roleName];
    if (!hints) return null;
    for (const agent of agents) {
      if (_isCaptainAgent(agent)) continue;
      const tools = agent.config?.tools;
      if (!Array.isArray(tools) || !tools.length) continue;
      const toolStr = tools.join(' ').toLowerCase();
      if (hints.some(h => toolStr.includes(h))) return agent;
    }
    return null;
  }

  // Resolve the kind discriminator for an agent at dispatch time.
  // Reads (in order): top-level `kind`, `config.kind`, catalog
  // blueprint via `blueprint_id` or `id`. Returns null when nothing
  // matches — caller treats unknown-kind as character for ranking.
  function _agentKind(agent) {
    if (!agent) return null;
    if (agent.kind) return agent.kind;
    if (agent.config?.kind) return agent.config.kind;
    if (typeof Blueprints !== 'undefined' && Blueprints.isReady?.()) {
      const ids = [agent.blueprint_id, agent.id].filter(Boolean);
      for (const id of ids) {
        const bp = Blueprints.getAgent(id);
        if (bp?.kind) return bp.kind;
      }
    }
    return null;
  }

  /* True when an agent blueprint is the captain/orchestrator of its ship. */
  function _isCaptainAgent(agentBp) {
    if (!agentBp) return false;
    const cfg = agentBp.config || {};
    if (cfg.is_captain) return true;
    const role = (cfg.role_type || cfg.role || cfg.agentRole || '').toLowerCase();
    return role === 'captain' || role === 'commander' || role === 'admiral';
  }

  /* Build the crew manifest block injected into the captain's context. */
  function _buildCrewManifest(ship, crewAgents) {
    if (!crewAgents || !crewAgents.length) return '';
    const lines = [
      'Your crew (dispatch using the role name in lowercase):',
    ];
    for (const agent of crewAgents) {
      const rawRole = agent.config?.role_type || agent.config?.role || agent.config?.agentRole || 'Specialist';
      const role = rawRole.toLowerCase();
      // Default cap to the role itself, not the literal word "Specialist".
      // When every crew line ended in "— Specialist", the LLM treated
      // "specialist" as the canonical dispatch role and emitted
      // [DISPATCH: specialist] regardless of the bracket prefix —
      // _resolveSlotAgent then rejected it as "No agent assigned to slot
      // 'specialist'." Mirroring the role keeps the bracket prefix as
      // the dominant dispatch signal in the prompt.
      const cap = agent.config?.system_prompt
        ? agent.config.system_prompt.substring(0, 100).replace(/\n/g, ' ') + '…'
        : (agent.description || rawRole);
      lines.push('  [' + role + '] ' + agent.name + ' — ' + cap);
    }
    return lines.join('\n');
  }

  /* Categorize a thrown dispatch error so the [CREW REPORT] can carry an
     actionable label the captain knows how to surface. Pre-fix the catch
     block surfaced the raw thrown message verbatim ("Error: AI call
     failed: 503 - Service Unavailable") and the captain's prompt had no
     guidance — Han Solo synthesized provider 503s as "R2 was silent" on
     the 2026-05-07 Falcon dispatch session. Mirrors the categories
     already detected in agent-executor's _isRetryableError, expanded for
     the auth + bad-request bands the user surfaces benefit from naming
     distinctly. */
  function _categorizeDispatchError(err) {
    const msg = String((err && err.message) || err || '');
    if (/\b(503|429)\b|overload|unavailable|high.?demand|rate.?limit|capacity/i.test(msg)) {
      return {
        category: 'PROVIDER_OVERLOADED',
        hint: 'The LLM provider was at capacity. This is transient — retry in 30 seconds.',
      };
    }
    if (/\b(401|403|402)\b|unauthorized|forbidden|invalid.?api.?key|billing|payment.?required|insufficient.?credit/i.test(msg)) {
      return {
        category: 'PROVIDER_AUTH_FAILED',
        hint: 'The LLM provider rejected credentials or billing. The user should check Settings → Wallet or model access.',
      };
    }
    if (/\b400\b|invalid.?request|invalid.?argument|function.?declarations|TYPE_STRING|only.?allowed.?for/i.test(msg)) {
      return {
        category: 'PROVIDER_BAD_REQUEST',
        hint: 'The LLM rejected the schema or prompt. This is a NICE-side bug — surface the underlying message verbatim.',
      };
    }
    return {
      category: 'INTERNAL_ERROR',
      hint: 'Something went wrong inside NICE. Surface the underlying message verbatim.',
    };
  }

  /* Prepend dispatch protocol + crew manifest to the captain's system_prompt. */
  function _injectCaptainContext(captainBp, ship, crewAgents) {
    const manifest = _buildCrewManifest(ship, crewAgents);
    if (!manifest) return captainBp;

    const protocol =
      'DISPATCH PROTOCOL\n' +
      'Answer the user directly yourself whenever you can. Writing, drafting, ' +
      'summarizing, planning, brainstorming, advice, and general reasoning need ' +
      'no dispatch — most requests are like this, so just respond in your own ' +
      'voice.\n' +
      'Dispatch to a crew member ONLY when the task genuinely needs their ' +
      'specialized tools or live/private data — searching email, reading the ' +
      'repo, querying the CRM, fetching a file, sending a message. Do not ' +
      'dispatch work you can do yourself, and do not dispatch just to route a ' +
      'request by topic:\n' +
      '  [DISPATCH: <role>] <sub-prompt for that crew member>\n' +
      'You may dispatch to multiple crew members in a single response.\n' +
      'If no crew member has a real tool for the request, answer it yourself ' +
      'from your own role and knowledge — never dispatch just to collect ' +
      '"I can\'t" reports and relay them back as the answer.\n' +
      'Wait for crew reports, then synthesize them into one clear final answer.\n' +
      'Never include [DISPATCH:] tokens in your synthesized final answer.\n\n' +
      'CREW ERROR REPORTS\n' +
      'If a [CREW REPORT] starts with [ERROR_CATEGORY: <name>], the crew member could NOT complete the dispatch.\n' +
      'Never claim a crew member was "silent", "didn\'t respond", or "had no data" when an ERROR_CATEGORY is present — name the actual category.\n' +
      '  PROVIDER_OVERLOADED — tell the user the LLM provider is overloaded right now and to retry shortly. Do not invent an answer.\n' +
      '  PROVIDER_AUTH_FAILED — tell the user the provider rejected credentials/billing; suggest checking Settings → Wallet.\n' +
      '  PROVIDER_BAD_REQUEST — apologize and surface the underlying error message verbatim; flag it as a NICE-side issue.\n' +
      '  INTERNAL_ERROR — surface the underlying message verbatim.\n' +
      'If EVERY crew report you received is an ERROR_CATEGORY, do not synthesize a fake answer — surface the errors to the user directly.\n\n' +
      manifest;

    const existing = captainBp.config?.system_prompt || '';
    return {
      ...captainBp,
      config: {
        ...captainBp.config,
        system_prompt: protocol + (existing ? '\n\n---\n\n' + existing : ''),
      },
    };
  }

  /* ── Captain dispatch orchestration loop ──
     Runs the captain, intercepts dispatch tokens, runs crew agents in
     parallel, injects [CREW REPORT] blocks, then re-runs the captain
     for synthesis. Repeats up to MAX_DISPATCH_ROUNDS times.

     Returns the same shape as AgentExecutor.execute(). */
  async function runWithDispatch(captainBp, userPrompt, ship, opts) {
    opts = opts || {};
    // Merge user-created agents (State.agents) with activated catalog agents
    // (State.activated-agents). Slot assignments may point to catalog IDs like
    // 'bp-agent-google-workspace' which only exist in the activated-agents list.
    const userAgents = State.get('agents') || [];
    const catalogAgents = State.get('activated-agents') || [];
    const agentMap = new Map();
    userAgents.forEach(a => agentMap.set(a.id, a));
    catalogAgents.forEach(a => { if (!agentMap.has(a.id)) agentMap.set(a.id, a); });
    const agents = [...agentMap.values()];
    const assignments = ship?.config?.slot_assignments || ship?.slots?.slot_assignments || ship?.slot_assignments || {};

    const slottedIds = new Set(Object.values(assignments));
    const crewAgents = Object.values(assignments)
      .map(id => agents.find(a => a.id === id))
      .filter(Boolean)
      .filter(a => !_isCaptainAgent(a));

    // Augment with any activated wired agents that aren't explicitly slotted.
    // When a ship's crew_overrides only has character stubs (tools: []), the
    // captain's manifest would otherwise list no wired agents and would never
    // know to issue [DISPATCH: communications] etc.
    const _allRoleSlugs = (typeof Roles !== 'undefined') ? Roles.list().map(r => r.slug) : [];
    for (const role of _allRoleSlugs) {
      const capable = _resolveByCapability(role, agents);
      if (capable && !slottedIds.has(capable.id) && !crewAgents.find(a => a.id === capable.id)) {
        crewAgents.push(capable);
      }
    }

    const captainWithCtx = _injectCaptainContext(captainBp, ship, crewAgents);

    let crewContext = '';
    let lastResult = null;

    const _progress = opts.onDispatchProgress;

    for (let round = 0; round < MAX_DISPATCH_ROUNDS; round++) {
      const isSynthesis = round > 0;
      if (_progress) {
        _progress({ phase: isSynthesis ? 'synthesizing' : 'coordinating',
                    label: isSynthesis ? 'Synthesizing…' : captainBp.name + ' is coordinating…' });
      }

      const prompt = round === 0
        ? userPrompt
        : userPrompt +
          '\n\n---\nCrew reports received:\n' + crewContext +
          '\n\nSynthesize the crew reports above into a single final answer for the user. ' +
          'Do not include [DISPATCH:] tokens.';

      const execResult = await AgentExecutor.execute(captainWithCtx, prompt, {
        tools: captainBp.config?.tools || [],
        spaceshipId: opts.spaceshipId,
        // The first round hands out the work; later rounds sum up the
        // reports. The team cards read this to show one exchange per request.
        logMeta: { lead_round: isSynthesis ? 'summary' : 'handoff', ...(round === MAX_DISPATCH_ROUNDS - 1 ? { last_round: true } : {}) },
        approvalMode: opts.approvalMode,
        maxSteps: opts.maxSteps || captainBp.config?.maxSteps || 5,
        onStep: opts.onStep,
        // Only the first round carries the user's attachments (round = userPrompt);
        // synthesis rounds operate on crew reports, so no media is re-sent.
        attachments: round === 0 ? (opts && opts.attachments) : undefined,
      });
      lastResult = execResult;

      const dispatches = _extractDispatches(execResult.finalAnswer || '');
      if (!dispatches.length) break;

      // Signal which crew slots are about to be queried (may be multiple)
      if (_progress) {
        const slotNames = dispatches.map(d => {
          const a = _resolveSlotAgent(ship, d.slot, agents);
          return a ? a.name : d.slot;
        });
        _progress({ phase: 'querying', label: 'Querying ' + slotNames.join(', ') + '…' });
      }

      const reports = await Promise.all(dispatches.map(async ({ slot, subPrompt }) => {
        const crewAgent = _resolveSlotAgent(ship, slot, agents);
        if (!crewAgent) {
          return '[CREW REPORT: ' + slot + ']\nNo agent assigned to slot "' + slot + '".';
        }

        // Resolve crew agent → catalog blueprint with the same id-then-name
        // fallback ladder used at the outer-agent layer (mission-runner.run
        // around line 88-103). Slot characters created by ship-setup-wizard
        // carry synthetic blueprint_ids ('n1'..'n12' from the catalog ship
        // crew defs) that don't resolve via Blueprints.getAgent. Without the
        // name fallback the resolver returns the State stub, which has no
        // llm_engine and inherits the global default 'gemini-2.5-flash' —
        // every Gemini 503 surfaces as "R2 silent" because the wired catalog
        // R2-D2 (claude-sonnet-4-6 + 23 GitHub tools) was never picked up.
        let crewBp = null;
        if (typeof Blueprints !== 'undefined' && Blueprints.isReady()) {
          if (crewAgent.blueprint_id) {
            crewBp = Blueprints.getAgent(crewAgent.blueprint_id) || null;
          }
          if (!crewBp && crewAgent.name) {
            const needle = crewAgent.name.toLowerCase();
            crewBp = Blueprints.listAgents().find(a => a.name && a.name.toLowerCase() === needle) || null;
          }
        }
        crewBp = _keepChosenModel(crewBp, crewAgent);
        if (!crewBp) crewBp = crewAgent;

        try {
          const crewResult = await AgentExecutor.execute(crewBp, subPrompt + _CREW_DISPATCH_GUIDANCE, {
            tools: crewBp.config?.tools,
            spaceshipId: opts.spaceshipId,
            // Who asked: the lead, with the brief alone (no dispatch guidance).
            logMeta: { asked_by: captainBp.id || null, asked_by_name: captainBp.name || null, brief: String(subPrompt).slice(0, _BRIEF_CAP) },
            approvalMode: opts.approvalMode,
            maxSteps: (crewBp.config?.maxSteps || 5),
          });
          // Defensive stringify — finalAnswer SHOULD always be a string per
          // AgentExecutor contract, but if anything upstream regresses, the
          // implicit string-coercion of an object produces '[object Object]'
          // verbatim in the captain's context (seen 2026-05-08, M365 path).
          let answer = crewResult.finalAnswer;
          if (answer != null && typeof answer !== 'string') {
            console.warn('[MissionRunner] crewResult.finalAnswer is not a string for slot "' + slot + '" — coercing instead of letting it surface as [object Object]. Type:', typeof answer);
            try { answer = JSON.stringify(answer, null, 2); }
            catch { answer = String(answer); }
          }
          return '[CREW REPORT: ' + slot + ']\n' + (answer || 'No response.');
        } catch (err) {
          // Categorize so the captain's prompt-side guidance can surface
          // the right user-visible message (transient overload vs. auth
          // failure vs. NICE-side bug) instead of synthesizing around a
          // bare "Error:" string. See _categorizeDispatchError for the
          // category vocabulary and DISPATCH PROTOCOL prompt for the
          // captain's response template.
          const { category, hint } = _categorizeDispatchError(err);
          const detail = (err && err.message) || (typeof err === 'string' ? err : 'Unknown error');
          const lines = ['[CREW REPORT: ' + slot + ']', '[ERROR_CATEGORY: ' + category + ']'];
          if (hint) lines.push(hint);
          lines.push('Underlying error: ' + detail);
          return lines.join('\n');
        }
      }));

      crewContext += (crewContext ? '\n\n' : '') + reports.join('\n\n');
    }

    // The captain can emit a [DISPATCH:] on the final round; the loop has no
    // round left to absorb it, so strip the raw token before it reaches the
    // user. No-op when the answer was synthesized cleanly.
    if (lastResult && typeof lastResult.finalAnswer === 'string') {
      const cleaned = _stripDispatches(lastResult.finalAnswer);
      if (cleaned !== lastResult.finalAnswer) {
        lastResult = {
          ...lastResult,
          finalAnswer: cleaned || 'The ' + Terminology.label('crew', { lowercase: true }) + ' completed their tasks, but the ' + Terminology.label('captain', { lowercase: true }) + ' did not return a final summary.',
        };
      }
    }
    return lastResult;
  }

  /* Persist a Mission template + enqueue a Run from a ready-made plan. The SSOT
     for "turn a plan into a runnable Run" — the Mission Composer and the ship
     Workflow runner both call this so the create/enqueue/State-mirror logic
     lives in one place. Does NOT dispatch; callers fire MissionRunner.run(runId)
     so they control when execution starts. `spec`:
       { title, plan, spaceshipId, shape?, description?, schedule?,
         outcomeSpec?, toolsRequired?, priority? }
     Returns { missionId, runId }. */
  async function createRun(spec) {
    spec = spec || {};
    const user = State.get('user');
    if (!user?.id) throw new Error('Sign in to start a mission.');
    if (!spec.spaceshipId) throw new Error(`Missions always belong to ${Terminology.article('spaceship')} ${Terminology.label('spaceship', { lowercase: true })}.`);
    const shape = spec.shape || 'simple';
    const plan = spec.plan || {};

    const missionRow = await SB.db('missions').create({
      user_id: user.id,
      title: spec.title,
      description: spec.description || null,
      shape,
      spaceship_id: spec.spaceshipId,
      plan,
      schedule: spec.schedule || null,
      outcome_spec: spec.outcomeSpec || null,
      tools_required: spec.toolsRequired || [],
      state: 'active',
    });
    if (!missionRow?.id) throw new Error('Failed to persist mission template.');

    // Freeze the plan on the run; embed `shape` so _isDagMission can route
    // through WorkflowEngine without re-reading the missions row.
    const snapshot = Object.assign({ shape }, plan);
    const taskRow = await SB.db('mission_runs').create({
      user_id: user.id,
      spaceship_id: spec.spaceshipId,
      title: spec.title,
      status: 'queued',
      priority: spec.priority || 'medium',
      progress: 0,
      mission_id: missionRow.id,
      plan_snapshot: snapshot,
    });

    // Mirror into State so the Missions tab sees the new row without a refetch.
    const missions = State.get('missions') || [];
    missions.unshift(taskRow);
    State.set('missions', missions);

    return { missionId: missionRow.id, runId: taskRow?.id || null };
  }

  /* Create or update a PERSISTENT scheduled Mission, with NO immediate Run.
     The pg_cron `tick_mission_schedules` job fires queued Runs from it
     server-side on the cron — see CLAUDE.md → Mission Ontology → Schedule.
     Distinct from createRun, which enqueues one Run now. `spec`:
       { missionId?, title, plan, spaceshipId,
         schedule: { cron, tz, enabled }, description? }
     With `missionId` it updates that row; without, it inserts one. The plan
     embeds shape:'dag' so the cron-created run routes through WorkflowEngine.
     Returns the mission id. */
  async function upsertScheduledMission(spec) {
    spec = spec || {};
    const user = State.get('user');
    if (!user?.id) throw new Error('Sign in to schedule a mission.');
    if (!spec.spaceshipId) throw new Error(`Missions always belong to ${Terminology.article('spaceship')} ${Terminology.label('spaceship', { lowercase: true })}.`);
    if (!spec.schedule || !spec.schedule.cron) throw new Error('A schedule needs a cron expression.');
    // Pro-only: unattended scheduled execution is a NICE Pro perk. Block
    // creating or enabling an ACTIVE schedule for non-Pro users; allow
    // enabled:false through so a downgraded user can still pause or clean up an
    // existing one. The pg_cron tick (tick_mission_schedules) is the
    // server-side authority — this is the client backstop, mirroring the
    // active-spaceship cap in blueprints.activateShip. UI entry points
    // pre-check and show the upgrade prompt; this enforces it.
    const willBeActive = spec.schedule.enabled !== false;
    if (willBeActive && typeof Subscription !== 'undefined' && Subscription.isPro && !Subscription.isPro()) {
      throw new Error(`NICE Pro is required to run missions on a schedule. Upgrade to automate your ${Terminology.label('spaceship', { plural: true, lowercase: true })}.`);
    }
    // Scheduled runs execute on NICE's servers (mission-executor), which
    // can't reach keys kept on the user's computer. The executor refuses
    // such a step too; this says so before anything is saved.
    const ownKeyAgents = willBeActive ? _ownKeyAgentNames(spec.plan) : [];
    if (ownKeyAgents.length) {
      throw new Error(`Scheduled runs happen on La Forge's servers, which can't use your own API keys. Switch ${_listNames(ownKeyAgents)} to a La Forge model to schedule this.`);
    }
    const row = {
      title: spec.title,
      description: spec.description || null,
      shape: 'dag',
      spaceship_id: spec.spaceshipId,
      plan: spec.plan || {},
      schedule: spec.schedule,
      state: 'active',
    };
    if (spec.missionId) {
      await SB.db('missions').update(spec.missionId, row);
      return spec.missionId;
    }
    const created = await SB.db('missions').create(Object.assign({ user_id: user.id }, row));
    if (!created?.id) throw new Error('Failed to persist scheduled mission.');
    return created.id;
  }

  /* The catalog blueprint resolved for a user's agent runs on the catalog's
     model, except where the user picked the agent's model themselves: a
     model on their own key ('byo:…'), which must not turn into a NICE model
     (another provider, billed to a NICE pool) on the way, or any model they
     chose on a team card (config.model_chosen). The pick replaces the
     catalog's llm_engine and any model_profile.preferred, which LLMConfig
     would otherwise put first. */
  function _keepChosenModel(bp, agent) {
    if (!bp || !agent) return bp;
    const cfg = agent.config || {};
    const own = cfg.llm_engine || agent.llm_engine;
    if (typeof own !== 'string' || !own) return bp;
    if (!own.startsWith('byo:') && !cfg.model_chosen) return bp;
    const bpCfg = bp.config || {};
    const profile = bpCfg.model_profile;
    if (bpCfg.llm_engine === own && !(profile && profile.preferred)) return bp;
    const next = { ...bpCfg, llm_engine: own };
    if (profile && profile.preferred) {
      const { preferred, ...rest } = profile;
      if (Object.keys(rest).length) next.model_profile = rest; else delete next.model_profile;
    }
    return { ...bp, config: next };
  }

  /* Names of the agents in a plan's agent steps whose model is on the
     user's own key ('byo:…'). Agents not loaded here are left to the
     executor's own check. */
  function _ownKeyAgentNames(plan) {
    const nodes = (plan && Array.isArray(plan.nodes)) ? plan.nodes : [];
    const names = [];
    for (const n of nodes) {
      if (!n || n.type !== 'agent') continue;
      const id = n.config && (n.config.agentId || n.config.blueprintId);
      const agent = id && typeof Blueprints !== 'undefined' && Blueprints.getAgent ? Blueprints.getAgent(id) : null;
      const engine = agent && ((agent.config && agent.config.llm_engine) || agent.llm_engine);
      if (typeof engine === 'string' && engine.startsWith('byo:')) {
        const name = agent.name || 'an agent';
        if (!names.includes(name)) names.push(name);
      }
    }
    return names;
  }

  function _listNames(names) {
    if (names.length <= 2) return names.join(' and ');
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  /* Stop a scheduled Mission from firing without deleting its Run history
     (mission_runs FK-restricts deletes). Nulls the schedule so the cron's
     `schedule IS NOT NULL` filter skips it. Best-effort. */
  async function unscheduleMission(missionId) {
    if (!missionId) return;
    try { await SB.db('missions').update(missionId, { schedule: null }); }
    catch (e) { /* caller has already cleared the workflow-side link */ }
  }

  /* ── Review decisions ──
     Approving or rejecting a run that waits in review. Shared by the
     mission detail page and the crew view's approval bar; callers own
     their notices and re-render. */

  /** True when the run is paused at an approval gate that has nodes after
      it, so approving resumes the DAG instead of completing the run. */
  function isResumableGate(run) {
    if (!run || !run.metadata || run.metadata.dag_status !== 'paused') return false;
    const pausedAt = run.metadata.paused_at;
    const edges = (run.plan_snapshot && run.plan_snapshot.edges) || [];
    return !!pausedAt && edges.some(e => e.from === pausedAt);
  }

  /** Approve a run in review. A paused gate resumes the DAG (it may pause
      again at a later gate) and resolves { resumed: true }; resumeDag errors
      propagate. Otherwise the run is marked completed and approved, and
      resolves { resumed: false, persisted }. */
  async function approveRun(run) {
    if (isResumableGate(run)) {
      await resumeDag(run.id);
      return { resumed: true, persisted: true };
    }
    const now = new Date().toISOString();
    // Apply approval side effects at most once per run, and only if the
    // approval actually persisted. The runner resets approval_status to
    // 'draft' on every re-run, so a metadata flag (which the runner merges
    // forward, never clears) is what makes approve→retry→approve
    // idempotent; the persist gate skips them on a transient write failure.
    // The flag keeps its legacy `xp_awarded` name so runs approved before
    // XP was removed stay idempotent.
    const alreadyApplied = !!(run.metadata && run.metadata.xp_awarded);
    let persisted = false;
    // supabase-js reports a failed write (RLS, network) as { error }
    // rather than throwing, so both count as not persisted.
    try {
      if (typeof SB !== 'undefined' && SB.client) {
        const res = await SB.client.from('mission_runs').update({
          status: 'completed', approval_status: 'approved', reviewed_at: now,
          metadata: Object.assign({}, run.metadata || {}, { xp_awarded: true }),
        }).eq('id', run.id);
        persisted = !(res && res.error);
      }
    } catch {}
    if (!alreadyApplied && persisted && typeof AgentMemory !== 'undefined') {
      // Feedback loop — the agent learns from the approval
      const agentKey = run.agent_id || run.agent_name || 'unknown';
      AgentMemory.learn(agentKey, run.result, 'approved');
      AgentMemory.addSuccess(agentKey, { task: run.title, approach: (run.result || '').substring(0, 200) });
    }
    return { resumed: false, persisted };
  }

  /** Reject a run in review: marks it failed and rejected, and the agent
      learns from the rejection. Resolves { persisted }. */
  async function rejectRun(run) {
    const now = new Date().toISOString();
    let persisted = false;
    try {
      if (typeof SB !== 'undefined' && SB.client) {
        const res = await SB.client.from('mission_runs').update({ status: 'failed', approval_status: 'rejected', reviewed_at: now }).eq('id', run.id);
        persisted = !(res && res.error);
      }
    } catch {}
    if (persisted && typeof AgentMemory !== 'undefined') {
      const agentKey = run.agent_id || run.agent_name || 'unknown';
      AgentMemory.learn(agentKey, run.result, 'rejected');
      AgentMemory.addFailure(agentKey, { task: run.title, approach: (run.result || '').substring(0, 200), reason: 'Rejected by user' });
    }
    return { persisted };
  }

  return {
    run,
    createRun,
    upsertScheduledMission,
    _keepChosenModel,
    unscheduleMission,
    resumeDag,
    isResumableGate,
    approveRun,
    rejectRun,
    runWithDispatch,
    isRunnable,
    _isDagMission,
    _finishDagRun,
    // Exported for unit tests
    _extractDispatches,
    _stripDispatches,
    _resolveSlotAgent,
    _resolveByCapability,
    _getAgentCapabilityTags,
    _agentKind,
    _isCaptainAgent,
    _buildCrewManifest,
    _injectCaptainContext,
    _categorizeDispatchError,
  };
})();
