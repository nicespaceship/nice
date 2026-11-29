// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const { createLlmHost, searchKind, parseModel, _redact, secureStoreAvailable, _anthropicBody, _openaiBody, _geminiBody, PROVIDERS } = require('../llm-host.js');

// Stands in for Electron's safeStorage: reversible, but never the plain key.
const safe = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from('enc:' + Buffer.from(s).toString('hex')),
  decryptString: (b) => Buffer.from(b.toString().slice(4), 'hex').toString(),
});

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });

let tmp, file;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nice-llm-')); file = path.join(tmp, 'keys.json'); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const KEY = 'sk-ant-test-1234567890';

function hostWith(responder, { available = true } = {}) {
  const fetch = vi.fn(async (url, init) => responder(url, init));
  return { fetch, host: createLlmHost({ file, safeStorage: safe(available), fetch }) };
}

const messages = [
  { role: 'system', content: 'Be brief.' },
  { role: 'user', content: 'fix it' },
  { role: 'assistant', content: [{ type: 'text', text: 'Reading.' }, { type: 'tool_use', id: 't1', name: 'read_file', input: { path: 'a.js' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', name: 'read_file', content: '{"content":"x"}' }] },
];
const tools = [{ name: 'read_file', description: 'Read', parameters: { type: 'object', properties: { path: { type: 'string' } } } }];

describe('keys', () => {
  it('checks a key with the provider, saves it encrypted, and never hands it back', async () => {
    const { fetch, host } = hostWith(() => json(200, { data: [{ id: 'claude-x', display_name: 'Claude X' }] }));
    const models = await host.setKey('anthropic', '  ' + KEY + ' ');
    expect(models).toEqual([{ id: 'claude-x', label: 'Claude X' }]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/models?limit=1000');
    expect(init.headers['x-api-key']).toBe(KEY);
    const saved = fs.readFileSync(file, 'utf8');
    expect(saved).not.toContain(KEY);
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600');
    const list = host.providers();
    expect(list.find(p => p.id === 'anthropic')).toEqual({ id: 'anthropic', label: 'Anthropic', hasKey: true });
    expect(JSON.stringify(list)).not.toContain(KEY);
    expect(host.clearKey('anthropic')).toBe(true);
    expect(host.providers().find(p => p.id === 'anthropic').hasKey).toBe(false);
  });

  it('does not save a key the provider refuses', async () => {
    const { host } = hostWith(() => json(401, { error: { message: 'invalid x-api-key ' + KEY } }));
    await expect(host.setKey('anthropic', KEY)).rejects.toMatchObject({ code: 'EKEY', status: 401 });
    await expect(host.setKey('anthropic', KEY)).rejects.toThrow(/\[key\]/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('saves nothing without a secure key store', async () => {
    const { fetch, host } = hostWith(() => json(200, { data: [] }), { available: false });
    await expect(host.setKey('openai', 'sk-abcdefgh12345')).rejects.toMatchObject({ code: 'ENOSTORE' });
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(false);
  });

  it('refuses unknown providers and things that are not keys', async () => {
    const { host } = hostWith(() => json(200, {}));
    await expect(host.setKey('nope', KEY)).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(host.setKey('openai', 'short')).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(host.setKey('openai', 'has a space in it')).rejects.toMatchObject({ code: 'EINVAL' });
    expect(() => host.clearKey('__proto__')).toThrow();
  });

  it('lists only chat models for OpenAI and Gemini', async () => {
    const { host } = hostWith((url) => url.includes('openai')
      ? json(200, { data: [{ id: 'gpt-5' }, { id: 'text-embedding-3' }, { id: 'gpt-4o-realtime' }, { id: 'o3' }, { id: 'dall-e-3' }] })
      : json(200, { models: [
        { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      ] }));
    expect((await host.setKey('openai', 'sk-abcdefgh12345')).map(m => m.id)).toEqual(['gpt-5', 'o3']);
    expect(await host.setKey('google', 'AIzaabcdefgh12345')).toEqual([{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }]);
  });
});

describe('chat', () => {
  async function chatWith(provider, reply, body) {
    // A listed chat model, for providers that check a key with a reply (NVIDIA).
    const { fetch, host } = hostWith((url) => json(200, url.endsWith('/chat/completions') ? { choices: [] } : { data: [{ id: 'acme/x-instruct' }], models: [] }));
    await host.setKey(provider, provider === 'google' ? 'AIzaabcdefgh12345' : 'sk-abcdefgh12345');
    fetch.mockImplementation(async () => json(200, reply));
    const out = await host.chat({ messages, tools, temperature: 0.3, max_tokens: 1000, ...body });
    const [url, init] = fetch.mock.calls.at(-1);
    return { out, url, sent: JSON.parse(init.body), headers: init.headers };
  }

  it('speaks Anthropic', async () => {
    const { out, url, sent } = await chatWith('anthropic', {
      model: 'claude-x', stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 2 },
      content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: 'Editing.' }, { type: 'tool_use', id: 't2', name: 'edit_file', input: { path: 'a.js' } }],
    }, { model: 'byo:anthropic:claude-x' });
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(sent.system).toBe('Be brief.');
    expect(sent.messages.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(sent.messages[2].content[0]).toEqual({ type: 'tool_result', tool_use_id: 't1', content: '{"content":"x"}' });
    expect(sent.tools[0].input_schema).toEqual(tools[0].parameters);
    expect(out).toEqual({
      content: [{ type: 'text', text: 'Editing.' }, { type: 'tool_use', id: 't2', name: 'edit_file', input: { path: 'a.js' } }],
      stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 2 }, model: 'claude-x',
    });
  });

  it('speaks OpenAI chat completions, with reasoning-model parameters', async () => {
    const { out, url, sent, headers } = await chatWith('openai', {
      model: 'gpt-5', usage: { prompt_tokens: 7, completion_tokens: 3 },
      choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'run_command', arguments: '{"command":"npm test"}' } }] } }],
    }, { model: 'byo:openai:gpt-5' });
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(headers.authorization).toBe('Bearer sk-abcdefgh12345');
    expect(sent.messages.map(m => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(sent.messages[2].tool_calls[0]).toEqual({ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.js"}' } });
    expect(sent.messages[3]).toEqual({ role: 'tool', tool_call_id: 't1', content: '{"content":"x"}' });
    expect(sent.max_completion_tokens).toBe(1000);
    expect(sent.temperature).toBeUndefined();
    expect(out.content).toEqual([{ type: 'tool_use', id: 'c1', name: 'run_command', input: { command: 'npm test' } }]);
    expect(out.stop_reason).toBe('tool_use');
    expect(out.usage).toEqual({ input_tokens: 7, output_tokens: 3 });
  });

  describe('a screenshot after a tool result', () => {
    const IMG = 'data:image/jpeg;base64,QUJD';
    const withShot = [...messages.slice(0, -1), { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', name: 'read_file', content: '{"content":"x"}' }, { type: 'image_url', image_url: { url: IMG } }] }];
    const ok = { anthropic: { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }, openai: { choices: [{ message: { content: 'ok' } }] }, google: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } };

    it('goes to Claude after the tool result, in the same turn', async () => {
      const { sent } = await chatWith('anthropic', ok.anthropic, { model: 'byo:anthropic:claude-x', messages: withShot });
      expect(sent.messages.at(-1).content.map(p => p.type)).toEqual(['tool_result', 'image']);
      expect(sent.messages.at(-1).content[1].source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: 'QUJD' });
    });

    it('goes to OpenAI as a user message after the tool message', async () => {
      const { sent } = await chatWith('openai', ok.openai, { model: 'byo:openai:gpt-5', messages: withShot });
      expect(sent.messages.map(m => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'user']);
      expect(sent.messages.at(-1).content).toEqual([{ type: 'image_url', image_url: { url: IMG } }]);
    });

    it('goes to Gemini beside the function response', async () => {
      const { sent } = await chatWith('google', ok.google, { model: 'byo:google:gemini-2.5-flash', messages: withShot });
      const parts = sent.contents.at(-1).parts;
      expect(parts[0].functionResponse).toBeTruthy();
      expect(parts[1]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
    });

    it('becomes a line of text for a model that cannot see images', async () => {
      const { sent } = await chatWith('deepseek', ok.openai, { model: 'byo:deepseek:deepseek-chat', messages: withShot });
      expect(JSON.stringify(sent)).not.toContain('base64');
      expect(sent.messages.at(-1).content).toBe('[An image was left out: deepseek-chat cannot see images.]');
      for (const [id, sees] of [['gpt-3.5-turbo', false], ['o3-mini', false], ['gpt-4o', true]]) expect(PROVIDERS.openai.sees(id)).toBe(sees);
      expect(PROVIDERS.groq.sees('llama-3.3-70b-versatile')).toBe(false);
      expect(PROVIDERS.groq.sees('meta-llama/llama-4-scout-17b-16e-instruct')).toBe(true);
      expect(PROVIDERS.xai.sees('grok-3')).toBe(false);
      expect(PROVIDERS.xai.sees('grok-4')).toBe(true);
    });
  });

  it('checks an NVIDIA key with a one-token reply, since its model list needs no key', async () => {
    const list = { data: [{ id: 'bigcode/starcoder2-15b' }, { id: 'acme/old-model' }, { id: 'google/gemma-3-4b-it' }, { id: 'nvidia/embed-qa-4' }] };
    const run = async (answer) => {
      const tried = [];
      const { host } = hostWith((url, init) => {
        if (url.endsWith('/models')) return json(200, list);
        const m = JSON.parse(init.body).model;
        tried.push(m);
        return answer(m);
      });
      host.clearKey('nvidia');
      const r = await host.setKey('nvidia', 'nvapi-abcdefgh12345').then(() => 'saved', e => e.code);
      return { r, tried, has: host.providers().find(p => p.id === 'nvidia').hasKey };
    };
    // Instruct and chat models first; the embedding model is not offered.
    const bad = await run(() => json(401, { detail: 'Invalid JWT' }));
    expect(bad).toMatchObject({ r: 'EKEY', has: false, tried: ['google/gemma-3-4b-it'] });
    expect(await run(() => json(200, { choices: [{ message: { content: 'H' } }] }))).toMatchObject({ r: 'saved', has: true });
    // Gone or not a chat model: the next one is tried.
    const gone = await run((m) => (m === 'google/gemma-3-4b-it' ? json(410, { detail: 'end of life' }) : m === 'acme/old-model' ? json(200, { choices: [] }) : json(404, {})));
    expect(gone).toMatchObject({ r: 'saved', has: true, tried: ['google/gemma-3-4b-it', 'acme/old-model'] });
    // None could tell: not saved.
    expect(await run(() => json(404, {}))).toMatchObject({ r: 'EPROVIDER', has: false });
    // A 400 that names the key is still a refused key.
    expect(await run(() => json(400, { error: { message: 'Invalid API key' } }))).toMatchObject({ r: 'EKEY', has: false });
    expect(await run(() => json(500, { error: 'down' }))).toMatchObject({ r: 'EPROVIDER', has: false });
    // One model closed to the account, busy or failing: the next one tells.
    for (const status of [403, 429, 503]) {
      const r = await run((m) => (m === 'google/gemma-3-4b-it' ? json(status, { detail: 'x' }) : json(200, { choices: [] })));
      expect(r).toMatchObject({ r: 'saved', has: true, tried: ['google/gemma-3-4b-it', 'acme/old-model'] });
    }
    // Every model said 403: refused.
    expect(await run(() => json(403, { detail: 'Authorization failed' }))).toMatchObject({ r: 'EKEY', has: false });
  });

  it('tries at most five NVIDIA models, and checks other providers by their list alone', async () => {
    const many = { data: Array.from({ length: 9 }, (_, i) => ({ id: 'acme/m' + i + '-instruct' })) };
    let chats = 0;
    const { host } = hostWith((url) => (url.endsWith('/models') ? json(200, many) : (chats++, json(404, {}))));
    await expect(host.setKey('nvidia', 'nvapi-abcdefgh12345')).rejects.toMatchObject({ code: 'EPROVIDER' });
    expect(chats).toBe(5);
    const other = hostWith(() => json(200, { data: [{ id: 'kimi-k2.6' }] }));
    await other.host.setKey('moonshot', 'sk-abcdefgh12345');
    expect(other.fetch.mock.calls.map(c => c[0])).toEqual(['https://api.moonshot.ai/v1/models']);
  });

  it('speaks to Moonshot and NVIDIA at the addresses nice-ai uses, and never sends Kimi a temperature', async () => {
    const reply = { choices: [{ message: { content: 'ok' } }] };
    const kimi = await chatWith('moonshot', reply, { model: 'byo:moonshot:kimi-k2.6' });
    expect(kimi.url).toBe('https://api.moonshot.ai/v1/chat/completions');
    expect(kimi.headers.authorization).toBe('Bearer sk-abcdefgh12345');
    expect(kimi.sent.model).toBe('kimi-k2.6');
    expect(kimi.sent.temperature).toBeUndefined();
    expect(kimi.sent.max_tokens).toBe(1000);
    const nim = await chatWith('nvidia', reply, { model: 'byo:nvidia:nvidia/nemotron-3-super-120b-a12b' });
    expect(nim.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(nim.sent.model).toBe('nvidia/nemotron-3-super-120b-a12b');
    expect(nim.sent.temperature).toBe(0.3);
    expect(nim.out.content).toEqual([{ type: 'text', text: 'ok' }]);
    expect(PROVIDERS.nvidia.sees('nvidia/nemotron-3-super-120b-a12b')).toBe(false);
    expect(PROVIDERS.nvidia.sees('meta/llama-3.2-90b-vision-instruct')).toBe(true);
    expect(PROVIDERS.moonshot.sees('kimi-k2.6')).toBe(false);
  });

  it('speaks Gemini and carries the thought signature of a call back', async () => {
    const { out, url, sent, headers } = await chatWith('google', {
      modelVersion: 'gemini-2.5-flash', usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 },
      candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'hmm' }, { functionCall: { name: 'list_files', args: {} }, thoughtSignature: 'sig1' }] } }],
    }, { model: 'byo:google:gemini-2.5-flash', messages: [...messages, { role: 'assistant', content: [{ type: 'tool_use', id: 't9', name: 'list_files', input: {}, signature: 'sig0' }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't9', content: '[]' }] }] });
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(url).not.toContain('key=');
    expect(headers['x-goog-api-key']).toBe('AIzaabcdefgh12345');
    expect(sent.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
    expect(sent.contents.map(c => c.role)).toEqual(['user', 'model', 'user', 'model', 'user']);
    expect(sent.contents[3].parts[0]).toEqual({ functionCall: { name: 'list_files', args: {} }, thoughtSignature: 'sig0' });
    expect(sent.contents[4].parts[0]).toEqual({ functionResponse: { name: 'list_files', response: { content: '[]' } } });
    expect(sent.tools[0].functionDeclarations[0].name).toBe('read_file');
    expect(out.content).toHaveLength(1);
    expect(out.content[0]).toMatchObject({ type: 'tool_use', name: 'list_files', signature: 'sig1' });
    expect(out.stop_reason).toBe('tool_use');
  });

  it('turns what it cannot send into a note', async () => {
    const { sent } = await chatWith('anthropic', { content: [], stop_reason: 'end_turn' }, {
      model: 'byo:anthropic:claude-x', tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'see' }, { type: 'document', document: { url: 'data:application/pdf;base64,AA' } }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] }],
    });
    const parts = sent.messages[0].content;
    expect(parts[1].text).toMatch(/left out/);
    expect(parts[2]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } });
    expect(sent.tools).toBeUndefined();
  });

  it('says when there is no key, and refuses ids that are not own-key models', async () => {
    const { fetch, host } = hostWith(() => json(200, {}));
    await expect(host.chat({ model: 'byo:openai:gpt-5', messages })).rejects.toMatchObject({ code: 'ENOKEY' });
    await expect(host.chat({ model: 'gemini-2-5-flash', messages })).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(host.chat({ model: 'byo:evil:x', messages })).rejects.toMatchObject({ code: 'EINVAL' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('codes rate limits and missing models so the caller can retry or say so', async () => {
    const { fetch, host } = hostWith(() => json(200, { data: [] }));
    await host.setKey('openai', 'sk-abcdefgh12345');
    fetch.mockImplementationOnce(async () => json(429, { error: { message: 'slow down' } }));
    await expect(host.chat({ model: 'byo:openai:gpt-5', messages })).rejects.toMatchObject({ code: 'ERATELIMIT', status: 429 });
    fetch.mockImplementationOnce(async () => json(404, { error: { message: 'no such model' } }));
    await expect(host.chat({ model: 'byo:openai:gpt-9', messages })).rejects.toMatchObject({ code: 'ENOMODEL', status: 404 });
    fetch.mockImplementationOnce(async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); });
    await expect(host.chat({ model: 'byo:openai:gpt-5', messages })).rejects.toMatchObject({ code: 'ETIMEDOUT' });
  });
});

describe('web search', () => {
  async function searchWith(provider, model, responder) {
    const { fetch, host } = hostWith((url) => json(200, url.endsWith('/chat/completions') ? { choices: [] } : { data: [{ id: 'x' }], models: [] }));
    await host.setKey(provider, provider === 'google' ? 'AIzaabcdefgh12345' : 'sk-abcdefgh12345');
    fetch.mockClear();
    fetch.mockImplementation(async (url, init) => responder(url, JSON.parse(init.body)));
    const out = await host.chat({ model: 'byo:' + provider + ':' + model, web_search: true, tools: [], messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Who won?' }] });
    return { out, calls: fetch.mock.calls.map(([url, init]) => ({ url, sent: JSON.parse(init.body) })) };
  }
  const today = new Date().toISOString().slice(0, 10);

  it('has Claude search with its own tool, capped, and keeps only the answer after the search', async () => {
    const { out, calls } = await searchWith('anthropic', 'claude-x', () => json(200, {
      model: 'claude-x', stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 4, server_tool_use: { web_search_requests: 1 } },
      content: [{ type: 'text', text: 'Let me look.' }, { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'q' } },
        { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://a.test/', title: 'A' }] },
        { type: 'text', text: 'The Bills ', citations: [{ type: 'web_search_result_location', url: 'https://b.test/x', title: 'B' }] }, { type: 'text', text: 'won.' }],
    }));
    expect(calls[0].sent.tools).toEqual([{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]);
    expect(calls[0].sent.system).toContain('Today is ' + today);
    expect(out.content).toEqual([{ type: 'text', text: 'The Bills won.' }]);
    expect(out.citations).toEqual([{ url: 'https://b.test/x', title: 'B' }]);
  });

  it('carries a paused Claude turn on with only the searches the reply has left', async () => {
    let n = 0;
    const { out, calls } = await searchWith('anthropic', 'claude-x', () => json(200, n++ === 0
      ? { stop_reason: 'pause_turn', usage: { server_tool_use: { web_search_requests: 2 } }, content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }] }
      : { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: 'Done.' }] }));
    expect(calls).toHaveLength(2);
    expect(calls[1].sent.tools[0].max_uses).toBe(1);
    expect(calls[1].sent.messages.at(-1)).toEqual({ role: 'assistant', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }] });
    expect(out.content[0].text).toBe('Done.');
  });

  it('has Gemini search with Google, passing on its sources and Search suggestions', async () => {
    const { out, calls } = await searchWith('google', 'gemini-x', () => json(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Bills.' }] },
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://g.test/r', title: 'g.test' } }], searchEntryPoint: { renderedContent: '<div>chips</div>' } } }] }));
    expect(calls[0].sent.tools).toEqual([{ google_search: {} }]);
    expect(out.citations).toEqual([{ url: 'https://g.test/r', title: 'g.test' }]);
    expect(out.search_suggestions).toBe('<div>chips</div>');
  });

  it('has OpenAI and xAI search through their Responses API', async () => {
    for (const provider of ['openai', 'xai']) {
      const { out, calls } = await searchWith(provider, 'm-1', () => json(200, { status: 'completed', usage: { input_tokens: 3, output_tokens: 2 }, output: [
        { type: 'web_search_call', id: 'w1' },
        { type: 'message', content: [{ type: 'output_text', text: 'Bills.', annotations: [{ type: 'url_citation', url: 'https://o.test/', title: 'O' }, { type: 'url_citation', url: 'javascript:x' }] }] },
      ] }));
      expect(calls[0].url).toMatch(/\/responses$/);
      expect(calls[0].sent.tools).toEqual([{ type: 'web_search' }]);
      expect(calls[0].sent.input[0].role).toBe('system');
      expect(calls[0].sent.input[0].content).toContain('Today is ' + today);
      expect(out.content).toEqual([{ type: 'text', text: 'Bills.' }]);
      expect(out.citations).toEqual([{ url: 'https://o.test/', title: 'O' }]);
    }
  });

  it('has GPT-OSS on Groq and DeepSeek search with their own tools', async () => {
    const groq = await searchWith('groq', 'openai/gpt-oss-120b', () => json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Bills【1†L1】 won.', executed_tools: [{ search_results: { results: [{ url: 'https://q.test/', title: 'Q' }] } }] } }] }));
    expect(groq.calls[0].sent.tools).toEqual([{ type: 'browser_search' }]);
    expect(groq.calls[0].sent.reasoning_effort).toBe('low');
    expect(groq.out.content[0].text).toBe('Bills won.');
    expect(groq.out.citations).toEqual([{ url: 'https://q.test/', title: 'Q' }]);
    const ds = await searchWith('deepseek', 'deepseek-flash', () => json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Bills.', annotations: [{ type: 'url_citation', url_citation: { url: 'https://d.test/', title: 'D' } }] } }] }));
    expect(ds.calls[0].sent.tools).toEqual([{ type: 'deepseek_web_search' }]);
    expect(ds.out.citations).toEqual([{ url: 'https://d.test/', title: 'D' }]);
  });

  it('answers without search, and says so, for a model that can\'t search', async () => {
    const { out, calls } = await searchWith('moonshot', 'kimi-x', () => json(200, { choices: [{ finish_reason: 'stop', message: { content: 'From memory.' } }] }));
    expect(calls[0].sent.tools).toBeUndefined();
    expect(out.web_search).toEqual({ note: 'unsupported' });
    expect(out.content[0].text).toBe('From memory.');
  });

  it('answers once without search when the provider refuses the search, but not when it refuses the key', async () => {
    const { out, calls } = await searchWith('openai', 'm-1', (url) => url.endsWith('/responses')
      ? json(400, { error: { message: 'web_search not supported' } })
      : json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Plain.' } }] }));
    expect(calls.map(c => c.url.split('/').pop())).toEqual(['responses', 'completions']);
    expect(out.web_search).toEqual({ note: 'failed' });
    expect(out.content[0].text).toBe('Plain.');
    await expect(searchWith('openai', 'm-1', () => json(401, { error: { message: 'bad key' } }))).rejects.toMatchObject({ code: 'EKEY' });
  });

  it('agrees with the page on which own-key models search (OwnKeys.canSearch)', () => {
    const OwnKeys = require('../../app/js/lib/own-keys.js');
    const cases = [['anthropic', 'claude-x'], ['google', 'gemini-x'], ['openai', 'gpt-4o'], ['xai', 'grok-4.7'], ['deepseek', 'deepseek-flash'],
      ['groq', 'openai/gpt-oss-120b'], ['groq', 'llama-4-scout'], ['moonshot', 'kimi-x'], ['nvidia', 'nemotron'],
      ['alibaba', 'qwen4-max'], ['zai', 'glm-5.3'], ['mistral', 'mistral-large-4-0']];
    for (const [provider, model] of cases) expect(OwnKeys.canSearch('byo:' + provider + ':' + model)).toBe(!!searchKind(provider, model));
  });

  it('sends an older OpenAI model the output limit it takes, and a reply with tools no search', async () => {
    const { calls } = await searchWith('openai', 'gpt-4-0613', () => json(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] }));
    expect(calls[0].sent.max_output_tokens).toBe(4096);
    const { fetch, host } = hostWith(() => json(200, { data: [{ id: 'x' }] }));
    await host.setKey('openai', 'sk-abcdefgh12345');
    fetch.mockImplementation(async () => json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Plain.' } }] }));
    const out = await host.chat({ model: 'byo:openai:gpt-6', web_search: true, tools, messages });
    expect(fetch.mock.calls.at(-1)[0]).toMatch(/chat\/completions$/);
    expect(out.web_search).toBeUndefined();
  });

  it('doesn\'t answer again without search after an outage', async () => {
    await expect(searchWith('openai', 'm-1', () => json(503, { error: { message: 'down' } }))).rejects.toMatchObject({ code: 'EPROVIDER', status: 503 });
  });

  it('treats a search reply with no answer as a failed search', async () => {
    const { out } = await searchWith('xai', 'm-1', (url) => url.endsWith('/responses')
      ? json(200, { status: 'incomplete', output: [{ type: 'reasoning' }] })
      : json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Plain.' } }] }));
    expect(out.web_search).toEqual({ note: 'failed' });
  });
});

describe('Qwen, GLM and Mistral', () => {
  it('lists Qwen\'s chat models from Model Studio\'s own list, at its international address', async () => {
    const { fetch, host } = hostWith((url) => json(200, { output: { models: [{ model: 'qwen4-max' }, { model: 'qwen3-tts-flash' }, { model: 'qwen3.8-flash' }] } }));
    const models = await host.setKey('alibaba', 'sk-abcdefgh12345');
    expect(fetch.mock.calls[0][0]).toBe('https://dashscope-intl.aliyuncs.com/api/v1/models?page_size=100&page_no=1');
    expect(models.map(m => m.id)).toEqual(['qwen3.8-flash', 'qwen4-max']);
    fetch.mockImplementation(async () => json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Hi' } }] }));
    await host.chat({ model: 'byo:alibaba:qwen4-max', messages: [{ role: 'user', content: 'Hi' }] });
    expect(fetch.mock.calls.at(-1)[0]).toBe('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions');
  });

  it('checks a Z.ai key with a reply when it has no model list, and keeps GLM\'s temperature at 1 or less', async () => {
    const { fetch, host } = hostWith((url) => url.endsWith('/models') ? json(404, { error: 'not found' }) : json(200, { choices: [{ finish_reason: 'stop', message: { content: 'Hi' } }] }));
    const models = await host.setKey('zai', 'zai-abcdefgh12345');
    expect(models.map(m => m.id)).toEqual(['glm-5.3', 'glm-5.3-flash']);
    expect(fetch.mock.calls[1][0]).toBe('https://api.z.ai/api/paas/v4/chat/completions');
    await host.chat({ model: 'byo:zai:glm-5.3', temperature: 1.4, messages: [{ role: 'user', content: 'Hi' }] });
    expect(JSON.parse(fetch.mock.calls.at(-1)[1].body).temperature).toBe(1);
  });

  it('saves no Z.ai key when its model list 404s and the test reply refuses it, or the list can\'t be reached', async () => {
    const refused = hostWith((url) => url.endsWith('/models') ? json(404, {}) : json(401, { error: { message: 'bad key' } }));
    await expect(refused.host.setKey('zai', 'zai-abcdefgh12345')).rejects.toMatchObject({ code: 'EKEY' });
    expect(refused.host.providers().find(p => p.id === 'zai').hasKey).toBe(false);
    const offline = hostWith(() => { throw new TypeError('fetch failed'); });
    await expect(offline.host.setKey('zai', 'zai-abcdefgh12345')).rejects.toMatchObject({ code: 'ENETWORK' });
    expect(offline.host.providers().find(p => p.id === 'zai').hasKey).toBe(false);
  });

  it('pages through Qwen\'s model list', async () => {
    const { fetch, host } = hostWith((url) => json(200, url.endsWith('page_no=1')
      ? { output: { total: 2, models: [{ model: 'qwen4-max' }] } }
      : { output: { total: 2, models: [{ model: 'qwen3.8-flash' }] } }));
    const models = await host.setKey('alibaba', 'sk-abcdefgh12345');
    expect(fetch.mock.calls.map(c => c[0].split('page_no=')[1])).toEqual(['1', '2']);
    expect(models.map(m => m.id)).toEqual(['qwen3.8-flash', 'qwen4-max']);
  });

  it('refuses a Z.ai key its model list refuses', async () => {
    const { host } = hostWith(() => json(401, { error: { message: 'bad key' } }));
    await expect(host.setKey('zai', 'zai-abcdefgh12345')).rejects.toMatchObject({ code: 'EKEY' });
  });

  it('gives Mistral tool call ids in its nine-character form, the same for a call and its result', () => {
    const sent = _openaiBody(PROVIDERS.mistral, 'mistral-large-4-0', { messages });
    const call = sent.messages.find(m => m.role === 'assistant').tool_calls[0].id;
    const result = sent.messages.find(m => m.role === 'tool').tool_call_id;
    expect(call).toMatch(/^[A-Za-z0-9]{9}$/);
    expect(result).toBe(call);
    expect(_openaiBody(PROVIDERS.openai, 'gpt-6', { messages }).messages.find(m => m.role === 'tool').tool_call_id).toBe('t1');
  });
});

describe('provider rules', () => {
  it('refuses Linux\'s built-in-password store', () => {
    const s = { ...safe(), getSelectedStorageBackend: () => 'basic_text' };
    expect(secureStoreAvailable(s, 'linux')).toBe(false);
    expect(secureStoreAvailable({ ...safe(), getSelectedStorageBackend: () => 'gnome_libsecret' }, 'linux')).toBe(true);
    expect(secureStoreAvailable(s, 'darwin')).toBe(true);
    expect(secureStoreAvailable(safe(false), 'darwin')).toBe(false);
  });

  it('leaves out models the chat API cannot run', () => {
    const openai = PROVIDERS.openai.chatModel;
    expect(['gpt-5', 'gpt-5-mini', 'o3'].every(openai)).toBe(true);
    expect(['gpt-5-pro', 'o3-pro', 'gpt-5-codex', 'o3-deep-research'].some(openai)).toBe(false);
    expect(PROVIDERS.deepseek.chatModel('deepseek-reasoner')).toBe(false);
    expect(PROVIDERS.deepseek.chatModel('deepseek-chat')).toBe(true);
    expect(PROVIDERS.moonshot.chatModel('kimi-k2.6')).toBe(true);
    expect(PROVIDERS.moonshot.chatModel('kimi-k2-thinking')).toBe(false);
    const nv = PROVIDERS.nvidia.chatModel;
    expect(['nvidia/nemotron-3-super-120b-a12b', 'meta/llama-3.3-70b-instruct', 'qwen/qwen3-coder-480b-a35b-instruct'].every(nv)).toBe(true);
    expect(['nvidia/nv-embedqa-e5-v5', 'nvidia/llama-3.2-nv-rerankqa-1b-v2', 'meta/llama-guard-4-12b', 'nvidia/parakeet-ctc-1.1b-asr', 'black-forest-labs/flux.1-dev', 'baai/bge-m3'].some(nv)).toBe(false);
  });


  it('sets output limits each provider takes', () => {
    const msgs = [{ role: 'user', content: 'hi' }];
    expect(_anthropicBody('claude-3-haiku-20240307', { messages: msgs }).max_tokens).toBe(4096);
    expect(_anthropicBody('claude-sonnet-4-5', { messages: msgs }).max_tokens).toBe(8192);
    expect(_openaiBody(PROVIDERS.openai, 'o3', { messages: msgs }).max_completion_tokens).toBe(32000);
    expect(_openaiBody(PROVIDERS.groq, 'llama', { messages: msgs, temperature: 0.3 })).toMatchObject({ max_tokens: 8192, temperature: 0.3 });
    expect(_openaiBody(PROVIDERS.openai, 'gpt-4-turbo', { messages: msgs }).max_completion_tokens).toBe(4096);
    expect(_openaiBody(PROVIDERS.openai, 'gpt-4o', { messages: msgs }).max_completion_tokens).toBe(8192);
    expect(_geminiBody({ messages: msgs, temperature: 0.3 }, 'gemini-3-pro').generationConfig).toEqual({ maxOutputTokens: 32768 });
    expect(_geminiBody({ messages: msgs }, 'gemini-2.0-flash').generationConfig).toEqual({ maxOutputTokens: 8192 });
    expect(_geminiBody({ messages: msgs, temperature: 0.3 }, 'gemini-2.5-flash').generationConfig.temperature).toBe(0.3);
  });

  it('reads Google\'s 400 for a bad key as a refused key, and a blocked prompt as an error', async () => {
    const { fetch, host } = hostWith(() => json(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }));
    await expect(host.setKey('google', 'AIzaabcdefgh12345')).rejects.toMatchObject({ code: 'EKEY' });
    fetch.mockImplementation(async () => json(200, { models: [] }));
    await host.setKey('google', 'AIzaabcdefgh12345');
    fetch.mockImplementation(async () => json(200, { promptFeedback: { blockReason: 'SAFETY' } }));
    await expect(host.chat({ model: 'byo:google:gemini-2.5-flash', messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/declined the request \(SAFETY\)/);
  });
});

describe('helpers', () => {
  it('parses own-key model ids, keeping colons in the model', () => {
    expect(parseModel('byo:groq:openai/gpt-oss-120b')).toEqual({ provider: 'groq', model: 'openai/gpt-oss-120b' });
    expect(parseModel('byo:openai:ft:gpt-4o:acme')).toEqual({ provider: 'openai', model: 'ft:gpt-4o:acme' });
  });
  it('redacts keys from provider messages', () => {
    expect(_redact('Incorrect API key provided: sk-proj-ab***xyz', null)).toBe('Incorrect API key provided: [key]');
    expect(_redact('bad secret123secret', 'secret123secret')).toBe('bad [key]');
  });
});
