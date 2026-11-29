/* ═══════════════════════════════════════════════════════════════════
   NICE — Model Catalog (SSOT)

   Single source of truth for the AI-model presentation layer:
   display name, provider, speed/quality bars, marketing description,
   and per-model attachment capability flags (vision/pdf/audio/video).

   Pool + weight live in TokenConfig.MODELS; this module's `id` field
   joins to that. The pair forms the complete model record.

   Consumed by:
     • app/js/views/vault.js — "AI Models" picker + re-exports as
       VaultView.MODEL_CATALOG for backwards compatibility
     • app/js/views/agent-builder.js — derives LLM_PROVIDERS / LLM_MODELS
     • app/js/views/settings.js — model-list checklist
     • app/js/views/docs.js — Models section table
     • scripts/build-pricing.mjs — marketing pricing page generator

   Edit display copy here, then:
     • The app picks up changes on next page load (no build).
     • Re-run `npm run build:pricing` to regenerate www/pricing.html.

   UMD wrapper: works as a browser <script> (assigns ModelCatalog
   global) and as Node require() (returns the module).
═══════════════════════════════════════════════════════════════════ */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ModelCatalog = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {

  /* ── Catalog ──────────────────────────────────────────────────
     The 12 entries below match TokenConfig.MODELS (which is the
     SSOT for pool + weight). This catalog adds presentation-only
     fields like provider, speed, quality, and description copy.
     Capability flags drive prompt-panel attachment gating; `search`
     marks a model whose provider can search the web for it (nice-ai's
     SEARCH_PROVIDERS). */
  const MODEL_CATALOG = [
    // 2026-11-28 lineup: ids stay so saved chats, agents and settings keep
    // working; nice-ai's *_MODEL_MAP sends each to the model named here.
    // `was` keeps the old names, which saved replies carry as their label.
    // ── Free tier (Gemini 3.5 Flash-Lite, included for everyone)
    { id: 'gemini-2-5-flash', name: 'Gemini 3.5 Flash-Lite', provider: 'Google', speed: 'fastest', quality: 'good',     desc: 'High-volume scaling. Best-in-class economics. Always free.', icon: 'circle', vision: true,  pdf: true,  audio: true,  video: true, search: true, was: ['Gemini 2.5 Flash'] },

    // ── Standard pool (Pro)
    { id: 'gpt-5-mini',       name: 'GPT-6 Luna',        provider: 'OpenAI',    speed: 'fast',    quality: 'good',      desc: 'Low-cost, reliable general intelligence. 1M context.',        icon: 'circle', vision: true,  pdf: false, audio: false, video: false, search: true, was: ['GPT-5 mini'] },
    // GPT-OSS 120B replaced Llama 4 Scout 2026-07-26: Groq deprecated
    // llama-4-scout on 2026-06-17 and recommends this as the migration
    // target. Open-weights OpenAI model served on Groq hardware with the
    // GROQ_API_KEY; vision stays false (no image support on this host).
    { id: 'gpt-oss-120b',     name: 'GPT-OSS 120B',      provider: 'OpenAI',    speed: 'fastest', quality: 'good',      desc: 'Open-weights frontier reasoning on Groq silicon. 128K context.',     icon: 'circle', vision: false, pdf: false, audio: false, video: false, search: true },
    // xAI supports vision upstream, but it is not smoke-tested through
    // nice-ai's OpenAI-compat translator yet; flip once verified.
    { id: 'grok-4-3',         name: 'Grok 4.7',          provider: 'xAI',       speed: 'fast',    quality: 'excellent', desc: '1M token context and always-on reasoning. Real-time research.',      icon: 'circle', vision: false, pdf: false, audio: false, video: false, search: true, was: ['Grok 4.3'] },
    { id: 'deepseek-v4-flash', name: 'DeepSeek V4.1 Flash', provider: 'DeepSeek',  speed: 'fast',    quality: 'excellent', desc: 'Frontier open-source intelligence at commodity prices. 1M context.', icon: 'circle', vision: false, pdf: false, audio: false, video: false, search: true, was: ['DeepSeek V4 Flash'] },
    // Kimi supports visual input upstream, but the image passthrough is
    // not smoke-tested through nice-ai yet. Flip vision once verified.
    { id: 'kimi-k2-6',        name: 'Kimi K3.1 Pro',     provider: 'Moonshot AI', speed: 'slow',   quality: 'excellent', desc: 'Agentic open-source model built for long-horizon tool work.',        icon: 'circle', vision: false, pdf: false, audio: false, video: false, was: ['Kimi K2.6'] },
    { id: 'nemotron-3-super', name: 'Nemotron 3.5 Super', provider: 'NVIDIA',    speed: 'fast',    quality: 'good',      desc: 'Efficient open reasoning. 120B parameters, 12B active per pass.',    icon: 'circle', vision: false, pdf: false, audio: false, video: false },
    // 2026-11-29. Qwen 4 Max and Mistral Large 4 take images upstream, but
    // the image passthrough is not smoke-tested through nice-ai yet, nor is
    // their search (Qwen's compatible API returns no sources, GLM's search
    // settings disagree across its docs, Mistral's is on an API it retires).
    { id: 'qwen-4-max',       name: 'Qwen 4 Max',        provider: 'Alibaba',   speed: 'medium',  quality: 'excellent', desc: 'Alibaba\'s flagship for complex reasoning and coding. 1M context.',     icon: 'circle', vision: false, pdf: false, audio: false, video: false },
    { id: 'glm-5-3',          name: 'GLM-5.3',           provider: 'Z.ai',      speed: 'medium',  quality: 'excellent', desc: 'Z.ai\'s open flagship, built for agents and tool use. 1M context.',     icon: 'circle', vision: false, pdf: false, audio: false, video: false },
    { id: 'mistral-large-4',  name: 'Mistral Large 4',   provider: 'Mistral',   speed: 'fast',    quality: 'excellent', desc: 'Mistral\'s flagship at a low price, fast and strong at writing. 1M context.',icon: 'circle', vision: false, pdf: false, audio: false, video: false },

    // ── Claude pool (Claude add-on)
    { id: 'claude-4-6-sonnet', name: 'Claude Sonnet 5.5', provider: 'Anthropic', speed: 'fast',    quality: 'excellent', desc: 'Best balance of speed, cost, and intelligence. Production default.', icon: 'circle', vision: true,  pdf: true,  audio: false, video: false, search: true, was: ['Claude 4.6 Sonnet'] },
    { id: 'claude-4-7-opus',   name: 'Claude Opus 5.5',   provider: 'Anthropic', speed: 'slow',    quality: 'best',      desc: 'Expert writing and nuanced synthesis. Premium flagship.',            icon: 'circle', vision: true,  pdf: true,  audio: false, video: false, search: true, was: ['Claude 4.7 Opus'] },

    // ── Premium pool (Premium add-on)
    { id: 'gpt-5-4-pro',      name: 'GPT-6.2 Astra',     provider: 'OpenAI',    speed: 'medium',  quality: 'best',      desc: 'Complex reasoning and coding, multimodal. OpenAI\'s flagship.',           icon: 'circle', vision: true,  pdf: false, audio: false, video: false, search: true, was: ['GPT-5.4 Pro'] },
    { id: 'openai-o3',        name: 'GPT-6.2 Sol',       provider: 'OpenAI',    speed: 'medium',  quality: 'best',      desc: 'Frontier reasoning and STEM solving at a working price.',       icon: 'circle', vision: true,  pdf: false, audio: false, video: false, search: true, was: ['OpenAI o3'] },
    { id: 'gemini-2-5-pro',   name: 'Gemini 4 Carbon',   provider: 'Google',    speed: 'medium',  quality: 'excellent', desc: 'Native multimodal synthesis. 1M+ token context window.',             icon: 'circle', vision: true,  pdf: true,  audio: true,  video: true, search: true, was: ['Gemini 2.5 Pro'] },
  ];

  function getById(id) {
    return MODEL_CATALOG.find(m => m.id === id) || null;
  }

  function listProviders() {
    return [...new Set(MODEL_CATALOG.map(m => m.provider))];
  }

  /* ── Provider colors ──────────────────────────────────────────
     Agent cards on the crew view are framed in their model's provider
     color, so a glance shows which model does which job. Fixed across
     themes, like card colors always were. */
  const PROVIDER_COLORS = {
    'Google':      '#4f8df5',
    'Anthropic':   '#d97757',
    'OpenAI':      '#19a37f',
    'xAI':         '#9aa0a6',
    'DeepSeek':    '#6d7cfe',
    'Moonshot AI': '#8b6cff',
    'NVIDIA':      '#76b900',
    'Alibaba':     '#ff6a00',
    'Z.ai':        '#3d5afe',
    'Mistral':     '#fa520f',
  };
  const FALLBACK_COLOR = '#94a3b8';

  // Providers of models on the user's own keys ('byo:<provider>:<model>'),
  // by the desktop app's provider id. Groq hosts other makers' models.
  const OWN_KEY_PROVIDERS = {
    anthropic: 'Anthropic', gemini: 'Google', openai: 'OpenAI', xai: 'xAI',
    deepseek: 'DeepSeek', moonshot: 'Moonshot AI', nvidia: 'NVIDIA',
    alibaba: 'Alibaba', zai: 'Z.ai', mistral: 'Mistral',
  };

  function providerColor(modelId) {
    if (typeof modelId === 'string' && modelId.startsWith('byo:')) {
      return PROVIDER_COLORS[OWN_KEY_PROVIDERS[modelId.split(':')[1]]] || FALLBACK_COLOR;
    }
    const m = getById(modelId);
    return (m && PROVIDER_COLORS[m.provider]) || FALLBACK_COLOR;
  }

  return { MODEL_CATALOG, PROVIDER_COLORS, getById, listProviders, providerColor };
}));
