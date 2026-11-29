/* ═══════════════════════════════════════════════════════════════════
   NICE — Documentation Content (SSOT)

   Single source of truth for documentation content. Consumed by:
     • app/js/views/docs.js — renders the in-app Documentation hub
     • scripts/build-docs.mjs — generates www/docs/*.html marketing pages

   Edit content here, then run `npm run build:docs` to regenerate the
   marketing pages. The app picks up changes on next page load — no
   build step needed for the in-app surface.

   Content uses plain semantic HTML (<h1>, <h2>, <p>, <ul>, <table>…)
   so the same fragment renders correctly in both surfaces. The docs
   say "project" for a spaceship (the default-look noun) in plain words:
   the marketing build runs in Node, where Terminology is not loaded. Each
   surface scopes typography under .docs-content via CSS.

   UMD wrapper: works as a browser <script> (assigns DocsContent global)
   and as a Node.js require() (returns the module).
═══════════════════════════════════════════════════════════════════ */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DocsContent = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {

  /* ── Section metadata ─────────────────────────────────────────
     `icon`          — app SVG symbol id suffix (e.g. "play" → #icon-play)
     `marketingIcon` — Font Awesome class for the marketing site
     `description`   — SEO meta + landing-page card body
  ─────────────────────────────────────────────────────────────── */
  /* The plain looks and the marketing build (Node, no Terminology) read the
     first wording; the sci-fi themes keep theirs. Bodies are getters so the
     wording follows the theme each time a section is drawn. */
  function _say(plain, scifi) {
    return (typeof Terminology !== 'undefined' && Terminology.pick) ? Terminology.pick(plain, scifi) : plain;
  }

  const SECTIONS = [
    {
      id: 'getting-started',
      slug: 'getting-started',
      label: 'Getting Started',
      icon: 'play',
      marketingIcon: 'fa-play',
      description: 'Sign in, browse the catalog, and run your first mission in under five minutes.',
    },
    {
      id: 'agents',
      slug: 'agents',
      label: 'Agents',
      icon: 'bot',
      marketingIcon: 'fa-robot',
      description: 'AI workers with specialized skills. Activate from the catalog or build your own in the Workshop.',
    },
    {
      id: 'spaceships',
      slug: 'spaceships',
      label: 'Projects',
      icon: 'rocket',
      marketingIcon: 'fa-rocket',
      get description() { return _say('A team of agents working toward one goal. The unit that runs every Mission.', 'A crew of agents working toward one goal. The unit that runs every Mission.'); },
    },
    {
      id: 'missions',
      slug: 'missions',
      label: 'Missions',
      icon: 'task',
      marketingIcon: 'fa-list-check',
      description: 'Reusable templates: which project runs what plan, on what schedule, toward what outcome.',
    },
    {
      id: 'workflows',
      slug: 'workflows',
      label: 'Workflows',
      icon: 'workflow',
      marketingIcon: 'fa-diagram-project',
      description: 'The DAG of steps a Mission executes — triage, pipeline, parallel, quality-loop, and more.',
    },
    {
      id: 'integrations',
      slug: 'integrations',
      label: 'Integrations',
      icon: 'integrations',
      marketingIcon: 'fa-plug',
      description: 'Connect Google Workspace, Microsoft 365, and any custom MCP server to your projects.',
    },
    {
      id: 'models',
      slug: 'ai-models',
      label: 'AI Models',
      icon: 'cpu',
      marketingIcon: 'fa-microchip',
      description: 'La Forge is your AI provider: turn models on or off, with no API keys to manage.',
    },
    {
      id: 'tokens',
      slug: 'tokens',
      label: 'Tokens',
      icon: 'zap',
      marketingIcon: 'fa-bolt',
      description: 'Subscription tiers, token pools, and top-up packs.',
    },
    {
      id: 'keyboard',
      slug: 'keyboard',
      label: 'Keyboard',
      icon: 'terminal',
      marketingIcon: 'fa-keyboard',
      description: 'Modifier shortcuts and chord ladders for power-user navigation.',
    },
  ];

  /* ── Section bodies ───────────────────────────────────────────
     Plain semantic HTML. Both surfaces scope typography under
     `.docs-content` so headings, paragraphs, lists, and tables
     render with consistent spacing.
  ─────────────────────────────────────────────────────────────── */
  const BODIES = {

    get 'getting-started'() { return `
      <h1>Getting Started</h1>
      <p class="docs-lead">${_say('Welcome to La Forge, the open-source app where AI models work together. Chat with many models in NICE, build with them in Code, and run teams of AI agents from one place.', 'Welcome to La Forge. Build, deploy, and manage AI agent fleets from a single dashboard.')}</p>

      <h2>Quick Start</h2>
      <ol>
        <li><strong>Sign in</strong>: create an account or sign in with Google. Gemini 3.5 Flash-Lite is unlimited and always free, with no API keys and no token meter.</li>
        <li><strong>${_say('Browse Blueprints', 'Browse the Bridge')}</strong>: explore hundreds of pre-built blueprints in the catalog. Filter by category, rarity, or search by name.</li>
        <li><strong>Activate your first agent</strong>: click any agent card and hit <kbd>Activate</kbd>. ${_say('The agent joins your agents list.', 'The agent appears in your fleet.')}</li>
        <li><strong>Run a mission</strong>: type into the prompt panel ("Ask NICE…") at the bottom of the screen, or open an agent's detail page for a dedicated chat. Responses stream in real-time.</li>
        <li><strong>Start a project</strong>: activate a project blueprint to create a multi-agent team. Assign agents to ${_say('team', 'crew')} slots and let them collaborate through the shared ${_say('team', 'crew')} log.</li>
      </ol>

      <h2>Core Concepts</h2>
      <div class="docs-grid">
        <div class="docs-card">
          <h3>Agents</h3>
          <p>Individual AI workers with specific skills — writing, coding, research, design, and more. Each has a system prompt, tools, and a preferred model.</p>
        </div>
        <div class="docs-card">
          <h3>Projects</h3>
          <p>A ${_say('team', 'crew')} of agents working toward one goal. A project is the unit that runs a mission: it routes the prompt to the right ${_say('team', 'crew')} member through the WorkflowEngine.</p>
        </div>
        <div class="docs-card">
          <h3>Missions</h3>
          <p>Reusable templates: which project runs what plan, on what schedule, toward what outcome. Each execution is a Run with its own state.</p>
        </div>
        <div class="docs-card">
          <h3>Blueprints</h3>
          <p>Templates for agents and projects. The catalog has hundreds of pre-built blueprints. You can also build custom ones in the Workshop.</p>
        </div>
      </div>

      <h2>Interface Overview</h2>
      <dl>
        <dt>Sidebar</dt>
        <dd>Your projects. At the top, the left button opens or closes the sidebar, and NICE opens Home (Code is not available yet). The account card at the bottom opens a menu with Settings, Usage, Get help, Themes, Blueprints, Integrations, and Security.</dd>
        <dt>${_say('Dashboard', 'Bridge')}</dt>
        <dd>Your main hub: ${_say('Diagram', 'Schematic')} (active project), Blueprints (catalog and Workshop), Missions, Operations, and ${_say('Activity log', 'Captain\'s Log')}. Finished work waiting for your review is on the Ship page, counted on Home.</dd>
        <dt>Prompt Panel</dt>
        <dd>The "Ask NICE…" input pinned at the bottom of every screen. Talk to your agents from anywhere. Press <kbd>Cmd+K</kbd> for the command palette.</dd>
        <dt>Themes</dt>
        <dd>Themes in the account menu opens a panel at the top of the sidebar to pick a look, switch light or dark, and choose a font.</dd>
      </dl>
    `; },

    get 'agents'() { return `
      <h1>Agents</h1>
      <p class="docs-lead">Agents are AI workers with specialized skills. Each agent has a system prompt that defines its personality, knowledge, and capabilities.</p>

      <h2>Activating Agents</h2>
      <p>Browse the catalog on the ${_say('Dashboard', 'Bridge')} (Blueprints → Agents) and click <kbd>Activate</kbd> on any card. ${_say('Activated agents appear in your agents list and can receive missions.', 'Activated agents appear in your fleet and can receive missions.')}</p>
      <p>Every blueprint and every ${_say('team', 'crew')} slot is open from day one. Free accounts run one active project at a time; <strong>NICE Pro</strong> runs as many as you need.</p>

      <h2>Building Custom Agents</h2>
      <p>Open the ${_say('Dashboard', 'Bridge')} → Blueprints → Workshop and click <strong>+ Create</strong> to launch the Agent Builder. Configure:</p>
      <ul>
        <li><strong>Name &amp; description</strong>: how the agent appears in the catalog</li>
        <li><strong>System prompt</strong>: instructions that shape the agent's behavior</li>
        <li><strong>Model</strong>: preferred LLM (Gemini, Claude, GPT, Grok, DeepSeek, Kimi, Nemotron, Qwen, GLM, Mistral). NICE Auto picks the best available if unset.</li>
        <li><strong>Tools</strong>: capabilities like web browsing, image/video generation, file operations, or MCP connections</li>
        <li><strong>Category &amp; tags</strong>: for organization and search</li>
      </ul>

      <h2>Agent Categories</h2>
      <div class="docs-grid">
        <div class="docs-card"><h3>Writing</h3><p>Content creation, editing, copywriting, technical writing</p></div>
        <div class="docs-card"><h3>Coding</h3><p>Software development, debugging, code review, DevOps</p></div>
        <div class="docs-card"><h3>Research</h3><p>Web research, data analysis, competitive intelligence</p></div>
        <div class="docs-card"><h3>Design</h3><p>UI/UX, image generation, brand design</p></div>
        <div class="docs-card"><h3>Business</h3><p>Strategy, finance, marketing, operations</p></div>
        <div class="docs-card"><h3>Productivity</h3><p>Email, calendar, task management, automation</p></div>
      </div>
    `; },

    get 'spaceships'() { return `
      <h1>Projects</h1>
      <p class="docs-lead">A project is a ${_say('team', 'crew')} of agents working toward one goal. It's the unit that runs a Mission: every Run belongs to a project, even when the ${_say('team', 'crew')} is just one agent.</p>

      <h2>How projects work</h2>
      <ol>
        <li><strong>Activate a project</strong> from the catalog or build one in the Workshop</li>
        <li><strong>${_say('Assign the team', 'Assign crew')}</strong>: drop agents into the project's ${_say('team', 'crew')} slots in the ${_say('Diagram', 'Schematic')} view</li>
        <li><strong>Send a mission</strong>: by default the project runs a <em>triage</em> step, where an LLM router reads your prompt + the ${_say('team', 'crew')} manifest and dispatches to the best-fit agent</li>
        <li><strong>Agents collaborate</strong> through the shared ${_say('team', 'crew')} log, a conversation context every ${_say('team', 'crew')} member can read and append to</li>
      </ol>

      <h2>Project classes</h2>
      <table>
        <thead><tr><th>Class</th><th>${_say('Team size', 'Crew Size')}</th><th>Best For</th></tr></thead>
        <tbody>
          <tr><td>Scout</td><td>1–2 agents</td><td>Simple focused tasks</td></tr>
          <tr><td>Cruiser</td><td>3–5 agents</td><td>Multi-domain projects</td></tr>
          <tr><td>Dreadnought</td><td>6–10 agents</td><td>Complex operations</td></tr>
          <tr><td>Flagship</td><td>11+ agents</td><td>Enterprise-scale orchestration</td></tr>
        </tbody>
      </table>

      <h2>MCPs connect at the project level</h2>
      <p>External integrations (Google Workspace, Microsoft 365, custom MCP servers) connect to the project, not to individual agents. Every ${_say('team', 'crew')} member on the project inherits the connections, so a single OAuth grant covers the whole ${_say('team', 'crew')}.</p>

      <h2>${_say('Team Designer', 'Crew Designer')}</h2>
      <p>Press <kbd>Cmd+K</kbd> and choose <strong>${_say('Team Designer', 'Crew Designer')}</strong> to describe your business in plain English. NICE proposes a project: it fills the slots with agents whose roles match what you described, and lets you adjust before you ${_say('activate it', 'deploy')}.</p>
    `; },

    get 'missions'() { return `
      <h1>Missions</h1>
      <p class="docs-lead">A Mission is a reusable template: which project runs what plan, on what schedule, toward what outcome. Each execution is a <strong>Run</strong> with its own state.</p>

      <h2>Running Missions</h2>
      <ul>
        <li><strong>Project chat</strong>: open a project's ${_say('Diagram', 'Schematic')} view and chat. The project runs your prompt as a Run with full audit, cancel, and analytics.</li>
        <li><strong>Agent chat</strong>: visit an agent's detail page for a request-response conversation (no Run lifecycle, lighter for casual use).</li>
        <li><strong>Top-level NICE chat</strong>: the prompt on Space (<strong>Ask anything</strong> on Home). Ephemeral, no persistence beyond your local message history.</li>
        <li><strong>Scheduled Mission</strong>: save a Mission with a cron schedule and the project fires Runs automatically.</li>
      </ul>

      <h2>Run States</h2>
      <dl>
        <dt>Queued</dt><dd>Waiting to be picked up by the executor</dd>
        <dt>Running</dt><dd>The project is actively executing the plan</dd>
        <dt>Review</dt><dd>An <code>approval_gate</code> node is waiting for your decision (used in approval-mode workflows)</dd>
        <dt>Completed</dt><dd>Run finished successfully — results stored in <code>node_results</code></dd>
        <dt>Failed</dt><dd>Something went wrong — check the error details and retry</dd>
        <dt>Cancelled</dt><dd>You stopped the Run mid-flight via the cancel button</dd>
      </dl>

      <h2>Streaming</h2>
      <p>Run results stream in real-time via Server-Sent Events. Tokens appear as the model generates them — no waiting for the full response. Tool calls and observations from a ReAct agent stream in the same channel.</p>

      <h2>Plans &amp; Workflows</h2>
      <p>Every Run executes a <em>plan</em>: a JSONB graph of nodes stored on the Mission as <code>missions.plan</code>. A single-agent project runs a 1-node plan; a complex orchestration uses multiple nodes connected as a DAG. See the <strong>Workflows</strong> section for the full node-type catalog (triage, pipeline, parallel, quality_loop, approval_gate, condition, branch, loop, delay, webhook, notify, output).</p>

      <h2>Default: Triage</h2>
      <p>When you chat with a multi-agent project, the default plan is a single <strong>triage</strong> node: an LLM router reads your prompt + the ${_say('team', 'crew')} manifest and picks the single best-fit agent to handle the task. To use a different orchestration pattern (pipeline, parallel, quality-loop, etc.), build a Mission with that plan in the Workshop.</p>
    `; },

    get 'workflows'() { return `
      <h1>Workflows</h1>
      <p class="docs-lead">A workflow is the DAG of steps a Mission executes. Workflows are not standalone primitives — they live inside a Mission as <code>missions.plan</code> JSONB. Single-agent missions are 1-node workflows; complex orchestrations chain many nodes.</p>

      <h2>Node Types</h2>
      <table>
        <thead><tr><th>Node</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td>agent</td><td>Run a prompt through a specific agent (full ReAct loop with tools)</td></tr>
          <tr><td>triage</td><td>LLM router picks the single best-fit ${_say('team', 'crew')} member from the manifest</td></tr>
          <tr><td>pipeline</td><td>Sequential assembly line: agent 1 → 2 → 3, each refining the prior output</td></tr>
          <tr><td>parallel</td><td>Run the same prompt across multiple agents simultaneously, then merge</td></tr>
          <tr><td>quality_loop</td><td>Agent runs → reviewer scores 1–10 → if below threshold, retry with feedback (up to 3 iterations)</td></tr>
          <tr><td>approval_gate</td><td>Pause the Run in <em>review</em> state until you approve or reject</td></tr>
          <tr><td>condition</td><td>Pass or block downstream nodes based on an expression about <code>result</code> (<code>result.text</code>, <code>result.length</code>, <code>result.success</code>), such as <code>result.text.includes("APPROVED")</code></td></tr>
          <tr><td>branch</td><td>Route to different paths based on conditions</td></tr>
          <tr><td>loop</td><td>Iterate over lines or JSON arrays, fanning out to a sub-plan per item</td></tr>
          <tr><td>delay</td><td>Pause execution for a set time</td></tr>
          <tr><td>webhook</td><td>POST data to an external URL</td></tr>
          <tr><td>notify</td><td>Send a notification (toast, email, etc.)</td></tr>
          <tr><td>output</td><td>Format and capture the final result</td></tr>
        </tbody>
      </table>

      <h2>The WorkflowEngine</h2>
      <p>The WorkflowEngine is the sole executor for plans. It walks the DAG, dispatches each node to its handler (agents go through <code>AgentExecutor</code>, the rest are inline), persists results to <code>mission_runs.node_results</code>, and emits stream events. There is no parallel router or competing dispatcher.</p>

      <h2>Triggers</h2>
      <dl>
        <dt>Manual</dt><dd>Run on demand from the prompt panel, project chat, or Mission detail page</dd>
        <dt>Scheduled</dt><dd>Stored as <code>missions.schedule</code> JSONB (<code>{ cron, tz, enabled }</code>) — fired by the <code>tick_mission_schedules</code> pg_cron job every minute</dd>
      </dl>
    `; },

    get 'integrations'() { return `
      <h1>Integrations</h1>
      <p class="docs-lead">Connect external services via MCP (Model Context Protocol) so your agents can read and write the tools you already use. Integrations attach to a project, and every ${_say('team', 'crew')} member inherits the connection through a single OAuth grant.</p>

      <h2>Wired integrations</h2>
      <p>19 services are connected and ready to use today. All run through <code>mcp-gateway</code>, which auto-refreshes OAuth tokens before every tool call. Write tools are gated by the project's approval mode: in <em>review</em> mode, side-effect tools (send, create, delete) trigger an inline approval prompt.</p>

      <h3>Workspace &amp; communications</h3>
      <ul>
        <li><strong>Google Workspace</strong> — Gmail (search, read, send, draft, labels), Calendar (read, create, update, delete events), Drive (search, read, create, upload — files created or opened by La Forge)</li>
        <li><strong>Microsoft 365</strong> — Outlook Mail, Outlook Calendar, Contacts, OneDrive</li>
        <li><strong>Slack</strong> — messages, channels, threads, canvases, users (read-only)</li>
      </ul>

      <h3>Engineering &amp; observability</h3>
      <ul>
        <li><strong>GitHub</strong> — repos, issues, PRs, code, releases, Actions (read-only)</li>
        <li><strong>Linear</strong> — issues, projects, comments, teams, cycles, docs (read-only)</li>
        <li><strong>Atlassian</strong> — Jira issues, Confluence pages, Compass components (read-only)</li>
        <li><strong>Sentry</strong> — issues, events, projects, releases, Seer analysis (read-only)</li>
        <li><strong>Cloudflare</strong> — Workers, KV, R2, D1, Hyperdrive (read-only; D1 query allows raw SQL)</li>
        <li><strong>Cloudflare Browser</strong> — fetch URLs as HTML, Markdown, or screenshot (BYO Cloudflare account)</li>
        <li><strong>Cloudflare Observability</strong> — Workers logs, metrics, field discovery (read-only)</li>
        <li><strong>Cloudflare Builds</strong> — Workers Builds CI/CD: list, fetch, logs (read-only)</li>
      </ul>

      <h3>Sales, marketing &amp; payments</h3>
      <ul>
        <li><strong>HubSpot</strong> — CRM objects, properties, campaigns, owners (read &amp; write)</li>
        <li><strong>Stripe</strong> — customers, payments, subscriptions, invoices, products (read-only)</li>
        <li><strong>Klaviyo</strong> — profiles, lists, segments, campaigns, flows, events, metrics (read-only)</li>
      </ul>

      <h3>Docs, design &amp; automation</h3>
      <ul>
        <li><strong>Notion</strong> — pages, databases, comments, teams, users (read-only)</li>
        <li><strong>Airtable</strong> — workspaces, bases, tables, records, comments (read-only)</li>
        <li><strong>Miro</strong> — boards, items, connectors, tags, search (read-only)</li>
        <li><strong>Zapier</strong> — discover and run any of 9,000+ Zapier-connected apps (actions you enable surface as tools)</li>
        <li><strong>Replicate</strong> — search and run thousands of open-source models (Flux, Stable Diffusion, Kling, Luma, Bark) — billed to <em>your</em> Replicate account, not La Forge</li>
      </ul>

      <h2>Coming soon</h2>
      <p>Five more integrations are pending partner approval: monday.com, Vercel, Asana, Figma, and DocuSign.</p>

      <h2>Adding Custom MCPs</h2>
      <p>Any MCP-compatible server can be connected. Open <strong>Integrations</strong> from the account menu, click <strong>Add Custom MCP</strong>, provide the server URL, select the transport (Streamable HTTP or SSE), and configure authentication.</p>
    `; },

    /* The 'models' section has dynamic content in-app: docs.js replaces
       the table rows below with live VaultView.MODEL_CATALOG entries
       when rendering. The static rows here serve the marketing site and
       any context where the catalog isn't available. The marker
       attribute `data-models-table` is what docs.js targets. */
    get 'models'() { return `
      <h1>AI Models</h1>
      <p class="docs-lead">La Forge is your AI provider, so you never need API keys. Turn models on or off under <strong>Security → Models</strong>, and agents use whichever you enable.</p>

      <h2>Available Models</h2>
      <table data-models-table>
        <thead><tr><th>Model</th><th>Provider</th><th>Tier</th><th>Notes</th></tr></thead>
        <tbody>
          <tr><td>Gemini 3.5 Flash-Lite</td><td>Google</td><td><span class="docs-badge docs-badge-free">Free</span></td><td>Unlimited default model for all users</td></tr>
          <tr><td>GPT-6 Luna</td><td>OpenAI</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Low-cost reliable workhorse</td></tr>
          <tr><td>GPT-OSS 120B</td><td>OpenAI</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Open-weights frontier reasoning on Groq silicon</td></tr>
          <tr><td>Grok 4.7</td><td>xAI</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>1M context, always-on reasoning, real-time research</td></tr>
          <tr><td>DeepSeek V4.1 Flash</td><td>DeepSeek</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Frontier open-source intelligence, 1M context</td></tr>
          <tr><td>Kimi K3.1 Pro</td><td>Moonshot AI</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Agentic open-source model for long-horizon work</td></tr>
          <tr><td>Qwen 4 Max</td><td>Alibaba</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Complex reasoning and coding, 1M context</td></tr>
          <tr><td>GLM-5.3</td><td>Z.ai</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Open flagship built for agents and tool use</td></tr>
          <tr><td>Mistral Large 4</td><td>Mistral</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Fast, low-priced flagship, strong at writing</td></tr>
          <tr><td>Nemotron 3.5 Super</td><td>NVIDIA</td><td><span class="docs-badge docs-badge-pro">Standard</span></td><td>Efficient open reasoning, 12B active parameters</td></tr>
          <tr><td>Claude Sonnet 5.5</td><td>Anthropic</td><td><span class="docs-badge docs-badge-pro">Claude</span></td><td>Best balance of speed, cost, and reasoning</td></tr>
          <tr><td>Claude Opus 5.5</td><td>Anthropic</td><td><span class="docs-badge docs-badge-pro">Claude</span></td><td>Expert writing and nuanced synthesis</td></tr>
          <tr><td>GPT-6.2 Astra</td><td>OpenAI</td><td><span class="docs-badge docs-badge-pro">Premium</span></td><td>1M context multimodal flagship</td></tr>
          <tr><td>GPT-6.2 Sol</td><td>OpenAI</td><td><span class="docs-badge docs-badge-pro">Premium</span></td><td>Frontier reasoning and STEM</td></tr>
          <tr><td>Gemini 4 Carbon</td><td>Google</td><td><span class="docs-badge docs-badge-pro">Premium</span></td><td>Native multimodal, 1M+ context</td></tr>
        </tbody>
      </table>

      <h2>How Model Selection Works</h2>
      <ul>
        <li><strong>Default:</strong> Gemini 3.5 Flash-Lite (free for everyone)</li>
        <li><strong>Per-agent:</strong> Set a preferred model in the Agent Builder</li>
        <li><strong>NICE Auto:</strong> Routes each chat message to the best enabled model. Your active stack's routing wins when you run one; otherwise code goes to a coding model, long documents to a long-context model, and casual chat stays on free Gemini Flash</li>
        <li><strong>Model Intel:</strong> Over time, La Forge learns which models perform best for each agent and optimizes automatically</li>
      </ul>

      <h2>Paid Models</h2>
      <p>Paid models spend tokens from the pool in their Tier column: Standard (with Pro), Claude, or Premium. The free model (Gemini 3.5 Flash-Lite) is unlimited. See your balance under <strong>Usage</strong> in the account menu.</p>
    `; },

    get 'tokens'() { return `
      <h1>Tokens</h1>
      <p class="docs-lead">Tokens pay for AI model usage.</p>

      <h2>Subscriptions</h2>
      <p>Gemini 3.5 Flash-Lite is free for everyone, always. Paid plans unlock larger model pools and more active projects.</p>
      <table>
        <thead><tr><th>Plan</th><th>Price</th><th>What you get</th></tr></thead>
        <tbody>
          <tr><td>Free</td><td>$0</td><td>One active project, Gemini 3.5 Flash-Lite unlimited</td></tr>
          <tr><td>Pro</td><td>$9.99/mo</td><td>Run as many projects as you need, 1,000 Standard tokens/month covering GPT-6 Luna, GPT-OSS 120B, Grok, DeepSeek, Kimi, Nemotron, Qwen, GLM and Mistral</td></tr>
          <tr><td>Pro + Claude</td><td>+$9.99/mo</td><td>Claude Sonnet 5.5 &amp; Opus 5.5, 500 Claude tokens/month</td></tr>
          <tr><td>Pro + Premium</td><td>+$9.99/mo</td><td>GPT-6.2 Astra, GPT-6.2 Sol, Gemini 4 Carbon, 500 Premium tokens/month</td></tr>
        </tbody>
      </table>

      <h2>Token Top-ups</h2>
      <p>Need more headroom? Pro subscribers can buy top-ups that never expire. Each top-up credits the matching pool.</p>
      <table>
        <thead><tr><th>Pack</th><th>Pool</th><th>Tokens</th><th>Price</th></tr></thead>
        <tbody>
          <tr><td>Standard Boost</td><td>Standard</td><td>+1,000</td><td>$29.99</td></tr>
          <tr><td>Standard Max</td><td>Standard</td><td>+2,500</td><td>$49.99</td></tr>
          <tr><td>Claude Boost</td><td>Claude</td><td>+500</td><td>$29.99</td></tr>
          <tr><td>Claude Max</td><td>Claude</td><td>+1,250</td><td>$49.99</td></tr>
          <tr><td>Premium Boost</td><td>Premium</td><td>+500</td><td>$29.99</td></tr>
          <tr><td>Premium Max</td><td>Premium</td><td>+1,250</td><td>$49.99</td></tr>
        </tbody>
      </table>
      <p>Each pool is independent — Claude tokens cost more per message because Claude models are more expensive. Max packs are the best value (17% discount).</p>
    `; },

    get 'keyboard'() { return `
      <h1>Keyboard Shortcuts</h1>
      <p class="docs-lead">Power-user shortcuts for faster navigation. Press <kbd>?</kbd> any time to bring up the live overlay.</p>

      <h2>Modifier Shortcuts</h2>
      <table>
        <thead><tr><th>Shortcut</th><th>Action</th></tr></thead>
        <tbody>
          <tr><td><kbd>Cmd/Ctrl + K</kbd></td><td>Command Palette</td></tr>
          <tr><td><kbd>Cmd/Ctrl + Shift + O</kbd></td><td>New Chat</td></tr>
          <tr><td><kbd>Cmd/Ctrl + Shift + P</kbd></td><td>Toggle Preview Panel</td></tr>
          <tr><td><kbd>?</kbd></td><td>Show Shortcuts overlay</td></tr>
        </tbody>
      </table>

      <h2>Navigation Chords</h2>
      <p>Two-key sequences with a 500ms window between presses. Tap <kbd>G</kbd> then a letter (release between presses) to navigate, <kbd>N</kbd> + letter to create.</p>
      <table>
        <thead><tr><th>Chord</th><th>Action</th></tr></thead>
        <tbody>
          <tr><td><kbd>G  H</kbd></td><td>Go Home</td></tr>
          <tr><td><kbd>G  A</kbd></td><td>Go Agents</td></tr>
          <tr><td><kbd>G  S</kbd></td><td>Go Projects</td></tr>
          <tr><td><kbd>G  M</kbd></td><td>Go Missions</td></tr>
          <tr><td><kbd>G  B</kbd></td><td>Go Blueprints</td></tr>
          <tr><td><kbd>G  N</kbd></td><td>Go Operations</td></tr>
          <tr><td><kbd>G  C</kbd></td><td>${_say('Go Alerts', 'Go Comms')}</td></tr>
          <tr><td><kbd>G  V</kbd></td><td>Go Models</td></tr>
          <tr><td><kbd>G  P</kbd></td><td>Go Profile</td></tr>
          <tr><td><kbd>G  T</kbd></td><td>Go Settings</td></tr>
          <tr><td><kbd>G  L</kbd></td><td>${_say('Go Activity log', 'Go Captain\'s Log')}</td></tr>
          <tr><td><kbd>N  A</kbd></td><td>New Agent</td></tr>
        </tbody>
      </table>

      <h2>Command Palette</h2>
      <p>Press <kbd>Cmd+K</kbd> to open the command palette. Type to fuzzy-search across agents, views, actions, and settings. Hit Enter to execute.</p>
    `; },

  };

  return { SECTIONS, BODIES };
}));
