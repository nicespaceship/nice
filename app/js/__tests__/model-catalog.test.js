/**
 * ModelCatalog tests — the SSOT for the AI-model presentation layer (display
 * name, provider, speed/quality, marketing copy, and the per-model attachment
 * capability flags that drive prompt-panel gating). The `id` field joins to
 * TokenConfig.MODELS (the SSOT for pool + weight); the headline test here pins
 * that join so a model added to one SSOT but not the other fails CI.
 *
 * model-catalog.js is a UMD module (ends `}));`), so the setup.js loadScript
 * regex won't promote it — load it through a CommonJS shim and read
 * module.exports. TokenConfig is already a global (setup.js loads it).
 */

import { describe, it, expect } from 'vitest';

const { readFileSync } = await import('fs');
const { resolve, dirname } = await import('path');
const { fileURLToPath } = await import('url');
const __dir = dirname(fileURLToPath(import.meta.url));

function loadUMD(rel) {
  const code = readFileSync(resolve(__dir, rel), 'utf-8');
  const mod = { exports: {} };
  new Function('module', 'exports', code)(mod, mod.exports); // CommonJS branch
  return mod.exports;
}
const { MODEL_CATALOG, LLM_MODELS, LLM_PROVIDERS, PROVIDER_COLORS, getById, listProviders, providerColor } = loadUMD('../lib/model-catalog.js');

describe('ModelCatalog.MODEL_CATALOG — shape', () => {
  it('gives every entry the required presentation + capability fields', () => {
    for (const m of MODEL_CATALOG) {
      expect(typeof m.id, m.id).toBe('string');
      expect(m.id).toBeTruthy();
      expect(typeof m.name, m.id).toBe('string');
      expect(m.name).toBeTruthy();
      expect(typeof m.provider, m.id).toBe('string');
      expect(typeof m.speed, m.id).toBe('string');
      expect(typeof m.quality, m.id).toBe('string');
      expect(typeof m.desc, m.id).toBe('string');
      expect(m.desc).toBeTruthy();
      // Capability flags are read as booleans by the prompt-panel gate — a
      // missing/undefined flag would read as "no capability". Pin the type.
      for (const cap of ['vision', 'pdf', 'audio', 'video']) {
        expect(typeof m[cap], `${m.id}.${cap}`).toBe('boolean');
      }
    }
  });

  it('has unique model ids', () => {
    const ids = MODEL_CATALOG.map(m => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps the free Gemini Flash fully multimodal (the attachment fallback target)', () => {
    const flash = getById('gemini-2-5-flash');
    expect(flash).not.toBeNull();
    expect(flash.vision).toBe(true);
    expect(flash.pdf).toBe(true);
    expect(flash.audio).toBe(true);
    expect(flash.video).toBe(true);
  });
});

describe('ModelCatalog.getById', () => {
  it('returns the entry for a known id', () => {
    const m = getById('claude-4-7-opus');
    expect(m).not.toBeNull();
    expect(m.name).toBe('Claude Opus 5.5');
    expect(m.provider).toBe('Anthropic');
  });

  it('returns null for an unknown id', () => {
    expect(getById('gpt-9-ultra')).toBeNull();
  });

  it('returns null for missing / empty input', () => {
    expect(getById()).toBeNull();
    expect(getById('')).toBeNull();
  });

  it('returns the live catalog object, not a copy', () => {
    expect(getById('gpt-5-mini')).toBe(MODEL_CATALOG.find(m => m.id === 'gpt-5-mini'));
  });
});

describe('ModelCatalog.listProviders', () => {
  it('returns the provider set with no duplicates', () => {
    const provs = listProviders();
    expect(new Set(provs).size).toBe(provs.length);
  });

  it('covers every provider present in the catalog', () => {
    const provs = listProviders();
    for (const m of MODEL_CATALOG) expect(provs).toContain(m.provider);
  });

  it('matches the current provider roster', () => {
    expect([...listProviders()].sort()).toEqual(['Anthropic', 'DeepSeek', 'Google', 'Moonshot AI', 'NVIDIA', 'OpenAI', 'xAI']);
  });
});

describe('ModelCatalog ↔ TokenConfig.MODELS join (SSOT invariant)', () => {
  it('gives every catalog id a TokenConfig.MODELS entry (pool + weight)', () => {
    for (const m of MODEL_CATALOG) {
      expect(TokenConfig.MODELS[m.id], `${m.id} missing from TokenConfig.MODELS`).toBeDefined();
    }
  });

  it('gives every TokenConfig.MODELS id a catalog entry (presentation)', () => {
    for (const id of Object.keys(TokenConfig.MODELS)) {
      expect(getById(id), `${id} missing from MODEL_CATALOG`).not.toBeNull();
    }
  });

  it('describes the exact same model set across both SSOTs', () => {
    const catalogIds = MODEL_CATALOG.map(m => m.id).sort();
    const configIds = Object.keys(TokenConfig.MODELS).sort();
    expect(catalogIds).toEqual(configIds);
  });
});

describe('ModelCatalog.providerColor — models on the user\'s own key', () => {
  it('frames an own-key model in its maker\'s color', () => {
    expect(providerColor('byo:anthropic:claude-x')).toBe(PROVIDER_COLORS.Anthropic);
    expect(providerColor('byo:gemini:gemini-3-pro')).toBe(PROVIDER_COLORS.Google);
    expect(providerColor('byo:moonshot:kimi-k2')).toBe(PROVIDER_COLORS['Moonshot AI']);
  });

  it('falls back for a host of other makers\' models', () => {
    expect(providerColor('byo:groq:llama-x')).toBe(providerColor('no-such-model'));
  });
});

describe('ModelCatalog.LLM_MODELS / LLM_PROVIDERS — the registry shape', () => {
  it('gives one model per catalog entry with its label, provider id and strict capability flags', () => {
    expect(LLM_MODELS.map(m => m.id)).toEqual(MODEL_CATALOG.map(m => m.id));
    for (const m of LLM_MODELS) {
      const src = MODEL_CATALOG.find(c => c.id === m.id);
      expect(m.label).toBe(src.name);
      expect(m.provider).toBe(src.provider.toLowerCase().replace(/\s/g, ''));
      for (const flag of ['vision', 'pdf', 'audio', 'video']) expect(m[flag]).toBe(src[flag] === true);
    }
    expect(LLM_MODELS.find(m => m.id === 'kimi-k2-6').provider).toBe('moonshotai');
  });

  it('gives one provider per distinct catalog provider, with the icon of its first model', () => {
    const names = [...new Set(MODEL_CATALOG.map(m => m.provider))];
    expect(LLM_PROVIDERS.map(p => p.name)).toEqual(names);
    for (const p of LLM_PROVIDERS) {
      expect(p.id).toBe(p.name.toLowerCase().replace(/\s/g, ''));
      expect(p.icon).toBe(MODEL_CATALOG.find(m => m.provider === p.name).icon);
    }
  });

  it('sets the LLM_MODELS and LLM_PROVIDERS globals when loaded as a browser script', () => {
    const code = readFileSync(resolve(__dir, '../lib/model-catalog.js'), 'utf-8');
    const root = {};
    new Function('module', 'self', code)(undefined, root);
    expect(root.ModelCatalog.MODEL_CATALOG).toHaveLength(MODEL_CATALOG.length);
    expect(root.LLM_MODELS).toBe(root.ModelCatalog.LLM_MODELS);
    expect(root.LLM_PROVIDERS).toBe(root.ModelCatalog.LLM_PROVIDERS);
  });
});
