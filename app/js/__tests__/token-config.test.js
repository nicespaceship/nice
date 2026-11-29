import { describe, it, expect } from 'vitest';

// Load TokenConfig as a global IIFE (same pattern as other blueprints test)
const { readFileSync } = await import('fs');
const { resolve, dirname } = await import('path');
const { fileURLToPath } = await import('url');
const __dir = dirname(fileURLToPath(import.meta.url));
let code = readFileSync(resolve(__dir, '../lib/token-config.js'), 'utf-8');
code = code.replace(/^const (\w+)\s*=/gm, 'globalThis.$1 =');
eval(code);

describe('TokenConfig — pool + model catalog', () => {
  it('defines the three expected pools', () => {
    expect(TokenConfig.POOLS.standard).toBeDefined();
    expect(TokenConfig.POOLS.claude).toBeDefined();
    expect(TokenConfig.POOLS.premium).toBeDefined();
    expect(Object.keys(TokenConfig.POOLS).length).toBe(3);
  });

  it('Pro plan grants 1000 standard tokens/month', () => {
    expect(TokenConfig.monthlyAllowance('standard')).toBe(1000);
  });

  it('Claude add-on grants 500 claude tokens/month', () => {
    expect(TokenConfig.monthlyAllowance('claude')).toBe(500);
  });

  it('Premium add-on grants 500 premium tokens/month', () => {
    expect(TokenConfig.monthlyAllowance('premium')).toBe(500);
  });

  it('standard pool requires no add-on (included in Pro)', () => {
    expect(TokenConfig.requiredAddon('standard')).toBeNull();
  });

  it('claude pool requires the claude add-on', () => {
    expect(TokenConfig.requiredAddon('claude')).toBe('claude');
  });

  it('premium pool requires the premium add-on', () => {
    expect(TokenConfig.requiredAddon('premium')).toBe('premium');
  });
});

describe('TokenConfig — model → pool mapping', () => {
  it('Gemini 3.5 Flash-Lite is free (no pool, no weight)', () => {
    expect(TokenConfig.poolFor('gemini-2-5-flash')).toBeNull();
    expect(TokenConfig.weightFor('gemini-2-5-flash')).toBe(0);
    expect(TokenConfig.isFreeModel('gemini-2-5-flash')).toBe(true);
  });

  it('GPT-6 Luna consumes 1 standard token', () => {
    expect(TokenConfig.poolFor('gpt-5-mini')).toBe('standard');
    expect(TokenConfig.weightFor('gpt-5-mini')).toBe(1);
  });

  it('GPT-OSS 120B is standard pool weight 1', () => {
    expect(TokenConfig.poolFor('gpt-oss-120b')).toBe('standard');
    expect(TokenConfig.weightFor('gpt-oss-120b')).toBe(1);
  });

  it('legacy open-model ids are not in the catalog (superseded by the 2026-07-25 lineup)', () => {
    for (const id of ['mistral-large-3', 'command-r-plus', 'deepseek-r1', 'kimi-k2-5']) {
      expect(TokenConfig.poolFor(id)).toBeNull();
      expect(TokenConfig.isFreeModel(id)).toBe(true);
    }
  });

  it('DeepSeek V4.1 Flash and Nemotron 3.5 Super are standard pool weight 1', () => {
    for (const id of ['deepseek-v4-flash', 'nemotron-3-super']) {
      expect(TokenConfig.poolFor(id)).toBe('standard');
      expect(TokenConfig.weightFor(id)).toBe(1);
    }
  });

  it('Kimi K3.1 Pro consumes 3 standard tokens (heaviest standard-pool weight)', () => {
    expect(TokenConfig.poolFor('kimi-k2-6')).toBe('standard');
    expect(TokenConfig.weightFor('kimi-k2-6')).toBe(3);
    const weights = Object.entries(TokenConfig.MODELS)
      .filter(([, m]) => m.pool === 'standard')
      .map(([, m]) => m.weight);
    expect(Math.max(...weights)).toBe(3);
  });

  it('Grok 4.7 consumes 3 standard tokens (frontier pricing, 1M context)', () => {
    expect(TokenConfig.poolFor('grok-4-3')).toBe('standard');
    expect(TokenConfig.weightFor('grok-4-3')).toBe(3);
  });

  it('Claude Sonnet 5.5 consumes 2 claude tokens', () => {
    expect(TokenConfig.poolFor('claude-4-6-sonnet')).toBe('claude');
    expect(TokenConfig.weightFor('claude-4-6-sonnet')).toBe(2);
  });

  it('Claude Opus 5.5 consumes 8 claude tokens (Claude flagship)', () => {
    expect(TokenConfig.poolFor('claude-4-7-opus')).toBe('claude');
    expect(TokenConfig.weightFor('claude-4-7-opus')).toBe(8);
  });

  it('GPT-6.2 Astra is the priciest premium model, weight 12, above every other premium weight', () => {
    expect(TokenConfig.poolFor('gpt-5-4-pro')).toBe('premium');
    expect(TokenConfig.weightFor('gpt-5-4-pro')).toBe(12);
    const others = Object.entries(TokenConfig.MODELS).filter(([id, m]) => m.pool === 'premium' && id !== 'gpt-5-4-pro');
    others.forEach(([id]) => expect(TokenConfig.weightFor('gpt-5-4-pro')).toBeGreaterThan(TokenConfig.weightFor(id)));
  });

  it('GPT-6.2 Sol consumes 3 premium tokens', () => {
    expect(TokenConfig.poolFor('openai-o3')).toBe('premium');
    expect(TokenConfig.weightFor('openai-o3')).toBe(3);
  });

  it('Gemini 4 Carbon consumes 3 premium tokens', () => {
    expect(TokenConfig.poolFor('gemini-2-5-pro')).toBe('premium');
    expect(TokenConfig.weightFor('gemini-2-5-pro')).toBe(3);
  });

  it('unknown models default to free (conservative behavior)', () => {
    expect(TokenConfig.poolFor('some-new-model-not-yet-mapped')).toBeNull();
    expect(TokenConfig.isFreeModel('some-new-model-not-yet-mapped')).toBe(true);
  });

  it('modelsInPool returns every model bound to a pool', () => {
    const standard = TokenConfig.modelsInPool('standard');
    expect(standard).toContain('gpt-5-mini');
    expect(standard).toContain('grok-4-3');
    expect(standard).toContain('gpt-oss-120b');
    expect(standard).not.toContain('claude-4-6-sonnet');

    const claude = TokenConfig.modelsInPool('claude');
    expect(claude).toEqual(expect.arrayContaining(['claude-4-6-sonnet', 'claude-4-7-opus']));
    expect(claude).not.toContain('gpt-5-mini');

    const premium = TokenConfig.modelsInPool('premium');
    expect(premium).toEqual(expect.arrayContaining(['gpt-5-4-pro', 'openai-o3', 'gemini-2-5-pro']));
    expect(premium).not.toContain('claude-4-6-sonnet');
  });
});

describe('TokenConfig — balance math', () => {
  const fullPools = {
    standard: { allowance: 1000, used: 0, purchased: 0 },
    claude:   { allowance: 500,  used: 0, purchased: 0 },
  };

  it('remainingInPool counts allowance left + purchased', () => {
    const pools = {
      standard: { allowance: 1000, used: 300, purchased: 500 },
    };
    // 700 left in allowance + 500 purchased = 1200 total
    expect(TokenConfig.remainingInPool(pools, 'standard')).toBe(1200);
  });

  it('purchased tokens are still spendable when allowance is fully used', () => {
    const pools = {
      standard: { allowance: 1000, used: 1000, purchased: 200 },
    };
    expect(TokenConfig.remainingInPool(pools, 'standard')).toBe(200);
  });

  it('remainingInPool returns 0 for unknown pool', () => {
    expect(TokenConfig.remainingInPool({}, 'standard')).toBe(0);
  });

  it('messagesRemainingFor divides remaining tokens by model weight', () => {
    // 500 claude tokens / 2 per sonnet message = 250
    const pools = { claude: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.messagesRemainingFor(pools, 'claude-4-6-sonnet')).toBe(250);
    // Same budget on Opus (8/msg) = 62 messages
    expect(TokenConfig.messagesRemainingFor(pools, 'claude-4-7-opus')).toBe(62);
  });

  it('messagesRemainingFor on premium pool divides by weight', () => {
    // 500 premium tokens / 3 per Sol message = 166
    const pools = { premium: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.messagesRemainingFor(pools, 'openai-o3')).toBe(166);
    // GPT-6.2 Astra at weight 12 (priciest model) = 41 messages
    expect(TokenConfig.messagesRemainingFor(pools, 'gpt-5-4-pro')).toBe(41);
  });

  it('messagesRemainingFor reports Infinity for free models', () => {
    expect(TokenConfig.messagesRemainingFor(fullPools, 'gemini-2-5-flash')).toBe(Infinity);
  });

  it('canRunModel returns false when the pool is dry', () => {
    const pools = { standard: { allowance: 0, used: 0, purchased: 0 } };
    expect(TokenConfig.canRunModel(pools, 'gpt-5-mini', [])).toBe(false);
  });

  it('canRunModel returns false when the claude add-on is missing, even with tokens', () => {
    const pools = { claude: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.canRunModel(pools, 'claude-4-6-sonnet', [])).toBe(false);
  });

  it('canRunModel returns false when the premium add-on is missing', () => {
    const pools = { premium: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.canRunModel(pools, 'openai-o3', [])).toBe(false);
  });

  it('canRunModel returns true when add-on present and pool has room', () => {
    const pools = { claude: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.canRunModel(pools, 'claude-4-6-sonnet', ['claude'])).toBe(true);
  });

  it('canRunModel for premium models requires the premium add-on', () => {
    const pools = { premium: { allowance: 500, used: 0, purchased: 0 } };
    expect(TokenConfig.canRunModel(pools, 'gpt-5-4-pro', ['premium'])).toBe(true);
    expect(TokenConfig.canRunModel(pools, 'gpt-5-4-pro', ['claude'])).toBe(false);
  });

  it('canRunModel is always true for free models regardless of add-ons', () => {
    expect(TokenConfig.canRunModel({}, 'gemini-2-5-flash', [])).toBe(true);
  });
});

describe('TokenConfig — previewDebit', () => {
  it('returns the pool + weight for a paid model', () => {
    expect(TokenConfig.previewDebit('claude-4-7-opus')).toEqual({ pool: 'claude', amount: 8 });
    expect(TokenConfig.previewDebit('gpt-5-mini')).toEqual({ pool: 'standard', amount: 1 });
    expect(TokenConfig.previewDebit('openai-o3')).toEqual({ pool: 'premium', amount: 3 });
  });

  it('returns null for free models', () => {
    expect(TokenConfig.previewDebit('gemini-2-5-flash')).toBeNull();
  });
});

describe('TokenConfig — initialPools', () => {
  it('free user gets zero allowance in every pool', () => {
    const p = TokenConfig.initialPools({ pro: false, addons: [] });
    expect(p.standard.allowance).toBe(0);
    expect(p.claude.allowance).toBe(0);
    expect(p.premium.allowance).toBe(0);
  });

  it('Pro user without add-ons gets Standard allowance only', () => {
    const p = TokenConfig.initialPools({ pro: true, addons: [] });
    expect(p.standard.allowance).toBe(1000);
    expect(p.claude.allowance).toBe(0);
    expect(p.premium.allowance).toBe(0);
  });

  it('Pro + Claude gets standard + claude pools filled', () => {
    const p = TokenConfig.initialPools({ pro: true, addons: ['claude'] });
    expect(p.standard.allowance).toBe(1000);
    expect(p.claude.allowance).toBe(500);
    expect(p.premium.allowance).toBe(0);
  });

  it('Pro + Premium gets standard + premium pools filled', () => {
    const p = TokenConfig.initialPools({ pro: true, addons: ['premium'] });
    expect(p.standard.allowance).toBe(1000);
    expect(p.claude.allowance).toBe(0);
    expect(p.premium.allowance).toBe(500);
  });

  it('Pro + both add-ons gets every pool filled', () => {
    const p = TokenConfig.initialPools({ pro: true, addons: ['claude', 'premium'] });
    expect(p.standard.allowance).toBe(1000);
    expect(p.claude.allowance).toBe(500);
    expect(p.premium.allowance).toBe(500);
  });

  it('used and purchased start at zero on every fresh pool', () => {
    const p = TokenConfig.initialPools({ pro: true, addons: ['claude', 'premium'] });
    for (const poolId of Object.keys(p)) {
      expect(p[poolId].used).toBe(0);
      expect(p[poolId].purchased).toBe(0);
    }
  });
});

describe('TokenConfig — pricing', () => {
  it('every model in the catalog has a pricing object with numeric input + output', () => {
    for (const [id, m] of Object.entries(TokenConfig.MODELS)) {
      expect(m.pricing, `${id} missing pricing`).toBeDefined();
      expect(typeof m.pricing.input, `${id} input not numeric`).toBe('number');
      expect(typeof m.pricing.output, `${id} output not numeric`).toBe('number');
      expect(m.pricing.output, `${id} output should be ≥ input`).toBeGreaterThanOrEqual(m.pricing.input);
    }
  });

  it('pricingFor returns the same shape as MODELS[id].pricing', () => {
    expect(TokenConfig.pricingFor('claude-4-6-sonnet')).toEqual({ input: 2.00, output: 10.00 });
    expect(TokenConfig.pricingFor('gpt-5-mini')).toEqual({ input: 0.10, output: 0.50 });
    expect(TokenConfig.pricingFor('gemini-2-5-flash')).toEqual({ input: 0.30, output: 2.50 });
  });

  it('pricingFor returns null for unknown ids (caller decides fallback)', () => {
    expect(TokenConfig.pricingFor('claude-3.5-sonnet')).toBeNull();
    expect(TokenConfig.pricingFor('gpt-4o')).toBeNull();
    expect(TokenConfig.pricingFor('gemini-2')).toBeNull();
    expect(TokenConfig.pricingFor('llama-3')).toBeNull();
    expect(TokenConfig.pricingFor('')).toBeNull();
    expect(TokenConfig.pricingFor(null)).toBeNull();
    expect(TokenConfig.pricingFor(undefined)).toBeNull();
  });

  it('pricingFor does NOT auto-canonicalize — legacy aliases miss (callers must canonicalize via LLMConfig)', () => {
    // 'claude-4' is a legacy alias for 'claude-4-6-sonnet' (per LLMConfig.MODEL_ALIASES).
    // TokenConfig has no LLMConfig dep so the raw lookup misses. Analytics + cost
    // views canonicalize at the use site before calling pricingFor.
    expect(TokenConfig.pricingFor('claude-4')).toBeNull();
    expect(TokenConfig.pricingFor('grok')).toBeNull();
  });

  it('claude-4-7-opus is the most expensive Anthropic model (Opus > Sonnet on both axes)', () => {
    const opus = TokenConfig.pricingFor('claude-4-7-opus');
    const sonnet = TokenConfig.pricingFor('claude-4-6-sonnet');
    expect(opus.input).toBeGreaterThan(sonnet.input);
    expect(opus.output).toBeGreaterThan(sonnet.output);
  });

  it('premium-pool models cost more on output than the standard-pool default (gpt-5-mini)', () => {
    const mini = TokenConfig.pricingFor('gpt-5-mini');
    for (const [id, m] of Object.entries(TokenConfig.MODELS)) {
      if (m.pool !== 'premium') continue;
      expect(m.pricing.output, `${id} (premium) should cost more on output than gpt-5-mini`).toBeGreaterThan(mini.output);
    }
  });
});

describe('TokenConfig — defaultEnabledModels (SSOT for boot + Vault default)', () => {
  it('no args (anonymous / pre-auth) enables only free models', () => {
    const d = TokenConfig.defaultEnabledModels();
    expect(d['gemini-2-5-flash']).toBe(true);
    expect(d['gpt-5-mini']).toBe(false);
    expect(d['claude-4-6-sonnet']).toBe(false);
    expect(d['gpt-5-4-pro']).toBe(false);
  });

  it('every model in the catalog gets an explicit boolean (no undefined keys)', () => {
    const d = TokenConfig.defaultEnabledModels({ pro: true, addons: ['claude', 'premium'] });
    for (const id of Object.keys(TokenConfig.MODELS)) {
      expect(typeof d[id], `${id} should have a boolean default`).toBe('boolean');
    }
  });

  it('free models are always on regardless of entitlement', () => {
    for (const args of [undefined, { pro: false }, { pro: true, addons: [] }, { pro: true, addons: ['claude', 'premium'] }]) {
      const d = TokenConfig.defaultEnabledModels(args);
      for (const [id, m] of Object.entries(TokenConfig.MODELS)) {
        if (m.pool === null || m.weight === 0) {
          expect(d[id], `free model ${id} should be on`).toBe(true);
        }
      }
    }
  });

  it('prices retired ids for history rows but keeps them out of the lineup', () => {
    // LEGACY_MODELS: usage history still carries these ids; analytics must
    // price them as-billed, while the live lineup must not surface them.
    expect(TokenConfig.poolFor('grok-4-1-fast')).toBe('standard');
    expect(TokenConfig.weightFor('grok-4-1-fast')).toBe(2);
    expect(TokenConfig.poolFor('llama-4-scout')).toBe('standard');
    expect(TokenConfig.weightFor('llama-4-scout')).toBe(1);
    expect(TokenConfig.isFreeModel('grok-4-1-fast')).toBe(false);
    expect(TokenConfig.pricingFor('llama-4-scout')).toEqual({ input: 0.11, output: 0.34 });
    expect(TokenConfig.modelsInPool('standard')).not.toContain('grok-4-1-fast');
    expect(TokenConfig.modelsInPool('standard')).not.toContain('llama-4-scout');
    const d = TokenConfig.defaultEnabledModels({ pro: true, addons: [] });
    expect(d['grok-4-1-fast']).toBeUndefined();
    expect(d['llama-4-scout']).toBeUndefined();
  });

  it('Pro without add-ons enables standard-pool models, not claude/premium', () => {
    const d = TokenConfig.defaultEnabledModels({ pro: true, addons: [] });
    expect(d['gpt-5-mini']).toBe(true);
    expect(d['gpt-oss-120b']).toBe(true);
    expect(d['grok-4-3']).toBe(true);
    expect(d['claude-4-6-sonnet']).toBe(false);
    expect(d['gpt-5-4-pro']).toBe(false);
  });

  it('Claude add-on enables the claude pool only (still no premium)', () => {
    const d = TokenConfig.defaultEnabledModels({ pro: true, addons: ['claude'] });
    expect(d['claude-4-6-sonnet']).toBe(true);
    expect(d['claude-4-7-opus']).toBe(true);
    expect(d['gpt-5-4-pro']).toBe(false);
    expect(d['openai-o3']).toBe(false);
  });

  it('both add-ons enable every model', () => {
    const d = TokenConfig.defaultEnabledModels({ pro: true, addons: ['claude', 'premium'] });
    for (const id of Object.keys(TokenConfig.MODELS)) {
      expect(d[id], `${id} should be on with full entitlement`).toBe(true);
    }
  });

  it('add-on without Pro does NOT unlock paid models (Pro is the gate)', () => {
    const d = TokenConfig.defaultEnabledModels({ pro: false, addons: ['claude', 'premium'] });
    expect(d['claude-4-6-sonnet']).toBe(false);
    expect(d['gpt-5-4-pro']).toBe(false);
    expect(d['gemini-2-5-flash']).toBe(true); // free still on
  });
});
