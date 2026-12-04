# NICE™ — Project Guide

> **This repository is the archive.** Since the cutover on 2026-12-02, La Forge's live app lives in [LaForgeOS/laforge](https://github.com/LaForgeOS/laforge) at laforgeos.com, and that repository owns the Supabase migrations. nicespaceship.ai forwards every path to laforgeos.com (`_redirects`, with `app/sw-retire.js` removing the old service worker). `api.nicespaceship.ai` (Supabase's custom domain, which Google sign-in uses) and `billing.nicespaceship.ai` (Stripe) stay in service. This repository keeps Blueprints; its deploy only serves the forward, and its migrate workflow is off.

## Branding
- **La Forge** = the app (renamed 2026-11-28; laforgeos.com, "OS" for open source). Its two parts keep their names: **NICE** (the chat, and the assistant: "Ask NICE…") and **Code**. Page titles, sign-in, logos, favicons, app icons, the manifest, the desktop window and product sentences say La Forge. "NICE Auto", the NICE theme names and the billing plan names ("NICE Pro", the add-ons, which must match Stripe's product names) still say NICE. The mark is the forged cube (`assets/laforge/`, `#icon-laforge` in `app/index.html`); the wordmark is Geist SemiBold. Never reference Star Trek in public copy: "La Forge" is French for "the forge". Identifiers, routes, localStorage keys, the `NICE` global and the desktop `productName` (it names the data folder that holds saved keys) keep "nice".
- **NICE** = the chat part of La Forge (it was the product's name until 2026-11-28; it stood for Neural Intelligence Command Engine)
- **NICE SPACESHIP** = the company (all caps)
- Product domain: `nicespaceship.ai`
- Company domain: `nicespaceship.com`
- Logos: La Forge uses the forged cube (see below). NICE's old N tile, a rounded tile with Figtree Bold's N cut through it, beside "NICE" in Figtree Bold (`assets/nice-mark*.svg`, `#icon-nice` in `app/index.html`, `--font-brand`), is no longer shown in the app. NICE SPACESHIP is wordmark-only (Orbitron Black, uppercase, `--tracking-wordmark`) while its new icon is designed; don't pair it with the ring mark. A three-triangle mark was tried 2026-10-01 and dropped. See `BRAND_GUIDELINES.md`.

## Blueprint Copy Standards
Applies to ALL catalog content — blueprint `name`, `description`, `flavor`, `subtitle`, `caps`, ship `config.ship_system_prompt`, agent `config.system_prompt`, slot `label`, and any other user-facing string sourced from a seed migration.

- **Active voice.** Subject performs the verb. "The Front Desk Coordinator confirms appointments" — not "Appointments are confirmed by the Front Desk Coordinator." Reads as direct operator copy, not a press release.
- **No em-dashes (`—`) unless truly necessary.** Default to commas, colons, semicolons, or a new sentence. Em-dashes are reserved for parenthetical asides that genuinely need a stronger break than a comma. If a comma works, use a comma. Hyphens (`-`) in compound words ("six-person", "end-of-day") are fine; the rule is about em-dashes only.
- Applies on every new seed and any edit to an existing seed. Pre-existing em-dashes in shipped seeds are not a forced sweep — fix them when you touch the file for another reason.

## Housekeeping
At the start of each session, run `git worktree prune` and delete any stale `claude/*` branches (local and remote) that have no uncommitted work. Keep the repo clean.

## Git Commit Standards
- **Never** add `Co-Authored-By: Claude` or any AI attribution to commits. Benjamin is the author.
- Write commits in the founder's voice — short, direct, technical.
- One concern per commit. Prefer small focused commits over large multi-feature commits.
- Commit message format: imperative mood, under 72 chars for the subject line. No bullet lists in subject.
  - Good: `Fix streaming endpoint in prompt panel`
  - Good: `Add blueprint sharing via Supabase`
  - Bad: `9-point upgrade: streaming, orchestration, MCP tools, achievements, sharing, onboarding`
  - Bad: `Fix various issues and add new features`
- Body (optional): explain *why*, not *what*. The diff shows what changed.
- Never force-add files that are in `.gitignore`.

## Automation
Claude Code config under `.claude/` is git-tracked (`settings.json`, `hooks/`, `skills/`) so the automation posture ships with the repo; local-only state (`settings.local.json`, `launch.json`, `worktrees/`) stays gitignored.

### Auto-merge boundary
- **Auto-merge allowed** for low-risk PRs with green CI that fall outside the carve-out.
- **Human-merge only** (Claude must not merge) for any PR whose diff touches:
  - `supabase/migrations/**`
  - billing: `stripe-config.js`, `token-config.js`, `subscription.js`, `wallet.js`
  - auth/security: `security.js`, `auth-modal.js`, any `*-oauth*` path
- Enforced by the `block-protected-merge` hook below, not just documented.

### Hooks (`.claude/settings.json` → `.claude/hooks/`, PreToolUse on `Bash`)
- **`block-coauthor-commit.sh`** — hard `deny` on any `git commit` carrying a `Co-Authored-By:` trailer (matches the trailer form, so prose that merely mentions the policy is not blocked). Backstops the Git Commit Standards above.
- **`block-protected-merge.sh`** — on `gh pr merge`, inspects the PR's changed files; if they hit the carve-out, returns `ask` (escalates to a human; an unattended routine has no approver, so it holds). Fails **open** if the diff cannot be inspected, so a transient `gh` error never blocks a clean merge.

### Routines (`~/.claude/scheduled-tasks/`)
Fire while the desktop app is open, or on next launch if it was closed; they are not cloud-unattended. New routines start report-only and graduate to auto-merge only after one clean cycle.
- **`nightly-launch-audit`** (`17 3 * * *`) — a fresh session re-runs the read-only launch-readiness security checks, diffs the set of anon-executable privileged DB functions against a known baseline, reports drift, and drafts a single REVOKE-migration PR for any clear low-risk regression. Report + draft only; never merges.

## Project Overview
**NICE™** is an Agentic Intelligence platform by NICE SPACESHIP. SPA dashboard for building, deploying, and managing AI agent fleets. Static HTML deployed on Cloudflare Pages via GitHub (`nicespaceship/nice`). Domain: `nicespaceship.ai`.

NICE IS the LLM provider by default: users never need an API key, and NICE holds its provider keys server-side. The desktop app also takes the user's own keys (Code's API keys dialog): `desktop/llm-host.js` stores them encrypted with Electron `safeStorage` and calls Anthropic, OpenAI, Gemini, xAI, Groq, DeepSeek, Moonshot (Kimi) and NVIDIA directly from the main process (a key is checked by listing its models, or for NVIDIA, whose list is public, with a one-token reply); the page sees only which providers have a key, and `AgentExecutor` routes any `byo:` model there instead of `nice-ai`. Users toggle which models they want active. Outside Code, own-key models switched on in API keys (`OwnKeys`) get Space cards and join the chat model menu; their replies take the theme's system prompt from nice-ai's no-cost `prompt_only` mode, so they need a NICE sign-in. Agents can run on them too (the agent builder's model menu lists them; `LLMConfig.forBlueprint` keeps a `byo:` `llm_engine` as is, and `ShipLog` and `AgentExecutor` call it through the desktop app), but scheduled runs execute on NICE's servers, which hold no user keys: `MissionRunner.upsertScheduledMission` refuses an active schedule with an own-key agent in its steps, and `mission-executor` fails such a step rather than swap in a NICE model. Free tier = Gemini 3.5 Flash-Lite. Premium models cost tokens (purchased via Stripe).

## Supabase
- Project: `nice` (ID: `zacllshbgmnwsmliteqx`)
- Region: `us-west-1`
- **Catalog is the three-layer schema** (the legacy single `blueprints` table was dropped in the #604 rebuild — do NOT reference it): `capabilities` (capability layer) → `agent_blueprints` (role + capability) → `spaceship_blueprints` (+ `ship_slots` for crew). Each blueprint table is partitioned via the `scope` column: `catalog` (seed library), `community` (user-published), `system` (internal/reviewer). Counts drift — verify with `SELECT scope, COUNT(*) FROM spaceship_blueprints GROUP BY scope;` (and the same on `agent_blueprints`). As of 2026-06-10: spaceships 53 catalog / 2 community / 1 system; agents 166 catalog / 65 community / 5 system.
- **Two-step sign-in is enforced in the database.** Every public table with row security carries a restrictive `mfa_required` policy (`public.mfa_satisfied()`: aal2 when the account has a verified MFA factor), and `is_admin()` requires it too. A new table with row security needs the same policy: re-run the loop from `20261201000000_require_mfa_code.sql` in its migration. Edge functions that read with the service role check it themselves (`_shared/mfa.ts` in nice-functions).
- **Migrations flow through CI only, in LaForgeOS/laforge** (since 2026-12-02; this repository's copy is frozen and its workflow disabled). Write `supabase/migrations/<timestamp>_name.sql` there, commit, push. Its `supabase-migrate` GitHub Action applies it on push to main. Do NOT use the Supabase MCP `apply_migration` for committed migrations — it stamps `schema_migrations.version` with wall-clock time instead of the filename's timestamp, which desyncs local vs remote and the CI fails on the next push with "Remote migration versions not found in local migrations directory". MCP `execute_sql` is fine for ad-hoc reads and one-off non-migration writes; reserve `apply_migration` for emergency only, and always edit the schema_migrations row to use the local filename's timestamp afterwards.

### Edge Functions (36)
Verify the live list with `npx supabase functions list` — it drifts as integrations land.
| Function | Purpose |
|----------|---------|
| `nice-ai` | Multi-provider LLM proxy (Gemini, Anthropic, OpenAI, xAI, Groq/GPT-OSS, DeepSeek, Moonshot/Kimi, NVIDIA/Nemotron) |
| `nice-media` | Image/video generation proxy (Imagen 3, Veo 2, DALL-E 3, Flux) |
| `nice-tts` | ElevenLabs-backed text-to-speech; resolves per-theme voice config |
| `gmail-mcp` | Gmail MCP server (search, read, labels) — OAuth + service account dual auth |
| `calendar-mcp` | Google Calendar MCP server (events, calendars) |
| `drive-mcp` | Google Drive MCP server (search, read, metadata) |
| `microsoft-graph-mcp` | Microsoft 365 MCP server (Outlook mail/calendar, SharePoint) |
| `mcp-gateway` | MCP tool router — auth, token refresh, tool invocation |
| `google-oauth` | OAuth 2.0 flow (authorize, callback, disconnect) for any Google account |
| `stripe-webhook` | Credits the matching pool on Stripe purchase (NICE Pro / Claude / Premium subscriptions + Boost/Max top-ups) |
| `stripe-portal` | Issues a Stripe billing-portal session URL scoped to one of the three subscriptions via `prefer: pro\|claude\|premium` |
| `blueprint-search` | Full-text blueprint catalog search |
| `community-submit` | Community blueprint submission — runs the full gate stack server-side before inserting the `marketplace_listings` row |
| `community-review` | 5-agent auto-reviewer that processes the submission queue; service-role-only, HS256, unaffected by ES256 sweep |
| `browser-proxy` | Fetches web pages for agent browser tools; returns clean text |
| `mfa-recovery` | Two-step recovery codes: `status`, `generate` (aal2 only, ten single-use codes stored as SHA-256 hashes in `mfa_recovery_codes`) and `use`, which spends a code, deletes the account's MFA factors (turning two-step off) and signs out its other sessions; five wrong codes per 15 minutes |
| `model-watch` | Daily provider model-list poller — diffs against `provider_models`, alerts admins on new/removed/EOL'd models; detect-only, adoption stays human-gated. Fired by the `model_watch_daily` pg_cron job (06:30 UTC) with the vault `model_watch_secret` |
| `*-oauth` (19) | OAuth 2.0 authorize/callback/disconnect flows, one per remote-MCP integration: `microsoft-oauth`, `hubspot-oauth`, `github-oauth`, `slack-oauth`, `linear-oauth`, `notion-oauth`, `stripe-oauth`, `atlassian-oauth`, `cloudflare-oauth`, `cf-browser-oauth`, `cf-builds-oauth`, `cf-observability-oauth`, `sentry-oauth`, `zapier-oauth`, `airtable-oauth`, `monday-oauth`, `klaviyo-oauth`, `miro-oauth`, `replicate-oauth` |

### Edge Function JWT Verification
The Supabase project signs JWTs with **ES256** (asymmetric). Functions called directly from the client with a user JWT must declare `verify_jwt = false` in [`supabase/config.toml`](supabase/config.toml) and deploy with `npx supabase functions deploy <name> --no-verify-jwt`. Otherwise the platform gateway rejects every authenticated call before it hits the function with:

```json
{"code":"UNAUTHORIZED_UNSUPPORTED_TOKEN_ALGORITHM","message":"Unsupported JWT algorithm ES256"}
```

The function still validates the user internally via `supabase.auth.getUser()` — GoTrue handles ES256 natively.

**Applied to:** `nice-ai`, `nice-media`, `nice-tts`, `mcp-gateway`, `blueprint-search`, `community-submit`, `stripe-portal`, `browser-proxy` (2026-04-20 sweep), and `mfa-recovery` (2026-12-01). `nice-media` and `nice-tts` were also patched to require strict internal `auth.getUser()` so `verify_jwt=false` doesn't open them to anonymous provider-credit abuse. `blueprint-search` is public by design (anon key + RLS). `browser-proxy` was rebuilt in the same sweep after being found undeployed. Not applicable: `stripe-webhook` (HMAC-signed, not JWT), the `*-oauth` functions (own flow), `community-review` (service-role only, HS256 unaffected), `gmail-mcp`/`calendar-mcp`/`drive-mcp`/`microsoft-graph-mcp` (invoked via `mcp-gateway`, not directly from client). Check the response body, not just the status code — the gateway only surfaces the `UNSUPPORTED_TOKEN_ALGORITHM` code in the body.

### Database Tables
37 tables (`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`). The list drifts — verify before assuming a table does or doesn't exist.
| Table | Purpose |
|-------|---------|
| `spaceship_blueprints` | Spaceship blueprints (catalog/community/system via `scope`). `config` (ship_system_prompt + reserved keys) + `card` (presentation JSONB: workflows, specialties, caps, art) |
| `agent_blueprints` | Agent blueprints — the role+capability layer. `role_type` → `roles.slug`, `capability_id` → `capabilities.id`. `scope`-partitioned like ships |
| `capabilities` | Capability layer of the three-layer schema: `capability_tags`, `tools`, `mcp_provider`. Agents bind one via `agent_blueprints.capability_id` |
| `ship_slots` | Catalog crew-slot defs per spaceship blueprint: `slot_position` (1-indexed), `role_type`, `default_agent_id`, `min_class`, per-slot `rarity` override |
| `user_ship_slots` | Per-user crew assignments (SSOT via `ShipSlots`): `user_spaceship_id`, `slot_position` (1-indexed), `user_agent_id` |
| `roles` | Role vocabulary (17 rows) backing the `Roles` lib; `required_capability_tags` drives mission dispatch role→capability match |
| `marketplace_listings` | Community blueprint listings — `blueprint_id` points at an `agent_blueprints`/`spaceship_blueprints` row, with ratings/downloads/publish state |
| `marketplace_reviews` | Per-user ratings + comments on marketplace listings |
| `shared_blueprints` | Blueprint sharing via links (8-char codes, 30-day expiry) |
| `profiles` | Public user profile data (extends auth.users) |
| `user_agents` | Activated agent instances per user |
| `user_spaceships` | Activated spaceship instances per user |
| `user_shared_agents` | Agent sharing between users |
| `mission_runs` | Mission execution instances. Renamed from `tasks` 2026-04-24. `spaceship_id` NOT NULL; status CHECK: queued / running / review / completed / failed / cancelled. |
| `missions` | Mission templates. `spaceship_id` NOT NULL (renamed from `captain_id` 2026-04-24). |
| `ship_log` | Agent conversation history per spaceship (FK to `mission_runs.id` for ship-less runs) |
| `mcp_connections` | MCP server connections with OAuth tokens |
| `integrations` | OAuth/API integrations (Gmail, Calendar, Drive, and the remote-MCP providers) |
| `token_balances` | Per-user token balance — the live credit system. `pools` JSONB `{ [pool]: { allowance, used, purchased } }` mirrors `TokenConfig`; written by `nice-ai` (debits) + `stripe-webhook` (grants/top-ups/refunds) |
| `token_transactions` | Token-credit ledger — `type` (debit/usage/subscription_grant/topup/refund), `amount`, `balance_after`, `model`, `pool`. The sole purchase/grant/refund record (wallet + cost purchase panels read it) |
| `notifications` | System notifications |
| `error_log` | Client-side error reporting |
| `vault_secrets` | Encrypted credential storage |
| `provider_models` | model-watch baseline of every LLM provider's model list (service-role only; `status` active/removed, per-model `metadata`) |
| `fuel_usage` | Per-LLM-call usage **telemetry** (free + paid), NOT a credit system: `model`, `input_tokens`/`output_tokens`, `fuel_cost` (provider COGS in USD, `numeric`), `agent_id`, `spaceship_id`. Written by `nice-ai` per call; read by the Cost Tracker + Operations analytics |
| `subscriptions` | Stripe subscription state: `plan`, `status`, period, `addons[]` |
| `stripe_events` | Stripe webhook event log (idempotency / replay guard) |
| `personas` | Persona Engine — per-theme persona definitions (hard/soft rules) |
| `persona_judgments` | Persona Engine — Tier 3 judge verdicts on agent replies |
| `plugins` | Plugin catalog |
| `plugin_installs` | Per-user plugin installations |
| `referrals` | Referral tracking: `referrer_id`/`referred_id`, `bonus_fuel_sent` |
| `newsletter_subscribers` | Marketing newsletter signups |
| `station_invites` | Invites to a station (workspace) by email |
| `team_invites` | Team-member invites by email |
| `community_reports` | User reports on community/marketplace content (moderation input) |
| `audit_log` | Server-side audit events (`type`, `description`, `metadata` per user) |
| `mfa_recovery_codes` | Two-step recovery codes (SHA-256 hashes, `used_at`); service role only, written by `mfa-recovery` |
| `mfa_recovery_attempts` | Wrong recovery codes per account, for `use_mfa_recovery_code`'s 5-per-15-minutes limit; service role only |

> **`fuel_*` vs `token_*` vs `credit_*`:** there is ONE credit system at a time: the **token** model (`token_balances` + `token_transactions`) until the switch to billing by real tokens, then the **dollar** model (`credit_balances` + `credit_holds` + `credit_transactions`), per the "Billing by real tokens" section below. `fuel_usage` is NOT a credit system; it is per-call usage **telemetry** (one row per LLM call, written by `nice-ai`) feeding the Cost Tracker + Operations analytics. Do NOT re-add the dropped credit-imposters `fuel_purchases`, `fuel_transactions`, or `profiles.fuel_balance`.

## Mission Ontology (SSOT)
Locked 2026-04-23 after the mission/workflow audit. Four primitives, no overlap. Every new feature in this space MUST fit this model; if it doesn't, revise the ontology explicitly — don't smuggle a fifth primitive.

**Spaceship** — Orchestrator + crew. The worker pool for one Mission. No Mission exists without a Ship; no "solo agent" execution path.
- User-facing noun: **Project** in the default look (`nice`, `nice-dark`, `office`, `office-dark`); the sci-fi themes keep **Spaceship**. Copy reads it from `Terminology.label('spaceship', …)` (static HTML: `data-term="spaceship"`). Identifiers, routes, tables, `State`/localStorage keys and event names keep `spaceship`. The short noun "ship" is not user copy any more: **Ship** is the delivery destination (`#/ship`).
- Template: `spaceship_blueprints` (+ `ship_slots` for crew)
- Instance: `user_spaceships` (+ `user_ship_slots`)

**Mission** — Reusable template: *which Ship runs what plan, on what schedule, toward what outcome.* Templates only — not runs.
- Table: `missions`
- Key cols: `spaceship_id` (NOT NULL), `plan` (Workflow JSONB), `schedule` (cron JSONB, nullable), `outcome_spec`, `state`

**Workflow** — The DAG of steps a Mission executes. Always present; single-agent missions are 1-node workflows. Not a standalone primitive — lives inside a Mission.
- Stored inline as `missions.plan` JSONB
- Node types: `agent`, `approval_gate`, `pipeline`, `parallel`, `quality_loop`, `triage`, `condition`, `branch`, `loop`, `delay`, `webhook`, `notify`, `output`, `command` (dispatches a registered command-bus command via `ToolRegistry.execute`; `config.params` with `{{input}}` upstream binding)
- Executed by `WorkflowEngine` (sole executor)

**Run** — One execution instance of a Mission. Owns the lifecycle state machine.
- Table: `mission_runs`
- State machine: `queued → running → review → completed | failed | cancelled`
- Approval: `draft → approved | rejected`
- Key cols: `mission_id` (FK, NOT NULL), `spaceship_id` (FK, mirror for filtering), `plan_snapshot` (frozen at run time), `node_results`

**Schedule** — Cron trigger that creates Runs server-side.
- Stored as `missions.schedule` JSONB: `{ cron, tz, enabled }` — standard 5-field cron expression + IANA timezone
- Fired by the `tick_mission_schedules` pg_cron job (runs every minute); dedup floor stored in `missions.last_scheduled_run_at`
- No client-side scheduling — localStorage `MissionScheduler` is deleted

### Invariants (about Runs and Missions that exist)
- Every Run has a Mission (`mission_id` NOT NULL).
- Every Mission has a Spaceship (`spaceship_id` NOT NULL). The onboarding flow must ensure a Ship exists before any prompt that creates a Run.
- Every Mission has a Workflow (`plan` NOT NULL, minimum 1 node).
- `AgentExecutor` is the sole ReAct loop; invoked by `WorkflowEngine` for `agent` nodes.
- `MissionRouter` is deleted. Its delegation patterns (pipeline, parallel, quality-loop, triage, hierarchy) are WorkflowEngine node types.

### Chat surface tiers — which chats create Runs
NICE has five chat surfaces. Four intentionally bypass the Run primitive; one is full mission-grade. This is the current shape, not drift: the simpler patterns are correct for ephemeral surfaces and the ontology accommodates the split.

| Surface | Code path | Creates Run? | Lifecycle |
|---|---|---|---|
| **Mission-grade chat** (ship-level) | [prompt-panel.js:725](app/js/views/prompt-panel.js:725) → `MissionRunner.run` | ✅ | Full Run state machine, audit, cancel, analytics |
| **Agent-with-tools chat** | `@mention` in the prompt panel (→ `AgentExecutor.converse`), or a crew card's own chat (CrewView → `AgentExecutor.converse`, one conversation per card, cards answering at the same time) | ❌ | Request-response, `ship_log` persistence only |
| **NICE chat** (the app, NICE in the switch) | `#/`, `#/project/:id`, `#/chat/:id` → `NiceChatView` → `AgentExecutor.converse` with no tools, one step, the chat's finished turns as `opts.history` and no spaceship; a reply belongs to the module, not the page, so it lands while the user is elsewhere | ❌ | Request-response; projects, chats and messages persist in `ChatStore` (localStorage per account on this device; no server copy yet, no `ship_log` row) |
| **Space** (model cards, Blueprints mode) | `#/space` → `PromptPanel._sendToCards` → `_callEdgeLLM` once per selected model card, each with its own thread and abort signal (other routes without a ship: `_callDirectLLM`) | ❌ | Request-response, no persistence beyond message history (one flat list per conversation, tagged per model by `SpaceCards`) |
| **Code** (desktop app) | `#/code` → `CodeView` → `AgentExecutor.converse` with the `CodeTools` file, shell and browser tools, up to 30 steps a turn, tool turns kept in history (`keepToolTurns`) and no spaceship. Models are NICE's hosted ones (via `nice-ai`, needs sign-in) or ones on the user's own API key (`byo:<provider>:<model>`, called by the desktop app, no sign-in) | ❌ | Request-response; the conversation lives in memory only and goes when the folder changes or the app reloads (no `ship_log` row, since there is no spaceship) |

**Rationale for the split:** casual chat surfaces are latency-sensitive and ephemeral. Forcing a `mission_runs` INSERT before each LLM call adds round-trip latency and bloats the table with throwaway rows. Audit, cancel, and analytics features that depend on Runs apply only to mission-grade chat today, and that's currently fine — there's no user demand for cancel/audit/analytics on casual chat.

**Why Code has no Run:** Code works on a folder on the user's computer, not on a Project, so there is no Spaceship for a Mission or Run to belong to. Its agent reads, lists and searches the folder freely, and reads, scrolls and goes back in its browser; edits, writes, commands, opening a web page and clicking, typing or pressing keys on one go through ToolRegistry's review gate, which Code answers with an inline prompt (Allow, Always allow for the session, Deny) unless the permission mode (Ask before edits / Edit automatically / Bypass permissions) already covers them. "Always allow" for a command remembers its first two words, is not offered for shells, interpreters, wrappers or a flag as the second word (`CodeTools.canRemember`), and never covers a command with shell operators (`CodeTools.prefixCovers`); for a web page it covers the site (host and port, `CodeTools.siteOf`), opening its pages and acting on them, and Edit automatically never covers websites. The browser (`desktop/browser-host.js`) is one web page per window in its own Electron session, sandboxed with no preload, http and https only, no permissions or downloads; the desktop app draws it over the Browser tab, and the agent reads it through scripts in an isolated world. Each approved call carries its site, and the browser refuses it once the page is on another; clicks go only where their element is what sits at that point. Device APIs (Bluetooth, USB, HID, Serial) are off, and the app keeps its window drawing when covered (`disable-backgrounding-occluded-windows`, a battery cost) so the agent's clicks land while the user is in another app. The mode and allowances go back to Ask when the folder changes; a stopped turn keeps its finished tool calls in the history. Stop answers a waiting prompt no and kills the agent's running command (its run tag starts with `CodeTools.AGENT_TAG`); a model call already in flight can't be cut off, so the next message waits for it, and the working line says so. Nothing is recorded beyond the view and the recent folders list; when edits and commands need an audit trail, give Code a Run then. A folder joins that list only after the user picks it in the native folder dialog, and the page reopens an entry only by the id the desktop app gave it (the broad-folder warning runs again), so the page can never hand the app a path of its own.

**Future direction (when audit/analytics demand surfaces):** consolidate by adding server-side bookkeeping in `nice-ai` — get-or-create a singleton Mission per `(user_id, spaceship_id, agent_id)` and INSERT a `mission_runs` row per reply. Keeps the client surface unchanged, centralises the bookkeeping in one place that already authenticates the user and writes to Supabase. Not implemented today.

**Why the NICE chat has no Run:** Ben reset NICE on 2026-11-28 as a plain multi-model chat app apart from blueprints, so its chats belong to its own projects, not to a Spaceship, and a Mission or Run would need one. When its models start working together (the participant and mode steps), give the conversation its own server record then, not a `mission_runs` row per reply.

**Don't add a sixth chat surface without revising this table.** If a new path needs Run-level features, route it through `MissionRunner`. If it doesn't, document it here as a casual surface with rationale.

## Rarity Tiers & Access
Ranks, XP and achievements were removed 2026-10-28. Rarity stays as catalog data and display for now; a later pass removes it too.

- **No rank or rarity gates.** Every crew slot and every catalog blueprint is open to every user from day one. `ship_slots.min_class` is still stored and tints the card art, but gates nothing.
- **Crew capacity**: a spaceship's `crew_roles` define up to 12 slots (`BlueprintUtils.MAX_SHIP_SLOTS`); `BlueprintUtils.getSlotTemplate` is the per-ship authority.
- **Pro's capacity perk is running more than one active spaceship at once (Free = 1 active spaceship)**, enforced by `Subscription.getActiveShipLimit` via `Blueprints.canActivateNewShip`.
- **Computed rarity**: an agent without a stored rarity gets one from `BlueprintUtils.calcAgentRarity` (tools, model tier, type, memory, temperature). It never computes Mythic.
- **Ship rarity tier model** (locked 2026-05-26): Each tier has a distinct *voice* and *purpose*. Apply this gate before assigning a rarity to any new ship.
  - **Common + Rare**: real-business starters, so users can immediately run actual businesses. Single-operator (Common) and small-team (Rare) verticals. Examples: Galley, Salon, Studio, Gym (Common); Loft, Practice, Brokerage, Chambers (Rare).
  - **Epic**: real-world company examples (NVIDIA, SpaceX, Apple, Amazon, etc.) plus the multi-line **Founder's Office** archetype. The "learn from the best" tier.
  - **Legendary**: sci-fi IP for marketing and aspiration (Enterprise, Serenity, Galactica, etc.). Not a real-business utility tier. Crew can be bespoke or umbrella reskins; characters are NOT required to be ship-exclusive.
  - **Mythic**: apex sci-fi IP. Qualifies only if it (a) is apex-tier, the top of the catalog, (b) ships **bespoke crew** with their own `agent_blueprints` rows, voices, LLMs, and rarities (no umbrella reskins), and (c) tags crew with `<slug>-exclusive` so each member is filtered out of every other ship's slot dropdown. Reference implementations: The Matrix, The Heart of Gold.
- **Crew rarity rules** (locked 2026-06-01): apply to the catalog crew of every **Legendary** and **Epic** ship.
  - **Floor**: no Common crew. Rare is the lowest crew rarity on both tiers. Common/Rare business ships are exempt; their umbrella crew stay Common.
  - **Legendary marquee**: every Legendary ship has at least 3 Legendary crew, the captain plus two marquee mains (e.g. Enterprise-A: Kirk / Spock / Scotty; Enterprise-D: Picard / Riker / Data). Remaining crew span Epic and Rare: Epic covers the bespoke secondary mains plus two standout supporting characters per ship; the rest of the umbrella supporting cast is Rare. Target shape ≈ 3 Legendary / 4–5 Epic / 4–5 Rare.
  - **Epic spread**: each Epic company ship is one Epic lead plus its senior operating circle at Epic (COO / CFO / CSO, or the Founder's Office equivalents), the rest of the C-suite Rare. Shape ≈ 4 Epic / 8 Rare.
  - **Mechanism**: a per-slot `ship_slots.rarity` override; the client reads `slot.rarity ?? agent.rarity`. Needed because most Common crew are backed by **shared umbrella agents** reused across the business ships, so their rarity can't be raised on the agent itself. Bespoke crew carry rarity on their own `agent_blueprints` row, so marquee promotions edit the agent directly.
- Custom blueprints start Common.
- Owned ships always load: they hydrate from `user_spaceships` and bypass `activateShip`, so only the active-spaceship cap applies to NEW activations.

## File Architecture
```
├── index.html              # Front page (static; forwards signed-in users, #/ links and auth callbacks to /app/)
├── assets/
│   └── logo.svg            # Vector logo
├── public/
│   ├── css/
│   │   ├── theme.css       # Skin engine + shared tokens (loaded by the app)
│   │   └── landing.css     # Front page styles (mirrors theme.css tokens)
│   └── js/
│       └── app.js          # Marketing site JS — theme switcher, telemetry, HUD
├── app/                    # NICE™ SPA Dashboard
│   ├── index.html          # SPA shell (script tags in dependency order)
│   ├── manifest.json       # PWA manifest
│   ├── sw.js               # Service Worker (version CI-auto-stamped; offline, periodic sync, push)
│   ├── css/
│   │   └── app.css         # NICE component styles
│   └── js/
│       ├── nice.js         # Main orchestrator (init, auth, routing, error handling)
│       ├── lib/            # Shared IIFE modules
│       ├── views/          # View modules (one per route)
│       └── __tests__/      # Vitest test files
├── supabase/
│   └── migrations/         # DB migrations (edge function source is proprietary, not in repo)
├── e2e/
│   └── smoke.spec.js       # Playwright E2E smoke suite
├── desktop/                # Electron desktop wrapper
├── .github/workflows/
│   └── ci.yml              # GitHub Actions (vitest + playwright, strict)
├── package.json            # npm config
├── vitest.config.js        # Unit test config
├── playwright.config.js    # E2E config (60s timeout, 15s expect)
└── CLAUDE.md               # This file
```

## Skin System
Skins are applied via the `Skin` module. Base theme uses CSS custom properties on `<html>`.

| Skin | Aesthetic | Source |
|------|-----------|--------|
| NICE (default) | Monochrome: black, white, neutral grays; color only as indicator dots; no reactor. `nice` light + `nice-dark` | Built-in |
| HAL-9000 | Sci-fi red/dark HUD | Built-in |
| The Grid | Electric blue TRON grid | Built-in |
| The Matrix | Digital rain green, terminal | Built-in |
| LCARS | Star Trek modular, pastels | Built-in |
| J.A.R.V.I.S. | Holographic blue HUD, arc reactor | Built-in |
| Cyberpunk | Neon pink/cyan, dark | Built-in |
| RX-78-2 | Gundam blue/red military | Built-in |
| 16-BIT | Retro pixel art, gold/navy | Built-in |
| The Office | Light/warm corporate, real-world terminology | Built-in |
| The Office (dark) | Dark variant of The Office | Custom |

### Skin CSS Variables
- `--bg`, `--bg-alt` — background colors
- `--text`, `--text-muted` — text colors
- `--accent`, `--accent2` — primary/secondary accent
- `--border`, `--border-hi` — borders
- `--panel-bg`, `--panel-border` — panel styling
- `--glow`, `--glow-hi` — glow/shadow effects
- `--font-h`, `--font-b`, `--font-m` — heading/body/mono fonts
- `--radius` — border radius
- `--dot-stop`, `--dot-go`, `--dot-busy`, `--dot-info` — indicator dot colors, defined for NICE only in `theme.css`; every use outside a NICE-scoped rule reads `var(--dot-go, <the color it had before>)` so other themes keep their exact dots, while NICE-scoped rules use the token directly

### NICE theme is monochrome (decided 2026-10-30)
The founder's rule: everything in `nice` and `nice-dark` is black, white or a neutral gray (no blue-tinted grays), and color appears **only as small indicator dots**:

| Dot | Token | Means |
|-----|-------|-------|
| Red | `--dot-stop` | no, stop, cancel, error, rejected |
| Green | `--dot-go` | go, ready, done, approved, connected |
| Orange | `--dot-busy` | working, waiting, needs attention |
| Blue | `--dot-info` | info, neutral highlight |

- `--accent` is ink (`#0a0a0a` light, `#fafafa` dark). Primary buttons, active nav, selected chips, links, focus rings, toggles, checkboxes (`accent-color`) and `::selection` all read black/white. Sapphire no longer applies to NICE's UI.
- A status that other themes paint with color is ink plus a dot in NICE. Use the shared `.status-dot` + `.dot-g` / `.dot-r` / `.dot-a` / `.dot-i` (go / stop / busy / info), or a component dot. Every use outside a NICE-scoped rule reads `var(--dot-*, <fallback>)`, and the fallback is what every other theme shows, so a new dot never changes them; NICE-scoped rules use the token directly. Never color text, fills or borders for status in NICE.
- NICE-only tokens live in one block in `app.css` (the CORE theme section): the status inks (`--color-success/error/warning/info` map to `--text`), `--on-accent` (text on an accent or status fill; `#fff` elsewhere), `--tint` (neutral hover wash), `--mono` / `--mono-ink`, and `--mono-line` (decorative frames, gray in NICE). Text on an ink fill must use `--on-accent` / `--mono-ink`, never `#fff`: in nice-dark the ink is near-white.
- **`--mono` convention.** Base CSS and inline styles that paint a decorative color (rarity, category, provider, tier) write it as `var(--mono, #hex)`, and text on that fill as `var(--mono-ink, #fff)`. Only NICE defines `--mono`, so NICE renders ink and every other theme keeps its exact hex. Use the same pattern for any new colored literal outside a theme-scoped rule. Text links in NICE are ink with an underline (`a:not([class])`), since color can't mark them.
- Blueprint cards are monochrome in NICE too (frames, rarity badges, card art via CSS `fill`/`stroke` overrides); the badge text still names the rarity. Integration logos render grayscale.
- **No reactor in NICE.** `reactor:false` on both NICE entries in `THEMES`; `CoreReactor` never shows it while a reactor-less theme is active and re-evaluates on every `Theme.set`. The sci-fi themes keep theirs.
- Left in color on purpose: the theme picker swatches (`.db`, `.tc-dock-swatch`, skin previews show each theme's own color), the Google and Microsoft sign-in logos (provider branding), the Operations mission-status donut (canvas chart, open question), and the `.d-*` theme dots.

### Skin Switching
- Persisted in `localStorage` key `ns-theme`
- Theme Creator view (`#/theme-editor`) for custom skins

## Typography System (SSOT: `:root` in `app/css/app.css` + `public/css/theme.css`)

**Rule of thumb:** if you're about to write `font-size:`, `text-transform:`, `letter-spacing:`, or `font-weight:` with a raw value, stop — use a token. New raw values are bugs, not features.

### Type scale (minor third, 1.2×)
| Token | Size | Use for |
|-------|------|---------|
| `--text-3xs` | 0.5rem / 8px | Dense chrome micro only (stat label, count badge); not prose |
| `--text-2xs` | 0.625rem / 10px | Dense chrome only (meta, type line, role/scope chip); not prose |
| `--text-xs` | 0.6875rem / 11px | Overline, caption, meta, stat chip |
| `--text-sm` | 0.8125rem / 13px | Secondary UI chrome, sidebar labels, buttons |
| `--text-base` | 0.9375rem / 15px | Body default, form inputs, list items |
| `--text-md` | 1.0625rem / 17px | Lead paragraph, emphasized body |
| `--text-lg` | 1.25rem / 20px | Section title, card title |
| `--text-xl` | 1.5rem / 24px | Page title |
| `--text-2xl` | 2rem / 32px | Hero, in-app |
| `--text-3xl` | `clamp(2.25rem, 4vw, 3rem)` | Marketing display only |

**Micro-chrome tier (`--text-2xs` / `--text-3xs`):** dense UI chrome only: stat labels, count/notification badges, role/scope/type chips, timestamps, overlines. **Not for prose;** prose still floors at `--text-xs` (11px). These tokens ratify the ~92 sub-11px values the app already shipped (the original "11px floor for everything, sub-11px only in cards" stance was never honored in non-card chrome). In review, a sub-`--text-xs` literal outside a card selector, this micro tier, or a glyph/icon is still a bug. Labels already below the 8px `--text-3xs` floor stay raw (the schematic diagram cluster `.sch-slot-*` / `.schematic-*` and `.ship-slot-max`); you cannot tokenize below the floor without growing them.

### Role tokens
- **Weights:** `--fw-regular` (400), `--fw-medium` (600), `--fw-bold` (700). Drop 500 and 800.
- **Line heights:** `--lh-tight` (1.15, display), `--lh-snug` (1.35, titles/buttons), `--lh-base` (1.55, body).
- **Tracking:** `--tracking-display` (-0.01em, hero), `--tracking-normal` (0), `--tracking-caps` (0.08em, tight chrome caps). Marketing-display eyebrow scale (`theme.css` only): `--tracking-caps-wide` (0.12em, standard eyebrows + telemetry labels), `--tracking-caps-wider` (0.2em, display eyebrows: section labels, hero eyebrows, footer headings, wordmarks). App chrome uses `--tracking-caps`; the wide tiers are for the marketing surface. Wordmark lockup tracking (`site.css` only): `--tracking-wordmark` (0.4em) is the canonical NICE SPACESHIP lockup spacing (nav, footer, pricing eyebrow). The in-app `.app-brand-text` ("NICE") is intentionally tighter at `--tracking-caps` (0.08em), a separate brand treatment.
- **Font families (theme-driven):** `--font-h` (display/titles), `--font-b` (body/UI), `--font-m` (monospace, code/telemetry only). `--font-brand` is the brand wordmark.

### Case rules (follow modern SaaS — Linear/Stripe/Notion/Figma)
- **Sentence case** — default for buttons, labels, body, empty states, nav items, form labels, links. "Create project", not "Create Project" or "CREATE PROJECT".
- **ALL CAPS (`text-transform: uppercase` + `--tracking-caps`)** — reserved for the **overline** role only: eyebrow labels, stat chips, badges. Requires `--text-xs` and `--fw-bold` or `--fw-medium`. Never use on anything ≥ `--text-base`. One exception, from the April 2026 look Ben chose for the NICE chat (2026-11-28): its outlined call to action (`.nc-cta`, "New project") is spaced capitals at `--text-xs` with `--tracking-caps-wide`. Every other button stays sentence case.
- **Title Case** — page titles, product/feature names, proper nouns only ("NICE SPACESHIP", "Bridge", "Captain's Log", "Gemini 2.5 Flash"). Do NOT title-case arbitrary headings.
- **Banned:** `text-transform: capitalize`. Produces "An Agent Of The Fleet" which no style guide blesses. Fix the source string instead.

### Font families per theme
- **Maximum 2 families per theme** — one display (`--font-h`), one body (`--font-b`). Mono only where genuinely mono (code, terminal, telemetry). Cap at 3 total.
- Per-theme differentiation comes from the **display** font, not from stacking extra weights or sizes. Body should stay readable in every theme.

### How to apply a token
```css
/* Correct */
.blueprint-tile-title { font-size: var(--text-lg); font-weight: var(--fw-bold); line-height: var(--lh-snug); }
.eyebrow        { font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); font-weight: var(--fw-bold); }

/* Wrong — raw values */
.blueprint-tile-title { font-size: 1.2rem; font-weight: 700; }
.eyebrow        { font-size: .65rem; text-transform: uppercase; letter-spacing: .1em; }
```

### Card exemption (visual artifacts, not prose)
`.blueprint-card`, `.blueprint-tile`, `.agent-card`, `.spaceship-card` and their compact/mini/grid variants are **visual artifacts** (TCG-style collectibles), not prose. They use a card-scoped mini-scale declared at `:root` alongside the prose scale. The prose `--text-xs` (11px) floor **does not apply**.

**Card tokens (6):**
- `--card-text-name` 1.1rem (~17.6px) — primary card title
- `--card-text-name-sm` 0.875rem (14px) — secondary card title (tile, agent, ship, compact)
- `--card-text-stat` 0.875rem (14px) — stat value
- `--card-text-body` 0.75rem (12px) — flavor, description, capability chip
- `--card-text-meta` 0.625rem (10px) — subtitle, type line, rarity, role, category
- `--card-text-micro` 0.5rem (8px) — marquee, stat label, footer serial, mini badge — **FLOOR**

**Rules:**
- Use card tokens **only inside card selectors** (`.blueprint-card*`, `.blueprint-tile*`, `.agent-card*`, `.spaceship-card*`). Never use them for prose, sidebars, modals, forms.
- Never introduce raw card font-sizes — use the token. In review, if you see a sub-`--text-xs` literal *outside* a card selector, flag it.
- Floor is **0.5rem (8px)**. Do not add values below it. If a card element doesn't fit at micro, shrink the element or the container — don't shrink the type.
- Themes may change `font-family`, `color`, `border`, `background`, `glow/shadow` on cards. Themes must **not** change `font-size`, `font-weight`, `letter-spacing`, or `text-transform`.
- `text-transform: capitalize` is banned on cards same as prose — fix source strings.

## NICE™ SPA Architecture

### Module Pattern
All NICE JS modules use the IIFE pattern for browser compatibility (no build step):
```javascript
const ModuleName = (() => {
  // Private state and functions
  return { /* public API */ };
})();
```
Modules are loaded via `<script>` tags in `app/index.html` in dependency order.

### Lib Modules (`app/js/lib/`) — 74 modules
| Module | File | Purpose |
|--------|------|---------|
| `State` | `state.js` | Pub/sub state store: `get/set/setBatched/on/off` |
| `SB` | `supabase.js` | Supabase client wrapper: `db()`, `auth()`, `client` |
| `Router` | `router.js` | Hash router with param extraction & page transitions; sole owner of main-nav highlighting (`.active` + `aria-current`), `syncNav()` after a `replaceState` |
| `Utils` | `utils.js` | Shared utilities (esc, debounce, format, Captain's Log stardate) + `KEYS` constants |
| `Markdown` | `markdown.js` | Reply rendering (`render`) shared by the NICE chat, Code, Space and the crew cards: fenced code held aside, everything else escaped first, http/https links only. Styles: the Markdown block in `app.css` (`.monitor-link`, `.monitor-code-block`, `.monitor-inline-code`, `.monitor-h`) |
| `BlueprintUtils` | `blueprint-utils.js` | SSOT: rarity colors + computed agent rarity, slot labels + max slots, card-art ship classes, categories; crew labels shared by CrewView and the Schematic (`crewIdentity`, `crewRoleLabel`, `capabilityLabel`) |
| `AuditLog` | `audit-log.js` | Persistent event logging (max 500 FIFO) |
| `DataIO` | `data-io.js` | Export/import all NICE data as JSON |
| `ActivityFeed` | `activity-feed.js` | Live event stream from Supabase realtime |
| `Notify` | `notify.js` | Toast notifications, badge API |
| `CommandPalette` | `command-palette.js` | Cmd+K fuzzy search overlay |
| `Keyboard` | `keyboard.js` | Global keyboard shortcuts & chord system |
| `McpBridge` | `mcp-bridge.js` | Bridges MCP connections to ToolRegistry |
| `ToolRegistry` | `tool-registry.js` | Central registry for agent tools |
| `SafeExpr` | `safe-expr.js` | Parser for the calculator tool's arithmetic and workflow `condition` / `branch` expressions; never eval / `new Function` (the site's CSP and the desktop app's forbid them) |
| `AgentExecutor` | `agent-executor.js` | ReAct loop: LLM → tool calls → observations. Runs only the tools the agent was given (`opts.tools`, else its capability's, else connected MCPs): a call for any other tool gets an error result and never runs, and with no tools a reply is never parsed for actions. `converse({ keepToolTurns })` keeps each turn's tool calls and results in the history (Code). A tool's `__images` (data URLs, e.g. `browser_screenshot`) go to the model as image parts after the tool results; each call sends the latest two, and a model without `vision` (ModelCatalog; own-key models are judged by the desktop host) gets a note instead |
| `CodeTools` | `code-tools.js` | The Code agent's tools over `window.NiceDesktop.code` and `.browser` (desktop only): `read_file`, `list_files`, `search_files`, `browser_read`, `browser_screenshot`, `browser_scroll`, `browser_back`, `browser_console` run freely; `edit_file`, `write_file`, `run_command`, `browser_open`, `browser_click`, `browser_type`, `browser_press_key` are side effects that ask first in review mode. Also `describe` (words for a call) and `commandPrefix` / `isSimpleCommand` / `canRemember` / `prefixCovers` (what an "Always allow" covers) |
| `AgentMemory` | `agent-memory.js` | Agent memory and context management |
| `AttachmentUtils` | `attachment-utils.js` | SSOT for prompt-panel attachment classification + size caps + fallback rules (unit-testable without the full panel) |
| `MissionRunner` | `mission-runner.js` | Long-running mission lifecycle management; review decisions (`approveRun`, `rejectRun`, `isResumableGate`) shared by the mission detail page and the crew view |
| `ShipLog` | `ship-log.js` | Agent conversation persistence to Supabase |
| `ShipBehaviors` | `ship-behaviors.js` | Spaceship behavior definitions |
| `ShipTemplates` | `ship-templates.js` | Pre-built spaceship templates |
| `LLMConfig` | `llm-config.js` | Model selection from enabled_models state; the models this user can use (`available`: switched on ∩ the plan can run (`planAllows`), then own-key models, never NICE Auto) and their names (`label`, `provider`, `poolLabel`), shared by the NICE chat's model menu and Space's cards |
| `ModelIntel` | `model-intel.js` | Learns optimal models from mission history |
| `Blueprints` | `blueprints.js` | Blueprint catalog with Supabase sync + sharing; the user's ships (`getUserShips`, `getCurrentShipId`) and a ship's crew in slot order (`getShipCrew`) |
| `BlueprintMarkdown` | `blueprint-markdown.js` | Markdown rendering for blueprint descriptions |
| `CardRenderer` | `card-renderer.js` | Unified blueprint card template renderer |
| `CrewDesigner` | `crew-designer.js` | Describe → Design → Deploy crew builder |
| `CrewGenerator` | `crew-generator.js` | AI crew generation from business description |
| `CommunityPublish` | `community-publish.js` | Community publish/unpublish modal + submission state wiring shared by agent + spaceship detail views |
| `QualityGate` | `quality-gate.js` | Blueprint quality validation |
| `BrowserTools` | `browser-tools.js` | Agent web browsing via browser-proxy edge function |
| `MediaTools` | `media-tools.js` | Image/video generation tools for agents |
| `ContentQueue` | `content-queue.js` | The Outbox's data: mission runs with an approval state plus local drafts. Loaded at sign-in and kept live (`watch`) for the badge and Home; `approve`/`reject` route runs in review through `MissionRunner` so every surface approves the same way |
| `VirtualFS` | `virtual-fs.js` | Virtual file system for agent file operations |
| `Skin` | `skin.js` | Skin system (CSS variable overrides) |
| `Stacks` | `stacks.js` | Curated LLM bundle definitions for Stack Picker |
| `StripeConfig` | `stripe-config.js` | SSOT for Stripe product/price/payment-link IDs |
| `TokenConfig` | `token-config.js` | SSOT for token pool definitions and pricing |
| `Onboarding` | `onboarding.js` | Onboarding funnel analytics (6 instrumented events) |
| `Subscription` | `subscription.js` | Stripe subscription management |
| `WorkflowEngine` | `workflow-engine.js` | Multi-step workflow execution |
| `AuthModal` | `auth-modal.js` | Sign-in/sign-up modal |
| `Favorites` | `favorites.js` | Sidebar favorites management |
| `QuickNotes` | `quick-notes.js` | Ephemeral note-taking |
| `SetupWizard` | `setup-wizard.js` | First-run onboarding wizard |
| `ShipSetupWizard` | `ship-setup-wizard.js` | Spaceship activation wizard |
| `PromptBuilder` | `prompt-builder.js` | System prompt construction |
| `PreviewPanel` | `preview-panel.js` | Content preview rendering |
| `UpgradeModal` | `upgrade-modal.js` | Subscription upgrade prompts |
| `OfflineQueue` | `offline-queue.js` | Queue actions when offline |
| `RateLimiter` | `rate-limiter.js` | Client-side rate limiting |
| `CoreReactor` | `core-reactor.js` | Centerpiece reactor mount + state machine + audio-analyser pipeline; every theme registers its own core markup against it (`reactor:false` opts out, as NICE does). Visibility gated via `setVisible(bool)` (toggles `html.reactor-visible`), which never shows it while the active theme has no reactor; `paint()` (called by `Theme.set`) re-evaluates on every switch. Router default-hides on every route change, views opt in on render (Space / Schematic / SpaceshipDetail) |
| `CoreVoice` | `core-voice.js` | Theme-pluggable TTS router — resolves per-theme voice config and calls `nice-tts`, drives `CoreReactor` during playback |
| `DefaultCore` | `default-core.js` | Fallback reactor SVG (concentric pulsing rings) for themes without a custom core markup |
| `JarvisHUD` | `jarvis-hud.js` | SSOT for JARVIS arc reactor + HUD ring markup, shared by the prompt panel and Schematic center column |
| `HalCore` | `hal-core.js` | HAL-9000 camera-eye centerpiece reactor — mountable core markup, sibling of `DefaultCore`/`JarvisHUD` |
| `AgentActivity` | `agent-activity.js` | In-memory pub/sub for "is this agent working?" signals — drives the schematic status node (idle/recent/active) |
| `LLMActivity` | `llm-activity.js` | In-memory pub/sub for "an LLM call is in flight" signals. Handle-pairing only (no polled flag) — drives the elapsed-seconds chip above the prompt panel |
| `CrewMatcher` | `crew-matcher.js` | Resolves a spaceship's `crew_roles` + `crew_overrides` spec into a `slot_assignments` map at activation |
| `ShipSlots` | `ship-slots.js` | SSOT for slot assignments via `public.user_ship_slots` after Phase C.1 (`fetchForShips` / `setForShip` replace-all / `setSlot` upsert / `clearSlot` / `deleteForShip`) |
| `ModelCatalog` | `model-catalog.js` | SSOT for the AI-model presentation layer — display name, provider, provider colors (`providerColor`, frames crew cards), speed/quality bars, marketing copy |
| `Terminology` | `terminology.js` | SSOT for theme-aware noun labels — per-theme overrides for `mission`/`agent`/`spaceship`/`crew`/`captain`. Default `spaceship` noun is **Project** and `captain` is **Lead**; the sci-fi themes (hal-9000, grid, matrix, lcars, jarvis, cyberpunk, rx-78-2, 16bit) override them back to Spaceship and Captain; Office says Assignment for `mission` |
| `DocsContent` | `docs-content.js` | SSOT for in-app Documentation hub content (consumed by `docs.js`) |
| `Roles` | `roles.js` | SSOT for the role vocabulary backed by `public.roles` (17 rows). `Roles.getRequiredTags(slug)` drives mission dispatch's role→capability-tags match; SEED constant mirrors the seed migration for offline/test/early-boot |
| `OwnKeys` | `own-keys.js` | SSOT for models on the user's own API keys (desktop app, `window.NiceDesktop.llm`): ids `byo:<provider>:<model>`, the provider model lists, which ones are switched on for Space, chat and agents (`Utils.KEYS.ownModels`, this computer only), the call (`chat`), which own-key models search the web with (`canSearch`, mirroring `desktop/llm-host.js` `searchKind`), and the API keys dialog shared by Code and AI Models (`openKeys`). Fires `OwnKeys.EVENT` on changes |
| `ChatStore` | `chat-store.js` | SSOT for the NICE chat app's projects, chats (in a project or loose) and messages, one record per account on this device (`Utils.KEYS.chats(userId)`, guests their own). A chat takes its first prompt as its title; deleting a project takes its chats; a reply a closed page left pending reads as stopped on the next load. Fires `ChatStore.EVENT` on every change, also for a change from another tab |
| `SpaceCards` | `space-cards.js` | SSOT for Space's model cards: which models get a card (`LLMConfig.available`), the selection the prompt goes to (`selected`/`toggle`, persisted in `Utils.KEYS.spaceCards`, defaults to the free model), live per-card state, approvals a card is waiting on (`requestApproval` / `answer`), each card's thread inside the flat conversation (`threads`, `historyFor`; `tagLegacy` puts pre-card conversations on the card of the model that answered, or the default card), and NICE's own replies that sit on no card (`offCard`) |
| `TwoStep` | `two-step.js` | Two-step sign-in (Supabase TOTP), copied from La Forge, which owns it and turns it on and off. Here it only asks for the code: `gate` holds every session that owes one, which the database (`mfa_required` policies) and the edge functions refuse anyway |

### View Modules (`app/js/views/`) — 30 views
Main nav (Ben, 2026-11-28: NICE starts over as a plain chat app, apart from blueprints): the sidebar header has the open / close toggle on the left and a **NICE / Code** switch on the right (Blueprints came off it 2026-11-28 while it is reworked; the account menu still opens it); a page belongs to the mode it was opened in, and pages of no mode (Settings, Profile, Wallet…) keep the last one. **NICE** (`#/`) lists its **Projects**, each with its chats under it, then the loose **Chats**, each heading with a round + (a new project opens its page with its name ready to type in place); every row's dot button opens its menu (a project: New chat, Rename, Delete; a chat: Rename, Delete). **Code** lists Code's recent folders (each with Show in Finder and Remove from list). **Blueprints** (`#/blueprints/home`, the old Home) lists the user's spaceships, "projects" in the default look (each row: Diagram, details, Remove), as the sidebar did before. The look follows the April 2026 one Ben picked (commit 720af8cc): a near-black page with a faint dot grid in NICE, hairline borders, a centred greeting over an outlined spaced-caps button, and the prompt in one rounded box with its controls on a row under the text. Phones keep the NICE mark on their top bar; the phone tab bar holds Team and Blueprints. **Blueprints** (`#/blueprints`) is also a row in the account menu above Connections, with **Themes** (opens the theme panel) above it. Space (`#/space`), Ship (`#/ship`) and the saved-chats list are out of the menu, reached from the Blueprints Home ("Ask anything", "Review") and the command palette. Direction (Ben, 2026-10-30): the default look becomes a plain application, with sci-fi and spaceship imagery and wording kept to the optional themes (The Matrix, HAL-9000, and so on). Next for the NICE chat (Ben, 2026-11-28): several models in one chat (chips in the prompt bar, @mention), then modes (Solo, Compare, Roundtable, Conductor), then project-wide instructions and files.

| View | File | Route(s) | Title |
|------|------|----------|-------|
| `NiceChatView` | `nice-chat.js` | `#/`, `#/project/:id`, `#/chat/:id` (NICE in the sidebar header's switch) | Chat (the NICE app: `#/` greets and starts a loose chat, a project's page lists its chats and starts one in it, a chat shows its thread with each reply labelled by its model. The prompt bar is the April 2026 one: text over a hairline, + to add files (picked, dropped or pasted; up to `AttachmentUtils.MAX_COUNT`, sent with that prompt only, the chat saving just their names; a model that can't read one says so before sending), the model menu (`LLMConfig.available`, the pick saved on the chat and as the next chat's in `Utils.KEYS.chatModel`), a press-and-hold mic that speaks into the box (Web Speech; not in the desktop app, which has no speech service) and send or stop. The globe turns on web search: the model searches with its own provider's tool (nice-ai's `web_search`: every NICE model but Nemotron and Kimi, GPT-6 and Grok through their Responses API; `ModelCatalog`'s `search` flag; own-key models through the desktop host's own search on the user's key, `OwnKeys.canSearch`), the pages it cited show under the reply with Google's Search suggestions in a sandboxed frame, and pages the user links are read through browser-proxy (`ChatBrowse`), sent with the prompt as data and kept on the message (`ChatStore` pages), so follow-up questions still have them. A source or a page a reply read opens in the Browser panel: the shared browser in the desktop app, its text read through the server on the website. A model that can't search says so. NICE's own models need a sign-in (the text stays in the box); a failed reply says why and offers Retry; Stop drops a reply that lands after it) |
| `HomeView` | `home.js` | `#/blueprints/home` (no link while Blueprints is reworked, 2026-11-28; the account menu's Blueprints opens the catalog, `#/blueprints`) | Home (the Blueprints landing: what needs you from AlertCounts, your projects from `Blueprints.getUserShips`, and two ways to start) |
| `ChatView` | `chat.js` | `#/space` (`#/chat` forwards) | Space (the main workspace: rows of compact model cards, as tall as what they hold up to a cap, one per model the user switched on that their plan can run, above the global prompt panel. A card shows its model's latest exchange in the current conversation, a status dot (go / busy / stop) and "Show all" for the whole thread. Clicking a card adds it to the prompt or takes it out; the prompt goes to every selected card in parallel, one card by default (Gemini 3.5 Flash-Lite). The panel shows "To …" in place of the model dropdown here. A failed card offers Retry, even while other cards are still answering (billing failures link the Wallet); a command a reply asks for ([EXEC] in review mode) waits for Approve / Deny on that card, a new prompt to the card skips it, and a reply from a multi-card send runs no command but says so on its card. Cards are the models; the monitor stays NICE's own voice (agents, slash commands, navigation, missions): a card send closes it, a reopened chat holding such replies opens it, and "Show full chat" brings it back. Themes with a reactor keep it in a slot above the cards) |
| `CodeView` | `code.js` | `#/code` (Code in the sidebar header's NICE / Code switch) | Code (desktop app only: one folder on the user's computer, a conversation with its prompt bar on the left and a closable Files / Terminal / Browser panel on the right, which browses the folder and runs commands through `window.NiceDesktop.code`; the Browser tab shows the web page the user and the agent share (`window.NiceDesktop.browser`), with back, forward, reload and an address bar. The agent works through `AgentExecutor.converse` with `CodeTools`: it reads the folder on its own and asks in the conversation before it edits a file or runs a command; the key button opens API keys, and the models of each provider with a key join NICE's in the model picker; the prompt bar holds the permission mode and the model, tool calls show as step lines and a running command's output shows under the working line. The sidebar lists the folders Code has opened, which the desktop app keeps (`desktop/recent-folders.js`, at most 20 in its data folder); a row reopens one by its id through `CodeView.openRecent`. On the website the page says Code runs in the desktop app) |
| `CrewView` | `crew.js` | `#/crew` (`?ship=<id>` picks the spaceship) | Crew (one card per crew member framed in its model's provider color: role, model, tools, live status, a model menu (the user's own agents: NICE Auto plus the models they can run; the pick is saved to the agent everywhere), and its own chat window: the conversation from ShipLog plus what was sent from the card, replies in place, Stop, approvals on the card, Show all opening the card across the row; cards work at the same time. A team request from the bottom prompt ("To the team" there, no model menu) runs through MissionRunner; its rows carry `logMeta` (the lead's `lead_round` handoff/summary, each brief's `asked_by`), so the lead's card shows the request, who it asked and the summed-up answer, and each member's card the lead's brief and its report. Plus recent runs and an approval bar for runs in review) |
| `OutboxView` | `outbox.js` | `#/ship` (`?tab=approved\|rejected`, `?item=<id>`, `?view=week`; `#/outbox` forwards) | Ship (where finished work goes out; everything the crew made: Needs you / Approved / Rejected tabs, the list beside the open item at ≥1024px and taking turns below, approve / edit / reject / copy / export, and a week view where dragging an item to another day saves it. Approvals go through `ContentQueue.approve`, which hands runs in review to `MissionRunner`) |
| `BlueprintsView` | `blueprints.js` | `#/bridge`, plus `#/blueprints` (titled Blueprints; `#/library` forwards) from the main nav | Bridge (tabs: Schematic / Blueprints / Missions / Operations / Log; old `?tab=outbox` links redirect to `#/ship`; Blueprints sub-tabs: Projects (spaceships) / Agents / Active / Workshop. Projects + Agents are pure catalogs; community blueprints mix into the same browse, discriminated by a COMMUNITY badge and a Source filter pill All/Official/Community. Active shows user's deployed projects + agents in two labeled sections. Workshop is custom builds + imports — only surface where "+ Create" / "Import Blueprint" buttons appear.) |
| `DocsView` | `docs.js` | `#/docs` ("Get help" in the account menu; old `#/bridge?tab=documentation` links forward) | Documentation |
| `AgentDetailView` | `agents.js` | `#/bridge/agents/:id` | Agent Detail |
| `AgentBuilderView` | `agent-builder.js` | `#/bridge/agents/new` | Agent Builder |
| `SpaceshipDetailView` | `spaceships.js` | `#/bridge/spaceships/:id` | Project Detail (Spaceship Detail in sci-fi themes) |
| `SpaceshipBuilderView` | `spaceship-builder.js` | `#/bridge/spaceships/new` | Project Builder (Spaceship Builder in sci-fi themes) |
| `SchematicView` | `schematic.js` | (embedded in BlueprintsView; linked as the crew view's Diagram, `#/bridge?tab=schematic`) | Schematic |
| `MissionsView` | `missions.js` | (embedded in BlueprintsView) | Missions |
| `MissionComposerView` | `mission-composer.js` | `#/missions/new` | Mission Composer (prompt-driven authoring; emits to `missions` table + enqueues a `mission_runs` row) |
| `AnalyticsView` | `analytics.js` | (embedded in BlueprintsView) | Operations |
| `AuditLogView` | `audit-log.js` | (embedded in BlueprintsView; serves Bridge "Log" tab) | Activity log (Captain's Log in sci-fi themes) |
| `ShipLogView` | `ship-log-view.js` | (embedded in SchematicView) | Ship's Log |
| `SecurityView` | `security.js` | `#/security` | Security (the overview alone; old `?tab=integrations\|models\|vault` links and OAuth returns forward to Connections, `?tab=wallet` to `#/wallet`) |
| `ConnectionsView` | `connections.js` | `#/connections` (`?tab=integrations\|models`; `#/integrations`, `#/vault` forward) | Connections (the account menu's Connections, its own page since 2026-11-30; "Get apps and extensions" folded into it). Tabs: Connections and Models |
| `IntegrationsView` | `integrations.js` | (Connections tab of ConnectionsView; OAuth returns to `#/connections`) | Connections |
| `VaultView` | `vault.js` | (Models tab of ConnectionsView) | AI Models |
| `WalletView` | `wallet.js` | `#/wallet` (the account menu's Usage) | Wallet |
| `SettingsView` | `settings.js` | `#/settings` | Settings |
| `ProfileView` | `profile.js` | `#/profile` | Profile |
| `CostView` | `cost.js` | (embedded) | Cost Tracker |
| `AlertsView` | `alerts.js` | (embedded) | Alerts |
| `ThemeCreatorView` | `theme-creator.js` | `#/theme-editor` | Theme Editor |
| `ModerationView` | `moderation.js` | `#/moderation` | Moderation — admin-only queue for `pending_review` community submissions; gated server-side via `admin_*` RPCs and client-side by `State.user.is_admin` |
| `PromptPanel` | `prompt-panel.js` | (global overlay) | Prompt Panel — multimodal attachments (images/PDFs/audio/video/text) via `+` button or drag-and-drop, up to 4 files/message, soft-fallback to Gemini Flash if current model lacks the needed capability |

### Connections Page Tabs (`#/connections`; Security and Wallet are pages of their own)
| Tab | Content |
|-----|---------|
| Connections | MCP connections (Google, Slack, etc.) |
| Models | AI model selector |

Security (`#/security`): threats, compliance checklist, access policies. Wallet (`#/wallet`): token balance, buy tokens (Stripe), transaction history.

### AI Model System
Models defined in `VaultView.MODEL_CATALOG`. Users toggle models on/off. State key: `enabled_models`.

Attachment capability flags (`vision` / `pdf` / `audio` / `video`) live on each `MODEL_CATALOG` entry and drive prompt-panel gating. Text/code attachments are inlined as fenced blocks in the text part and need no capability flag.

| Model (client id) | Provider | Tier | vision | pdf | audio | video | Notes |
|-------|----------|------|--------|-----|-------|-------|-------|
| Gemini 3.5 Flash-Lite (`gemini-2-5-flash`) | Google | Free | ✓ | ✓ | ✓ | ✓ | Default for all users; attachment fallback target. Replaced Gemini 2.5 Flash 2026-11-28 (Google retires it 2026-12-01) |
| Gemini 4 Carbon (`gemini-2-5-pro`) | Google | Premium | ✓ | ✓ | ✓ | ✓ | Replaced Gemini 2.5 Pro 2026-11-28 |
| Claude Sonnet 5.5 (`claude-4-6-sonnet`) | Anthropic | Claude | ✓ | ✓ | ✗ | ✗ | Replaced Sonnet 4.6 2026-11-28. The Claude 5.x models take no temperature and no forced tool choice, so nice-ai sends neither; Gemini 3 and later go at their default temperature too |
| Claude Opus 5.5 (`claude-4-7-opus`) | Anthropic | Claude | ✓ | ✓ | ✗ | ✗ | Replaced Opus 4.7 2026-11-28 |
| GPT-6 Luna (`gpt-5-mini`) | OpenAI | Standard | ✓ | ✗ | ✗ | ✗ | Replaced GPT-5 mini 2026-11-28 (retires 2026-12-11) |
| GPT-6.2 Astra (`gpt-5-4-pro`) | OpenAI | Premium | ✓ | ✗ | ✗ | ✗ | Replaced GPT-5.4 Pro 2026-11-28; flagship, highest premium weight |
| GPT-6.2 Sol (`openai-o3`) | OpenAI | Premium | ✓ | ✗ | ✗ | ✗ | Replaced o3 2026-11-28 (retires 2026-12-11) |
| Grok 4.7 (`grok-4-3`) | xAI | Standard | ✗ | ✗ | ✗ | ✗ | Replaced Grok 4.3 2026-11-28; vision untested |
| GPT-OSS 120B (`gpt-oss-120b`, Groq) | OpenAI | Standard | ✗ | ✗ | ✗ | ✗ | Replaced Llama 4 Scout 2026-07-26; tools verified live 2026-08-02 |
| DeepSeek V4.1 Flash (`deepseek-v4-flash`) | DeepSeek | Standard | ✗ | ✗ | ✗ | ✗ | Upstream id `deepseek-flash` (DeepSeek delisted `deepseek-v4-flash` 2026-09-10); takes images upstream, untested through nice-ai |
| Kimi K3.1 Pro (`kimi-k2-6`) | Moonshot AI | Standard | ✗ | ✗ | ✗ | ✗ | Replaced Kimi K2.6 2026-11-28; sent without temperature; vision untested |
| Nemotron 3.5 Super (`nemotron-3-super`) | NVIDIA | Standard | ✗ | ✗ | ✗ | ✗ | Upstream `nvidia/nemotron-3.5-super-vl-120b-a12b` (old model EOL 2026-10-03); vision untested |

**Client ids outlive their models.** Saved chats, agents, settings and schedules carry the client id, so a replacement keeps the id and changes what it runs: `nice-ai`'s per-provider `*_MODEL_MAP` points it at the new upstream id, `ModelCatalog` gives it the new name (and keeps the old one in `was`, which old Space replies are matched by), `TokenConfig` and nice-ai's `MODEL_POOLS` / `MODEL_PRICING` carry its new price and weight, and model-watch's `wired` list names the new upstream id.

The `LLM_PROVIDERS` and `LLM_MODELS` globals (the shape the chat, Code, the agent builder and the prompt panel read) are derived from `MODEL_CATALOG` in `model-catalog.js`.

**An agent's model, picked by the user.** A team card's model menu saves the pick on the user's own agent (`Blueprints.setAgentModel`: `user_agents.config.llm_engine`, or the guest's local copy) with `config.model_chosen`, and drops any `model_profile.preferred`. MissionRunner's catalog fallback (`_keepChosenModel`) and the agent builder keep a chosen model (or an own-key one) over the catalog's; scheduled runs read `user_agents.config.llm_engine` directly. The catalog refresh at start (`resolveLiveAgent`) leaves such a model alone. NICE Auto resolves per run: ModelIntel in the app, nice-ai's free default on a schedule. A catalog agent with no row of the user's has no menu.

**NICE Auto (per-message chat routing).** The prompt panel's model dropdown defaults to `nice-auto`, resolved client-side per message by `LLMConfig.routeAuto`: the active stack's `niceAutoRouting` wins for categories it explicitly declares; otherwise a preference ladder routes by prompt kind (code / longcontext / reasoning / writing / casual). **Ladders never leave the free + standard pools** — Claude/Premium models are reachable through Auto only via a stack-declared route. Casual chat always lands on free Gemini Flash. Space hides the dropdown: its prompt goes to the selected model cards, never through Auto. This is a separate resolver from per-agent LLMs (`LLMConfig.forBlueprint` + ModelIntel): agents keep their assigned models, and the server-side `nice-auto` alias in `nice-ai` stays reserved for NICE-1.

### Billing by real tokens
Ben, 2026-12-04 ("La Forge: billing by real tokens"). Built in five steps: the database (LaForgeOS/laforge#98, live), nice-ai and mission-executor (nice-functions#55), purchases (nice-functions#56), the app (LaForgeOS/laforge#99), and the switch. **Until the switch, per-message token billing (below) is what runs.** The new path is behind `CREDIT_BILLING` in the functions' secrets: unset or `off` is nobody; `on` is everyone; a comma list of user ids is those users (the live test). LaForgeOS/laforge#99 merges at the switch, after the conversion runs; the per-user live test runs on its Cloudflare preview.
- **A reply costs the text tokens it really used**, at the provider's rate × 2 (`MODEL_PRICING` in nice-ai, mirrored by `TokenConfig.MODELS[*].pricing` and `TokenConfig.MARKUP`), from one balance in **dollars kept in micros** (1,000,000 = $1).
  - Thinking is charged as output, so effort levels have no prices of their own.
  - Cached input is charged at the provider's cached rate (`CACHED_INPUT_PRICING`).
  - A web search adds the provider's fee × 2 (`SEARCH_FEE`).
  - Free models (Gemini 3.5 Flash-Lite, Gemma 4) and models on the user's own keys cost nothing.
- **Tables** (`credit_balances`, `credit_holds`, `credit_transactions`):
  - Every function is service_role only: `credit_hold`, `extend_credit_hold`, `credit_settle`, `credit_release`, `release_expired_credit_holds` (pg_cron, every 5 minutes), the dollar `credit_topup` and `reverse_credit_topup`, and `convert_token_balances`. The conversion runs once, at the switch.
  - Users read their own balance and ledger. `token_balances` and `token_transactions` stay as history.
- **nice-ai** (`_shared/credit.ts`):
  - **At send:** holds the most a reply could cost (the input estimate with a 25% margin, plus the output limit) under the balance row's lock, and shrinks the output limit to what was held.
  - **While streaming:** extends the hold every 2 minutes. A hold expires 30 minutes after its last extension.
  - **At the end:** charges the provider's real counts, never more than the hold; any excess goes in `over_hold_micros` on the ledger.
  - **Stopped streams:** a stream cut short pays its input and what it wrote. A failure before any of the provider's own data returns the hold.
  - **Not enough credit:** a reply that can't hold even a short answer moves to the free model (`auto_downgrade`), or gets 402 `insufficient_credit`. A scheduled step gets 402 and the run fails with that reason.
  - **The cost:** returned as `cost: { micros, tokens_in, tokens_out, cached, thinking, searches }`, in the reply's JSON or a stream's last `event: cost`.
- **The app:**
  - Model menus show the rate per 1M tokens and about what a short message costs (`LLMConfig.costLabel`).
  - Under each reply: "1,240 in · 380 out · $0.0016". Old replies keep their token price.
  - The chat shows "About $X for this message" above its buttons once an estimate passes 5¢ (`TokenConfig.ESTIMATE_LINE_MICROS`). Code asks before a step estimated over 5¢: Continue / Always allow (that model, this conversation) / Stop, asked in Bypass permissions too.
  - The Billing page is in dollars, and the balance is `credit_balances` (`State` key `token_balance`).
- **Purchases:**
  - Whole dollars from $5 to $1,000 through `stripe-tokens`, with today's volume discount kept as bonus credit: none up to $10, rising to 10% at $25 ($25 gets $27.50) and 25% from $50.
  - `_shared/credit-packs.ts` and `TokenConfig.bonusCents` mirror each other.
  - A token or pack purchase paid after a user's switch is credited what was paid. Refunds reverse whichever balance the session filled.
- **Conversion** (at the switch): each user's remaining tokens become dollars at their average paid rate, up to the tokens they paid for, and at 2¢ beyond that. Old pack links are priced from a price-id → cents table passed in.

### Token Credit System (until the switch)
- **One token balance**, bought in packs (no plans or add-ons since 2026-12-03); packs never expire. `TokenConfig` (packs, prices) and `StripeConfig` are the SSOT on main until LaForgeOS/laforge#99 merges.
- Free models (Gemini 3.5 Flash-Lite, Gemma 4) cost nothing, with no limit.
- **A message's price** is the model's, or its effort level's (`_shared/effort.ts` in nice-functions).
- **Price by size** (2026-12-04): that price covers the message's input up to the model's block (4K to 64K tokens by model); each further block adds the price again. The chat shows the total for a message over one block and sends it as `max_charge` (nice-ai refuses more, 409 `price_changed`); Code asks before a step over 2 blocks; scheduled missions send `max_blocks: 2` (409 `step_too_long`). Billing by real tokens replaces all of it.
- Models on the user's own keys cost no tokens.
- Usage is tracked per request: a debit (`debit_pool`) for paid models, plus a `fuel_usage` telemetry row for every call (free and paid).

### Key localStorage Keys
| Key | Purpose |
|-----|---------|
| `ns-theme` | Current skin name |
| `nice-enabled-models` | Toggled AI models (object keyed by model ID) |
| `nice-audit-log` | Audit log entries (max 500) |
| `nice-workflows` | Saved workflow definitions |
| `nice-mcp-connections` | MCP connection cache |
| `nice-budget` | Cost tracker budget data |
| `nice-bp-activated` | Activated blueprint IDs |
| `nice-favorites` | Sidebar favorites |
| `nice-ai-messages` | Prompt panel conversation history (on Space, user turns carry `to` and replies `modelId`) |
| `nice-space-cards` | Space: the model cards the prompt goes to |
| `nice-code-panel` | Code: whether the Files / Terminal / Browser panel is open and which tab it shows (`{ open, tab }`) |
| `nice-code-model` | Code: the model the conversation uses |
| `nice-own-models` | Models on the user's own keys switched on for Space, chat and agents (`byo:` ids) |
| `nice-chats-<userId>` | NICE chat app: projects, chats and messages for that account (`nice-chats-guest` signed out) |
| `nice-chat-model` | NICE chat app: the model a new chat starts on |

## Testing

### Unit Tests (Vitest)
```bash
npm test          # Run all tests
npm run test:watch  # Watch mode
```
Test files: `app/js/__tests__/**/*.test.js` + `tools/**/*.test.js` — 100 files, 2353 tests (2026-10-30). Counts drift with each feature — verify with `npm test`.

Coverage areas:
- **Core infra**: `state`, `router`, `supabase`, `keyboard`, `notify`, `command-palette`, `audit-log`, `data-io`
- **Blueprints + community**: `blueprints`, `blueprints-download`, `blueprints-marketplace`, `blueprints-moderation`, `blueprints-publish`, `blueprints-ship-hoist`, `community-publish`, `blueprint-markdown`, `blueprint-utils-humanize`
- **Agents + missions**: `agent-executor`, `mission-runner`, `ship-log`, `tool-registry`, `virtual-fs`, `prompt-builder`, `workflow-engine` (triage / pipeline / parallel / quality_loop replace the deleted MissionRouter)
- **Models + billing**: `llm-config`, `stacks`, `stripe-config`, `subscription`, `token-config`
- **Views**: `home-view`, `missions-view`, `chat-view` (Space's model cards), `nice-chat-view` (the NICE chat app)
- **Onboarding**: `onboarding`
- **Prompt panel**: `attachment-utils`, `prompt-panel-space` (sending to the selected cards), `space-cards`
- **Other**: `content-queue`, `chat-store`

### E2E Tests (Playwright) — `e2e/smoke.spec.js`, 39 tests
```bash
npm run test:e2e
```
- Smoke: app loads, sidebar nav, view rendering, command palette, theme switching, responsive
- Routes: hash navigation between views
- Accessibility: skip-to-content, WCAG 2.1 AA (axe-core), ARIA landmarks, keyboard nav
- Auth: unauthenticated navigation without errors
- Performance: load time < 5s, no JS errors during rapid navigation

**Test helpers:**
- `waitForApp(page)` — waits for State + Router globals (JS bootstrap complete)
- `navigateTo(page, hash, title)` — navigates and waits for document.title update

### CI/CD
GitHub Actions (`.github/workflows/ci.yml`): Node 20 → `npm ci` → security audit → SW version stamp → verify build → vitest → playwright → bundle size check

**CI is strict** — both unit and E2E failures block merges.

## Google Workspace Integration
- OAuth flow for any Google account (Gmail, Workspace, any domain)
- `google-oauth` edge function (same flow as every `*-oauth`): the app POSTs `/start` with the user's JWT → the function returns the consent URL and sets a browser-binding cookie → Google consent → `/callback` stores tokens only for the JWT's user, and only in the browser that started (shared in `_shared/oauth-session.ts`). `GET /authorize?user_id=` is retired (410): it trusted a user id from the URL.
- MCP servers: gmail-mcp (read + send/draft/reply), calendar-mcp (read + create/update/delete events), drive-mcp (read + create/update/upload files)
- `mcp-gateway` auto-refreshes expired OAuth tokens before tool calls
- **Two Google apps.** "Sign in with Google" (Supabase Auth) uses a sign-in-only Google Cloud project, published for everyone, that asks only for email and profile. The integrations use the `nice-spaceship` project, which stays in Testing until Google verifies its scopes (Testing expires refresh tokens after 7 days and admits only listed test users).
- **Integration scopes** (`GOOGLE_SCOPES` in the `google-oauth` function, nice-functions):
  - `https://www.googleapis.com/auth/gmail.readonly` — read mail
  - `https://www.googleapis.com/auth/calendar.readonly` — read calendars and events
  - `https://www.googleapis.com/auth/drive.file` — files created or opened by the app
- Write tools are gated by `ShipBehaviors.approvalMode` — in `review` mode, any tool whose name matches the `SIDE_EFFECT_PATTERNS` list in `agent-executor.js` triggers an inline approval prompt before execution
- Domain-wide delegation fallback for @nicespaceship.com internal users

## Single Source of Truth (SSOT)
Before adding constants, arrays, or configuration, check if a source already exists:

| Data | SSOT Location | Notes |
|------|--------------|-------|
| Blueprint data | `Blueprints` + Supabase `spaceship_blueprints` / `agent_blueprints` / `capabilities` | Never hardcode blueprint lists |
| Crew slots, rarity, ship classes | `BlueprintUtils` (`blueprint-utils.js`) | Loaded before card-renderer |
| localStorage keys | `Utils.KEYS` (65 constants) | Never use raw string keys |
| State keys | `State.KEYS` (10 constants) | Never use raw string keys |
| Theme definitions | `THEMES` array in `nice.js` → `Theme.BUILTIN` | No separate theme list |
| Card rendering | `CardRenderer.render()` | ONE renderer for all card types |
| Model catalog | `VaultView.MODEL_CATALOG` | `LLM_PROVIDERS`/`LLM_MODELS` derived from it |
| Attachment gating | `MODEL_CATALOG.vision` / `pdf` / `audio` / `video` | Per-model capability flags consumed by prompt-panel soft-fallback and model-change guard |
| NICE chat projects, chats, messages | `ChatStore` (`chat-store.js`) | NiceChatView draws and sends, the sidebar lists; never read `nice-chats-*` directly |
| Space model cards | `SpaceCards` (`space-cards.js`) | Card set, selection, live state and per-model threads; ChatView draws, PromptPanel sends |
| Rarity colors | `BlueprintUtils.RARITY_COLORS` | Used by card-renderer and all views; painted through `var(--mono, …)` so NICE renders ink |
| Indicator dot colors | `--dot-stop` / `--dot-go` / `--dot-busy` / `--dot-info` in `theme.css` (NICE-scoped) | The only color in the NICE theme. `.status-dot` + `.dot-r/g/a/i` in `app.css`; uses read `var(--dot-*, <fallback>)` |
| NICE monochrome overrides | CORE theme block in `app.css` | Status inks, `--on-accent`, `--tint`, `--mono` / `--mono-ink`, `--bg-pattern:none` |
| Top-banner height | `--app-banner-height` CSS var on `<html>` | `nice.js` stacks the sign-in and update banners in one fixed strip (`#app-banners`), measures it via `ResizeObserver`, and writes the var; sidebar / mobile-bar / hud-panel / app-main / toasts consume via `var(--app-banner-height, 0px)`. No magic pixel numbers |

## Tool Preferences
- **CLI first.** Always prefer CLI tools over browser/GUI for GitHub (`gh`), Supabase (`npx supabase`), npm, and git operations. CLI is faster, scriptable, and doesn't depend on browser rendering.
- **Supabase CLI**: `npx supabase functions deploy`, `npx supabase secrets set`, `npx supabase db push`
- **GitHub CLI**: `gh pr create`, `gh issue list`, `gh repo view`
- Fall back to browser automation only when CLI doesn't support the operation.

## Coding Guidelines

### PRIORITY: No shortcuts, no hacks, no band-aids.
**Always implement the correct architectural solution.** Never use quick fixes, padding hacks, inline style overrides, or CSS `!important` as workarounds. If a fix requires restructuring HTML or refactoring CSS, do that. If you don't understand the root cause, investigate until you do — don't patch symptoms. Every change must work correctly on **desktop, tablet, AND mobile** — test all three, not just the one you're working on.

**CSS rules:**
- ONE scrolling container per view (`.app-view-content`). Never create nested scrollers with `overflow-x:hidden` (forces `overflow-y:auto`). Use `overflow:visible` on all view wraps.
- Never use `padding`/`margin` hacks to mask layout issues. Fix the actual positioning.
- Never set `position:relative` on elements that need `position:sticky` — it breaks sticky.
- All theme CSS overrides must use opaque backgrounds on sticky elements (no `rgba` transparency).
- Consolidate — never scatter the same selector across multiple `@media` blocks. One source of truth per rule.

**JS rules:**
- Use CSS classes (`.view-no-scroll`, `.hidden`) instead of inline `el.style.overflow`/`el.style.display` whenever possible.
- Guard all variable access before game/module initialization (`if (!_dir) return`).
- Clean up event listeners and DOM state in `destroy()` methods.

### General
- **Read before write.** Never modify a file you haven't read. Understand existing patterns.
- **Prefer editing over creating.** Don't create new files when extending an existing module works.
- **No speculative abstractions.** Three similar lines > premature helper function.
- **No unnecessary comments.** Only explain *why*, never *what*. The code shows what.
- **Escape user content.** Always use `Utils.esc()` before inserting into DOM. No raw `innerHTML` with user data.
- **Test after changes.** Run `npm test` after editing JS. All tests must pass.
- **Mobile-first.** Check changes at 375px. Breakpoints: 480px, 640px, 768px. Always verify desktop + tablet + mobile.
- **Theme-aware.** Use CSS custom properties (`var(--accent)`, `var(--bg)`), never hardcoded colors.
- **SSOT.** Before adding a rule, check if one already exists. Never duplicate selectors across media queries.

## Deployment
- **Platform**: Cloudflare Pages (auto-deploy from `main` branch)
- **Domains**: `laforgeos.com` (the live app, deployed from LaForgeOS/laforge), `nicespaceship.ai` (forwards to laforgeos.com), `nicespaceship.com` (community site, built and deployed from the private `NiceSpaceship/nicespaceship.com` repo)
- **Repo**: `github.com/nicespaceship/nice`
- **Supabase**: merging a change in the private edge-function repo deploys the functions it touched, through that repo's GitHub Actions workflow, so merging a functions PR ships it. Billing (`stripe-*`), sign-in (`*-oauth`) and `delete-account` deploy only when that workflow is run by hand. By hand from a laptop: `npx supabase functions deploy <name> --no-verify-jwt` (needs `npx supabase login`). The function count drifts (see the Edge Functions table above); the source is proprietary and not in this repo.
- **Stripe**: 9 live products — NICE Pro + Claude Add-on + Premium Add-on + 6 top-up packs (Standard/Claude/Premium × Boost/Max), all wired via `StripeConfig` SSOT
- **PWA**: Service Worker with offline fallback, periodic sync (12h), push notifications. Version is CI-auto-stamped on every push to main.
- **Build**: `node scripts/build.js` produces a minified bundle (size drifts with each feature)

### Cloudflare Pages Routing
- `nicespaceship.ai`: the front page (`index.html`) at `/`, the app at `/app/` via `_redirects` and `_headers`
- `nicespaceship.com`: served by the `nicespaceship-com` Pages project, which the `NiceSpaceship/nicespaceship.com` repo deploys. Nothing in this repo deploys there.
- Security headers: HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy

## Environment Variables (Supabase Secrets)
| Variable | Used By | Required |
|----------|---------|----------|
| `SUPABASE_URL` | All functions | Auto-set |
| `SUPABASE_ANON_KEY` | All functions | Auto-set |
| `SUPABASE_SERVICE_ROLE_KEY` | stripe-webhook, mcp-gateway | Auto-set |
| `GOOGLE_AI_API_KEY` | nice-ai, nice-media | Yes (free tier) |
| `ANTHROPIC_API_KEY` | nice-ai | Premium models |
| `OPENAI_API_KEY` | nice-ai, nice-media | Premium models |
| `XAI_API_KEY` | nice-ai | Grok models (standard pool) |
| `GROQ_API_KEY` | nice-ai | GPT-OSS models (standard pool, hosted on Groq) |
| `DEEPSEEK_API_KEY` | nice-ai | DeepSeek models (standard pool) |
| `MOONSHOT_API_KEY` | nice-ai | Kimi models (standard pool) |
| `NVIDIA_API_KEY` | nice-ai | Nemotron via hosted NIM (standard pool, trial tier) |
| `GOOGLE_CLIENT_ID` | google-oauth, mcp-gateway | For OAuth |
| `GOOGLE_CLIENT_SECRET` | google-oauth, mcp-gateway | For OAuth |
| `GOOGLE_SERVICE_ACCOUNT` | gmail-mcp | Domain-wide delegation |
| `STRIPE_WEBHOOK_SECRET` | stripe-webhook | For payments |
| `REPLICATE_API_TOKEN` | nice-media | Flux image gen |

## CSS Naming Conventions
- **Block-element**: `.agent-card`, `.agent-card-hdr`, `.agent-card-info` (hyphenated, not BEM)
- **View prefixes**: `.bp-` (blueprints), `.mc-` (missions), `.sch-` (schematic), `.fleet-` (spaceships)
- **Utility prefixes**: `.btn`, `.badge-`, `.skeleton-`
- **IDs use hyphens**: `#nice-ai-input`, `#btn-logout`, `#hud-alert-badge`
- **SVG icons**: `<use href="#icon-name"/>` referencing `<symbol id="icon-name">` in index.html
- **Data attributes**: `data-theme`, `data-tab`, `data-view`, `data-tip`, `data-rarity`
- **Theme overrides**: `[data-theme="office"] .component { ... }`
