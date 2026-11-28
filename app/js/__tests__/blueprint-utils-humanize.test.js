import { describe, it, expect, afterEach } from 'vitest';

describe('BlueprintUtils.humanizeModel', () => {
  const h = BlueprintUtils.humanizeModel;

  describe('known model ids', () => {
    it('humanizes Claude family ids', () => {
      expect(h('claude-opus-4-7')).toBe('Claude Opus 4.7');
      expect(h('claude-sonnet-4-6')).toBe('Claude Sonnet 4.6');
      expect(h('claude-haiku-4-5-20251001')).toBe('Claude Haiku 4.5');
      expect(h('claude-haiku-4-5')).toBe('Claude Haiku 4.5');
    });

    it('humanizes Gemini family ids', () => {
      expect(h('gemini-2.5-flash')).toBe('Gemini 3.5 Flash-Lite');
      expect(h('gemini-2.5-pro')).toBe('Gemini 2.5 Pro');
      expect(h('gemini-2.0-flash-lite')).toBe('Gemini 2.0 Lite');
    });

    it('humanizes GPT family ids', () => {
      expect(h('gpt-5.2')).toBe('GPT-5.2');
      expect(h('gpt-5-mini')).toBe('GPT-6 Luna');
      expect(h('gpt-4o')).toBe('GPT-4o');
    });

    it('humanizes other provider ids', () => {
      expect(h('grok-4')).toBe('Grok 4');
      expect(h('grok-4-1-fast')).toBe('Grok 4.1 Fast');
      expect(h('llama-4-scout')).toBe('Llama 4 Scout');
      expect(h('grok-4-3')).toBe('Grok 4.7');
      expect(h('gpt-oss-120b')).toBe('GPT-OSS 120B');
    });

    it('humanizes the full 10-model catalog ids', () => {
      expect(h('gemini-2-5-flash')).toBe('Gemini 3.5 Flash-Lite');
      expect(h('claude-4-6-sonnet')).toBe('Claude Sonnet 5.5');
      expect(h('claude-4-7-opus')).toBe('Claude Opus 5.5');
      expect(h('gpt-5-4-pro')).toBe('GPT-6.2 Astra');
      expect(h('openai-o3')).toBe('GPT-6.2 Sol');
      expect(h('gemini-2-5-pro')).toBe('Gemini 4 Carbon');
    });

    it('humanizes the nice-auto magic id', () => {
      expect(h('nice-auto')).toBe('NICE Auto');
    });
  });

  describe('humanizeModelShort — compact pill-friendly variant', () => {
    const s = BlueprintUtils.humanizeModelShort;

    it('returns the short form for known ids', () => {
      expect(s('gemini-2-5-flash')).toBe('Gemini Flash-Lite');
      expect(s('claude-4-6-sonnet')).toBe('Claude Sonnet');
      expect(s('claude-4-7-opus')).toBe('Claude Opus');
      expect(s('gpt-5-mini')).toBe('GPT Luna');
      expect(s('openai-o3')).toBe('GPT Sol');
      expect(s('grok-4-1-fast')).toBe('Grok Fast');
      expect(s('llama-4-scout')).toBe('Llama Scout');
    });

    it('falls back to humanizeModel when no short variant exists', () => {
      expect(s('some-future-model')).toBe('Some Future Model');
    });

    it('returns empty string for null / undefined', () => {
      expect(s(null)).toBe('');
      expect(s(undefined)).toBe('');
    });
  });

  describe('unknown ids — generic fallback', () => {
    it('Title-Cases unknown kebab-case ids', () => {
      expect(h('some-future-model')).toBe('Some Future Model');
    });

    it('keeps version segments intact', () => {
      expect(h('foo-bar-1.5-turbo')).toBe('Foo Bar 1.5 Turbo');
    });

    it('handles single-word ids', () => {
      expect(h('grok')).toBe('Grok');
    });
  });

  describe('edge cases', () => {
    it('returns empty string for null or undefined', () => {
      expect(h(null)).toBe('');
      expect(h(undefined)).toBe('');
    });

    it('returns empty string for non-string input', () => {
      expect(h(42)).toBe('');
      expect(h({})).toBe('');
    });

    it('returns empty string for empty string', () => {
      expect(h('')).toBe('');
    });
  });
  describe('models on the user\'s own key', () => {
    afterEach(() => { delete globalThis.OwnKeys; });

    it('reads the model id when the desktop app\'s list is not loaded', () => {
      expect(h('byo:openai:gpt-5')).toBe('gpt-5 (your key)');
      expect(BlueprintUtils.humanizeModelShort('byo:openai:gpt-5')).toBe('gpt-5');
    });

    it('takes the name from OwnKeys when it is there', () => {
      globalThis.OwnKeys = { label: () => 'GPT-5' };
      expect(h('byo:openai:gpt-5')).toBe('GPT-5 (your key)');
      expect(BlueprintUtils.humanizeModelShort('byo:openai:gpt-5')).toBe('GPT-5');
    });
  });
});
