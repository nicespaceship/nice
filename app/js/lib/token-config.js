/* ═══════════════════════════════════════════════════════════════════
   NICE — Token Configuration (SSOT)
   Defines the billing-visible token pools, which pool each model
   consumes from, and how many tokens a single message on that model
   costs. The proprietary `nice-ai` edge function mirrors this exact
   structure server-side when computing debits; any change here must
   be mirrored there.

   DESIGN: "1 token" is defined as roughly "one message on a 1× model".
   Real LLM token counts are ~3× higher per message, but the user sees
   a single round-number credit unit ("1,000 tokens remaining") that
   maps cleanly to mission count. See fuelToMessages() below.

   POOLS:
     standard  — included in Pro. Covers GPT-6 Luna, GPT-OSS 120B,
                 Grok 4.7, DeepSeek, Kimi, and Nemotron.
     claude    — Claude add-on. Covers Claude Sonnet 5.5 and Opus 5.5.
                 Expensive models have higher weights so Opus can't
                 drain a month's allowance in a dozen messages.
     premium   — Premium add-on. Covers GPT-6.2 Astra, GPT-6.2 Sol,
                 and Gemini 4 Carbon.

   Adding a new flagship family later is a config change: add a pool,
   add the models with weights, and ship an add-on in subscription.js.
═══════════════════════════════════════════════════════════════════ */

const TokenConfig = (() => {
  /* ── Pool definitions ─────────────────────────────────────── */
  /* Each pool has its own monthly allowance and is unlocked by the
     base Pro plan or by an add-on. Adding a new flagship family is
     a config change here plus a new entry in the MODELS map below. */
  const POOLS = {
    standard: {
      id: 'standard',
      label: 'Standard',
      description: 'Pro plan models: GPT-6 Luna, GPT-OSS, Grok, DeepSeek, Kimi, and Nemotron.',
      monthlyAllowance: 1000,       // Pro plan grants this every billing cycle
      requiresAddon: null,          // no add-on needed; included in Pro
    },
    claude: {
      id: 'claude',
      label: 'Claude',
      description: 'Claude add-on: Sonnet 5.5, Opus 5.5.',
      monthlyAllowance: 500,        // Claude add-on grants this every billing cycle
      requiresAddon: 'claude',
    },
    premium: {
      id: 'premium',
      label: 'Premium',
      description: 'Premium add-on: GPT-6.2 Astra, GPT-6.2 Sol, Gemini 4 Carbon.',
      monthlyAllowance: 500,        // Premium add-on grants this every billing cycle
      requiresAddon: 'premium',
    },
  };

  /* ── Model → pool + weight + pricing map ──────────────────── */
  /* Weight is how many pool tokens a SINGLE message on that model
     consumes. Weights roughly mirror the provider's real cost ratio
     so every SKU stays profitable regardless of which model a user
     prefers. Models with weight 0 never debit (e.g. Gemini Flash).

     `pricing` is the per-million-token rate ($/MTok) the provider
     publishes for input and output. Used by analytics + cost views
     to estimate spend; the proprietary `nice-ai` edge function is
     the source of truth for the actual debit on each request.
     Rates fetched from each provider's published page as of May
     2026 — refresh on a quarterly cadence (or whenever a provider
     announces a price change) to keep cost analytics accurate.

     The 12 entries below correspond to the current LLM lineup; any
     model not listed is treated as `free` by isFreeModel(). */
  const MODELS = {
    // ── Free tier (no pool, always free)
    'gemini-2-5-flash':   { pool: null,       weight: 0,  tier: 'free',     pricing: { input: 0.30,  output: 2.50   } },

    // ── Standard pool (Pro plan, no add-on)
    'gpt-5-mini':         { pool: 'standard', weight: 1,  tier: 'standard', pricing: { input: 0.10,  output: 0.50   } },
    // Rates below are the 2026-11-28 lineup's (OpenRouter's list prices for
    // the model each id now runs; see model-catalog.js). Grok 4.7 and Kimi
    // K3.1 Pro cost several times the other standard models, hence weight 3.
    'gpt-oss-120b':       { pool: 'standard', weight: 1,  tier: 'standard', pricing: { input: 0.15,  output: 0.60   } },
    'grok-4-3':           { pool: 'standard', weight: 3,  tier: 'standard', pricing: { input: 2.00,  output: 6.00   } },
    'deepseek-v4-flash':  { pool: 'standard', weight: 1,  tier: 'standard', pricing: { input: 0.15,  output: 0.60   } },
    'kimi-k2-6':          { pool: 'standard', weight: 3,  tier: 'standard', pricing: { input: 0.24,  output: 8.40   } },
    'nemotron-3-super':   { pool: 'standard', weight: 1,  tier: 'standard', pricing: { input: 0.09,  output: 0.45   } },
    // 2026-11-29, at each provider's own list price: Qwen 4 Max on Alibaba
    // Model Studio (Singapore), GLM-5.3 on Z.ai, Mistral Large 4 on Mistral.
    'qwen-4-max':         { pool: 'standard', weight: 2,  tier: 'standard', pricing: { input: 1.50,  output: 4.50   } },
    'glm-5-3':            { pool: 'standard', weight: 2,  tier: 'standard', pricing: { input: 1.40,  output: 4.40   } },
    'mistral-large-4':    { pool: 'standard', weight: 1,  tier: 'standard', pricing: { input: 0.70,  output: 2.10   } },

    // ── Claude pool (Claude add-on)
    'claude-4-6-sonnet':  { pool: 'claude',   weight: 2,  tier: 'claude',   pricing: { input: 2.00,  output: 10.00  } },
    'claude-4-7-opus':    { pool: 'claude',   weight: 8,  tier: 'claude',   pricing: { input: 4.00,  output: 20.00  } },

    // ── Premium pool (Premium add-on)
    // 2026-11-28: the ids now run GPT-6.2 Astra, GPT-6.2 Sol and Gemini 4
    // Carbon (nice-ai's model maps). Astra is the priciest model in the
    // catalog, so its weight keeps the 500 premium allowance from draining
    // at a loss; it must stay the highest premium weight.
    'gpt-5-4-pro':        { pool: 'premium',  weight: 12, tier: 'premium',  pricing: { input: 8.00,  output: 40.00  } },
    'openai-o3':          { pool: 'premium',  weight: 3,  tier: 'premium',  pricing: { input: 2.00,  output: 10.00  } },
    'gemini-2-5-pro':     { pool: 'premium',  weight: 3,  tier: 'premium',  pricing: { input: 2.00,  output: 10.00  } },
  };

  /* Retired ids that still appear in usage history (fuel_usage rows,
     token_transactions, trailing-window burn math). poolFor/weightFor keep
     pricing them at their as-billed weight so analytics over the transition
     window stay honest. NOT part of MODELS: they must not surface in
     defaultEnabledModels, modelsInPool, or the Vault lineup. */
  const LEGACY_MODELS = {
    // Replaced 2026-07-26: Groq deprecated Scout; xAI retires 4.1 Fast 2026-08-15.
    // Pricing is the provider's last published rate for the id. Rows written
    // in the transition window are billed at the REPLACEMENT's rate server
    // side (nice-ai maps the retired ids upstream), so per-row USD estimates
    // over that window run low; the stored fuel_cost on each row is exact.
    'llama-4-scout':  { pool: 'standard', weight: 1, pricing: { input: 0.11, output: 0.34 } },
    'grok-4-1-fast':  { pool: 'standard', weight: 2, pricing: { input: 0.20, output: 0.50 } },
  };

  /* ── Lookups ──────────────────────────────────────────────── */

  /** Returns { pool, weight, tier } for a model, or null if unknown. */
  function getModel(modelId) {
    return MODELS[modelId] || null;
  }

  /** Returns the pool id a model belongs to, or null (free model). */
  function poolFor(modelId) {
    return (MODELS[modelId] || LEGACY_MODELS[modelId])?.pool || null;
  }

  /** Returns the message weight for a model, or 0 if free/unknown. */
  function weightFor(modelId) {
    return (MODELS[modelId] || LEGACY_MODELS[modelId])?.weight || 0;
  }

  /** Returns true if this model never debits any pool. */
  function isFreeModel(modelId) {
    const m = MODELS[modelId] || LEGACY_MODELS[modelId];
    return !m || m.pool === null || m.weight === 0;
  }

  /** Returns the per-million-token { input, output } rates for a model,
      or null if unknown. Callers should canonicalize stale aliases
      (via LLMConfig.canonicalize) before lookup. */
  function pricingFor(modelId) {
    return (MODELS[modelId] || LEGACY_MODELS[modelId])?.pricing || null;
  }

  /** Returns the list of model ids that consume from a given pool. */
  function modelsInPool(poolId) {
    return Object.keys(MODELS).filter(k => MODELS[k].pool === poolId);
  }

  /** Returns the monthly allowance Pro (or an addon) grants for a pool. */
  function monthlyAllowance(poolId) {
    return POOLS[poolId]?.monthlyAllowance || 0;
  }

  /** Returns the addon id required to unlock a pool, or null if included in Pro. */
  function requiredAddon(poolId) {
    return POOLS[poolId]?.requiresAddon || null;
  }

  /* ── Balance helpers ──────────────────────────────────────── */
  /* The `pools` column on token_balances is shaped:
       { [poolId]: { allowance, used, purchased } }
     `allowance` is the current period grant; `used` burns down as
     the user runs messages; `purchased` is the top-up balance that
     layers underneath (spent after allowance is exhausted, never
     resets). */

  /** Total remaining tokens in a pool: allowance left + purchased. */
  function remainingInPool(pools, poolId) {
    const p = pools?.[poolId];
    if (!p) return 0;
    const allowanceLeft = Math.max(0, (p.allowance || 0) - (p.used || 0));
    return allowanceLeft + (p.purchased || 0);
  }

  /** Estimate how many messages of a model a user can still run. */
  function messagesRemainingFor(pools, modelId) {
    if (isFreeModel(modelId)) return Infinity;
    const pool = poolFor(modelId);
    const weight = weightFor(modelId);
    if (!pool || weight <= 0) return Infinity;
    return Math.floor(remainingInPool(pools, pool) / weight);
  }

  /** Can a user send at least one message on a model right now? */
  function canRunModel(pools, modelId, addons = []) {
    if (isFreeModel(modelId)) return true;
    const pool = poolFor(modelId);
    const addon = requiredAddon(pool);
    if (addon && !addons.includes(addon)) return false;
    return messagesRemainingFor(pools, modelId) >= 1;
  }

  /** Compute the debit that results from sending one message on a model.
      Returns { pool, amount } or null for free models. The actual
      debit against DB state happens in the proprietary nice-ai edge
      function; this helper lets the UI preview costs consistently. */
  function previewDebit(modelId) {
    if (isFreeModel(modelId)) return null;
    return { pool: poolFor(modelId), amount: weightFor(modelId) };
  }

  /** SSOT for the default `enabled_models` map: which models are toggled
      on for a user at a given entitlement. Free models are always on;
      paid models are on iff the user is entitled (Pro + any required
      add-on). With no args (anonymous / pre-auth) this yields the
      free-only map. Both the boot hydration (nice.js) and the Vault
      default (vault.js) consume this so there is ONE definition of
      "which models default on", not two divergent ones. */
  function defaultEnabledModels({ pro = false, addons = [] } = {}) {
    const out = {};
    for (const [modelId, meta] of Object.entries(MODELS)) {
      if (!meta || meta.pool === null || meta.weight === 0) {
        out[modelId] = true; // free model — always on
        continue;
      }
      const addon = POOLS[meta.pool]?.requiresAddon || null;
      out[modelId] = pro && (addon === null || addons.includes(addon));
    }
    return out;
  }

  /** Return a fresh empty pools object with allowances filled in
      for whichever pools the user currently has access to. Called
      on signup and on billing-cycle rollover. */
  function initialPools({ pro = false, addons = [] } = {}) {
    const out = {};
    for (const poolId of Object.keys(POOLS)) {
      const addon = POOLS[poolId].requiresAddon;
      const entitled = pro && (addon === null || addons.includes(addon));
      out[poolId] = {
        allowance: entitled ? POOLS[poolId].monthlyAllowance : 0,
        used: 0,
        purchased: 0,
      };
    }
    return out;
  }

  return {
    POOLS, MODELS,
    getModel, poolFor, weightFor, isFreeModel, modelsInPool, pricingFor,
    monthlyAllowance, requiredAddon,
    remainingInPool, messagesRemainingFor, canRunModel, previewDebit,
    initialPools, defaultEnabledModels,
  };
})();

// Expose for tests / edge function mirroring
if (typeof module !== 'undefined' && module.exports) module.exports = TokenConfig;
