/**
 * NICE Desktop — your own API keys
 *
 * Keeps the API keys the user adds for model providers and makes model
 * calls with them from the main process, so a key never reaches the page:
 * the page sees only which providers have one. Keys are encrypted with
 * Electron's safeStorage (the macOS Keychain, Windows DPAPI, or the Linux
 * secret store) and written to a file only the user can read. Without a
 * real store nothing is saved: on Linux with no keyring, safeStorage
 * reports itself available but uses a password built into Chromium
 * ('basic_text'), which is refused here.
 *
 * Requests and replies use nice-ai's shape, so AgentExecutor treats a call
 * on the user's key like one through NICE:
 *   in:  { model: 'byo:<provider>:<model>', messages: [{ role, content }],
 *          tools?: [{ name, description, parameters }], temperature?, max_tokens? }
 *        content is a string or parts: text, tool_use, tool_result, image_url
 *   out: { content: [text | tool_use parts], stop_reason, usage, model }
 *
 * web_search: true (with no tools) has the model search the web with its
 * provider's own tool, as nice-ai does for NICE's models, on the user's
 * key and bill; the reply then also carries citations: [{ url, title }],
 * Gemini's search_suggestions, and web_search: { note } when it couldn't.
 */

const fs = require('fs');
const path = require('path');

const ANTHROPIC_VERSION = '2023-06-01';
const TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const MAX_MODELS = 300;

// OpenAI-compatible providers differ in base URL and in which listed
// models can chat.
const PROVIDERS = {
  // sees(model): whether the model takes images. A model that doesn't gets
  // a line of text in place of each image (a screenshot, an attachment).
  anthropic: { label: 'Anthropic', kind: 'anthropic', base: 'https://api.anthropic.com/v1', sees: (id) => !/^claude-(2|instant)/.test(id) },
  openai: {
    label: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1',
    // Pro, Codex and deep-research models answer only on the Responses API.
    chatModel: (id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|transcribe|tts|image|search|instruct|embedding|codex|deep-research|-pro\b)/.test(id),
    newParams: true,
    sees: (id) => !/^(gpt-3\.5|o1-mini|o3-mini)/.test(id),
  },
  google: { label: 'Google Gemini', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', sees: () => true },
  xai: { label: 'xAI', kind: 'openai', base: 'https://api.x.ai/v1', chatModel: (id) => !/(image|imagine|embed)/.test(id), sees: (id) => /(vision|grok-4)/.test(id) },
  groq: { label: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', chatModel: (id) => !/(whisper|tts|guard|playai)/.test(id), sees: (id) => /(llama-4|vision)/.test(id) },
  // The reasoner's thinking has its own rules for tool calls across steps,
  // which this does not handle yet.
  deepseek: { label: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com', chatModel: (id) => !/reasoner/.test(id), sees: () => false },
  // The addresses nice-ai and model-watch call. Kimi takes only its
  // default temperature, so none is sent. The thinking models keep their
  // reasoning across tool calls, which this does not carry yet.
  moonshot: {
    label: 'Moonshot (Kimi)', kind: 'openai', base: 'https://api.moonshot.ai/v1', noTemperature: true,
    chatModel: (id) => !/thinking/.test(id), sees: (id) => /vision/.test(id),
  },
  // NVIDIA's catalog lists embedding, reranking, safety, speech, code
  // completion and image models beside the chat ones, and keeps retired
  // models listed; only chat models are offered. Its model list needs no
  // key, so a key is checked with a one-token reply instead (checkByChat).
  nvidia: {
    label: 'NVIDIA', kind: 'openai', base: 'https://integrate.api.nvidia.com/v1', checkByChat: true,
    chatModel: (id) => !/(embed|rerank|retriev|guard|safety|reward|clip|parakeet|whisper|canary|tts|asr|riva|ocr|deplot|kosmos|fuyu|neva|paligemma|grounding|bge|e5-|nv-ingest|flux|stable-diffusion|sdxl|audio|starcoder|gliner|detector|calibration)/i.test(id),
    sees: (id) => /(vision|-vl\b|-vl-)/i.test(id),
  },
  // Added 2026-11-29 at the addresses nice-ai calls. Images stay out until
  // they're tested through each API (sees: false sends a line instead).
  // Alibaba Model Studio (international): its model list is its own shape
  // at its own address (list), not under compatible-mode.
  alibaba: {
    label: 'Alibaba (Qwen)', kind: 'openai', base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    // Paged: { output: { total, models: [{ model }] } }.
    list: {
      url: (page) => 'https://dashscope-intl.aliyuncs.com/api/v1/models?page_size=100&page_no=' + page,
      read: (r) => ((r.output && r.output.models) || []).map(m => m && m.model),
      total: (r) => (r.output && typeof r.output.total === 'number') ? r.output.total : null,
    },
    chatModel: (id) => /^qwen/i.test(id) && !/(audio|tts|asr|realtime|image|embedding|omni|-mt|livetranslate|deep-research|-vl)/i.test(id),
    sees: () => false,
  },
  // Z.ai's standard API (not the Coding Plan). Its model list isn't
  // documented, so a key it won't list for is checked by a one-token reply
  // from its current models (fixedModels). GLM takes temperatures up to 1.
  zai: {
    label: 'Z.ai (GLM)', kind: 'openai', base: 'https://api.z.ai/api/paas/v4', maxTemperature: 1,
    fixedModels: ['glm-5.3', 'glm-5.3-flash'],
    chatModel: (id) => /^glm/i.test(id), sees: () => false,
  },
  // Mistral takes tool call ids of nine letters and digits only (shortIds).
  mistral: {
    label: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', shortIds: true,
    chatModel: (id) => !/(embed|moderation|ocr|transcribe|voxtral|codestral-embed)/i.test(id), sees: () => false,
  },
};

class LlmHostError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    if (status) this.status = status;
  }
}

const fail = (code, message, status) => { throw new LlmHostError(code, message, status); };

function _provider(id) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(PROVIDERS, id)) fail('EINVAL', 'Unknown provider: ' + String(id));
  return PROVIDERS[id];
}

/* ── Key store ─────────────────────────────────────────────────────── */

function secureStoreAvailable(safe, platform = process.platform) {
  if (!safe || !safe.isEncryptionAvailable()) return false;
  if (platform === 'linux' && typeof safe.getSelectedStorageBackend === 'function') {
    const backend = safe.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

class KeyStore {
  constructor(file, safeStorage) {
    this.file = file;
    this.safe = safeStorage;
  }

  _available() { return secureStoreAvailable(this.safe); }

  _load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch { return {}; }
  }

  _save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  has(provider) { return Object.prototype.hasOwnProperty.call(this._load(), provider); }

  get(provider) {
    const enc = this._load()[provider];
    if (!enc) return null;
    if (!this._available()) fail('ENOSTORE', 'This computer\'s key store is not available, so saved keys cannot be read.');
    try { return this.safe.decryptString(Buffer.from(enc, 'base64')); }
    catch { fail('ENOSTORE', 'The saved key could not be read. Add it again.'); }
  }

  set(provider, key) {
    if (!this._available()) fail('ENOSTORE', 'This computer has no secure key store available, so La Forge will not save the key.');
    const data = this._load();
    data[provider] = this.safe.encryptString(key).toString('base64');
    this._save(data);
  }

  clear(provider) {
    const data = this._load();
    if (!(provider in data)) return false;
    delete data[provider];
    this._save(data);
    return true;
  }
}

/* ── HTTP ──────────────────────────────────────────────────────────── */

// Provider error messages sometimes quote part of the key; the page never
// gets one back.
function _redact(text, key) {
  let s = String(text || '');
  if (key) s = s.split(key).join('[key]');
  return s.replace(/\b(sk-[A-Za-z0-9_*-]{4,}|sk_[A-Za-z0-9_*-]{4,}|xai-[A-Za-z0-9_*-]{4,}|gsk_[A-Za-z0-9_*-]{4,}|AIza[A-Za-z0-9_*-]{4,}|nvapi-[A-Za-z0-9_*-]{4,})/g, '[key]');
}

function _errorFor(status, body, key, label) {
  let msg = '';
  try {
    const j = JSON.parse(body);
    const e = j && (j.error || j);
    msg = typeof e === 'string' ? e : (e && (e.message || e.msg)) || '';
  } catch { msg = String(body || '').slice(0, 300); }
  msg = _redact(msg, key).slice(0, 500);
  // Google answers a bad key with 400.
  if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test(msg))) return new LlmHostError('EKEY', label + ' refused the key' + (msg ? ': ' + msg : '.'), status);
  if (status === 429) return new LlmHostError('ERATELIMIT', label + ' is rate limiting this key' + (msg ? ': ' + msg : '.'), status);
  if (status === 404) return new LlmHostError('ENOMODEL', label + ' does not have that model' + (msg ? ': ' + msg : '.'), status);
  return new LlmHostError('EPROVIDER', label + ' answered ' + status + (msg ? ': ' + msg : '.'), status);
}

async function _request(fetchFn, url, { method = 'GET', headers = {}, body, key, label, timeoutMs = TIMEOUT_MS }) {
  let res;
  try {
    res = await fetchFn(url, {
      method,
      headers: body ? { 'content-type': 'application/json', ...headers } : headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const timeout = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    fail(timeout ? 'ETIMEDOUT' : 'ENETWORK', timeout ? label + ' did not answer in time.' : 'Could not reach ' + label + ': ' + _redact(e && e.message, key));
  }
  const text = await res.text();
  if (!res.ok) throw _errorFor(res.status, text, key, label);
  try { return JSON.parse(text); }
  catch { fail('EPROVIDER', label + ' sent a reply that is not JSON.'); }
}

function _authHeaders(p, key) {
  if (p.kind === 'anthropic') return { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION };
  if (p.kind === 'gemini') return { 'x-goog-api-key': key };
  return { authorization: 'Bearer ' + key };
}

/* For a provider whose model list answers without a key (NVIDIA): a
   one-token reply from one of its chat models, the likeliest first, each
   with a short time limit. A 401 (or a 400 that names the key) refuses the
   key at once. Anything else from one model, whether gone, not a chat
   model, closed to this account (403), busy (429), failing (5xx) or slow,
   can't tell the key either way, so the next is tried. A key every model
   answered 403 is refused; when no model could tell, the key is not saved. */
const CHECK_TRIES = 5;
const CHECK_TIMEOUT_MS = 20000;
async function _checkKey(fetchFn, providerId, key, models) {
  const p = _provider(providerId);
  if (!p.checkByChat && !(models || []).some(m => m && m.unlisted)) return;
  const ids = (models || []).map(m => m.id);
  const likely = (id) => /(instruct|chat|-it$|-it-)/i.test(id);
  const order = [...ids.filter(likely), ...ids.filter(id => !likely(id))].slice(0, CHECK_TRIES);
  let forbidden = 0;
  let last = null;
  for (const model of order) {
    try {
      await _request(fetchFn, p.base + '/chat/completions', {
        method: 'POST', headers: _authHeaders(p, key), key, label: p.label, timeoutMs: CHECK_TIMEOUT_MS,
        body: { model, messages: [{ role: 'user', content: 'Hi' }], max_tokens: 1 },
      });
      return;
    } catch (e) {
      last = e;
      if (e && e.code === 'EKEY' && e.status !== 403) throw e;
      if (e && e.status === 403) forbidden++;
    }
  }
  if (order.length && forbidden === order.length) throw last;
  fail('EPROVIDER', p.label + ' could not check the key: none of its models answered. Try again later.');
}

/* ── Models ────────────────────────────────────────────────────────── */

async function listModels(fetchFn, providerId, key) {
  const p = _provider(providerId);
  const auth = { headers: _authHeaders(p, key), key, label: p.label };
  let models;
  if (p.kind === 'anthropic') {
    const r = await _request(fetchFn, p.base + '/models?limit=1000', auth);
    models = (r.data || []).map(m => ({ id: m.id, label: m.display_name || m.id }));
  } else if (p.kind === 'gemini') {
    const r = await _request(fetchFn, p.base + '/models?pageSize=1000', auth);
    models = (r.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /^models\/gemini/.test(m.name || '')
        && !/(tts|image|embedding|live|native-audio)/.test(m.name))
      .map(m => ({ id: m.name.slice('models/'.length), label: m.displayName || m.name.slice('models/'.length) }));
  } else if (p.list) {
    const ids = [];
    for (let page = 1; page <= 5; page++) {
      const r = await _request(fetchFn, p.list.url(page), auth);
      const got = p.list.read(r).filter(id => typeof id === 'string' && !ids.includes(id));
      ids.push(...got);
      const total = p.list.total(r);
      if (!got.length || total == null || ids.length >= total) break;
    }
    models = ids.map(id => ({ id, label: id })).filter(m => !p.chatModel || p.chatModel(m.id));
  } else {
    let r;
    try { r = await _request(fetchFn, p.base + '/models', auth); }
    catch (e) {
      // A provider with no model list to read: its current models, and the
      // key gets checked with a reply (setKey) instead.
      if (!p.fixedModels || !e || (e.code !== 'ENOMODEL' && e.code !== 'EPROVIDER')) throw e;
      return p.fixedModels.map(id => ({ id, label: id, unlisted: true }));
    }
    models = (r.data || []).map(m => ({ id: m.id, label: m.id })).filter(m => !p.chatModel || p.chatModel(m.id));
  }
  return models
    .filter(m => typeof m.id === 'string' && m.id && m.id.length <= 200)
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, MAX_MODELS);
}

/* ── Requests ──────────────────────────────────────────────────────── */

const _parts = (content) => typeof content === 'string'
  ? (content ? [{ type: 'text', text: content }] : [])
  : (Array.isArray(content) ? content.filter(Boolean) : []);

const _resultText = (c) => typeof c === 'string' ? c : JSON.stringify(c == null ? '' : c);

function _dataUrl(url) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(url || ''));
  return m ? { mime: m[1], data: m[2] } : null;
}

// What a provider cannot take (a PDF, audio, video, an image it was given
// by URL) becomes a line of text, so the model knows something was left out.
const _leftOut = (part) => ({ type: 'text', text: '[An attachment (' + (part.type || 'file') + ') was left out: this model was called with your own key, which sends text and images only.]' });

function _splitSystem(messages) {
  const system = [];
  const rest = [];
  for (const m of messages || []) {
    if (m && m.role === 'system') system.push(typeof m.content === 'string' ? m.content : _parts(m.content).map(p => p.text || '').join('\n'));
    else if (m && (m.role === 'user' || m.role === 'assistant')) rest.push(m);
  }
  return { system: system.filter(Boolean).join('\n\n'), messages: rest };
}

function _anthropicBody(model, body) {
  const { system, messages } = _splitSystem(body.messages);
  const out = {
    model,
    // Claude 3 models stop at 4096 output tokens; later ones take more.
    max_tokens: body.max_tokens || (/^claude-3-(haiku|opus|sonnet)/.test(model) ? 4096 : 8192),
    messages: messages.map(m => ({
      role: m.role,
      content: _parts(m.content).map(p => {
        if (p.type === 'text') return p.text ? { type: 'text', text: p.text } : null;
        if (p.type === 'tool_use') return { type: 'tool_use', id: p.id, name: p.name, input: p.input || {} };
        if (p.type === 'tool_result') return { type: 'tool_result', tool_use_id: p.tool_use_id, content: _resultText(p.content), ...(p.is_error ? { is_error: true } : {}) };
        if (p.type === 'image_url') {
          const d = _dataUrl(p.image_url && p.image_url.url);
          return d ? { type: 'image', source: { type: 'base64', media_type: d.mime, data: d.data } } : _leftOut(p);
        }
        return _leftOut(p);
      }).filter(Boolean),
    })).filter(m => m.content.length),
  };
  if (system) out.system = system;
  // Opus 4.7 and the Claude 5.x models refuse a temperature.
  if (typeof body.temperature === 'number' && !/^claude-(opus-4-7|[a-z]+-5)/.test(String(model || ''))) out.temperature = body.temperature;
  if (Array.isArray(body.tools) && body.tools.length) {
    out.tools = body.tools.map(t => ({ name: t.name, description: t.description || '', input_schema: t.parameters || { type: 'object', properties: {} } }));
  }
  return out;
}

function _anthropicReply(r) {
  const content = (r.content || []).map(p => {
    if (p.type === 'text') return { type: 'text', text: p.text || '' };
    if (p.type === 'tool_use') return { type: 'tool_use', id: p.id, name: p.name, input: p.input || {} };
    return null;
  }).filter(Boolean);
  const stop = r.stop_reason === 'tool_use' ? 'tool_use' : r.stop_reason === 'max_tokens' ? 'max_tokens' : 'end_turn';
  const u = r.usage || {};
  return { content, stop_reason: stop, usage: { input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0 }, model: r.model };
}

const _reasoning = (p, model) => !!p.newParams && /^(o\d|gpt-[5-9])/.test(model);
// Reasoning spends from the same budget as the answer. Older GPT-4 and 3.5
// models stop at 4096.
const _maxOut = (p, model, body) => body.max_tokens || (_reasoning(p, model) ? 32000 : /^gpt-(3\.5|4)(-turbo|-\d|$)/.test(model) ? 4096 : 8192);

// Mistral's form for a tool call id: nine letters and digits. An id another
// provider made maps to one the same way for a call and its result.
function _shortId(id) {
  const s = String(id || '');
  if (/^[A-Za-z0-9]{9}$/.test(s)) return s;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  let out = '';
  for (let i = 0; i < 9; i++) { out += 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[h % 62]; h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; }
  return out;
}

function _openaiBody(p, model, body) {
  const cid = (id) => (p.shortIds ? _shortId(id) : id);
  const { system, messages } = _splitSystem(body.messages);
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    const parts = _parts(m.content);
    if (m.role === 'assistant') {
      const text = parts.filter(x => x.type === 'text').map(x => x.text).join('\n');
      const calls = parts.filter(x => x.type === 'tool_use').map(x => ({
        id: cid(x.id), type: 'function', function: { name: x.name, arguments: JSON.stringify(x.input || {}) },
      }));
      if (!text && !calls.length) continue;
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // A user turn: tool results go first as their own messages, then the rest.
    for (const x of parts.filter(x => x.type === 'tool_result')) {
      out.push({ role: 'tool', tool_call_id: cid(x.tool_use_id), content: _resultText(x.content) });
    }
    const rest = parts.filter(x => x.type !== 'tool_result').map(x => {
      if (x.type === 'text') return x.text ? { type: 'text', text: x.text } : null;
      if (x.type === 'image_url' && x.image_url && x.image_url.url) return { type: 'image_url', image_url: { url: x.image_url.url } };
      return _leftOut(x);
    }).filter(Boolean);
    if (!rest.length) continue;
    out.push({ role: 'user', content: rest.every(x => x.type === 'text') ? rest.map(x => x.text).join('\n') : rest });
  }
  const req = { model, messages: out };
  // OpenAI's reasoning models take max_completion_tokens and only the
  // default temperature.
  const reasoning = _reasoning(p, model);
  req[p.newParams ? 'max_completion_tokens' : 'max_tokens'] = _maxOut(p, model, body);
  if (typeof body.temperature === 'number' && !reasoning && !p.noTemperature) req.temperature = p.maxTemperature ? Math.min(body.temperature, p.maxTemperature) : body.temperature;
  if (Array.isArray(body.tools) && body.tools.length) {
    req.tools = body.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } }));
  }
  return req;
}

function _openaiReply(r) {
  const choice = (r.choices || [])[0] || {};
  const msg = choice.message || {};
  const content = [];
  if (typeof msg.content === 'string' && msg.content) content.push({ type: 'text', text: msg.content });
  (msg.tool_calls || []).forEach((c, i) => {
    if (!c || !c.function) return;
    let input = {};
    try { input = JSON.parse(c.function.arguments || '{}') || {}; } catch { input = {}; }
    content.push({ type: 'tool_use', id: c.id || 'call_' + i, name: c.function.name, input });
  });
  const hasCalls = content.some(x => x.type === 'tool_use');
  const stop = hasCalls ? 'tool_use' : choice.finish_reason === 'length' ? 'max_tokens' : 'end_turn';
  const u = r.usage || {};
  return { content, stop_reason: stop, usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0 }, model: r.model };
}

function _geminiBody(body, model) {
  const { system, messages } = _splitSystem(body.messages);
  // Gemini answers a function call by its name, not an id.
  const names = new Map();
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: _parts(m.content).map(p => {
      if (p.type === 'text') return p.text ? { text: p.text } : null;
      if (p.type === 'tool_use') {
        names.set(p.id, p.name);
        return { functionCall: { name: p.name, args: p.input || {} }, ...(p.signature ? { thoughtSignature: p.signature } : {}) };
      }
      if (p.type === 'tool_result') {
        return { functionResponse: { name: p.name || names.get(p.tool_use_id) || 'tool', response: { content: _resultText(p.content) } } };
      }
      if (p.type === 'image_url') {
        const d = _dataUrl(p.image_url && p.image_url.url);
        return d ? { inlineData: { mimeType: d.mime, data: d.data } } : { text: _leftOut(p).text };
      }
      return { text: _leftOut(p).text };
    }).filter(Boolean),
  })).filter(c => c.parts.length);
  const out = { contents, generationConfig: {} };
  if (system) out.systemInstruction = { parts: [{ text: system }] };
  // Gemini 3 is meant to run at its default temperature.
  if (typeof body.temperature === 'number' && !/^gemini-([3-9]|\d\d)/.test(String(model || ''))) out.generationConfig.temperature = body.temperature;
  // Thinking models (2.5 and later) spend from the same budget as the answer.
  out.generationConfig.maxOutputTokens = body.max_tokens || (/^gemini-(2\.5|[3-9])/.test(String(model || '')) ? 32768 : 8192);
  if (Array.isArray(body.tools) && body.tools.length) {
    out.tools = [{ functionDeclarations: body.tools.map(t => ({ name: t.name, description: t.description || '', ...(t.parameters ? { parameters: t.parameters } : {}) })) }];
  }
  return out;
}

function _geminiReply(r, model) {
  if (!(r.candidates || []).length && r.promptFeedback && r.promptFeedback.blockReason) {
    fail('EPROVIDER', 'Google Gemini declined the request (' + r.promptFeedback.blockReason + ').');
  }
  const cand = (r.candidates || [])[0] || {};
  const content = [];
  ((cand.content && cand.content.parts) || []).forEach((p, i) => {
    if (p.thought) return;
    if (typeof p.text === 'string' && p.text) content.push({ type: 'text', text: p.text });
    else if (p.functionCall) {
      content.push({
        type: 'tool_use', id: 'call_' + i + '_' + Date.now().toString(36), name: p.functionCall.name, input: p.functionCall.args || {},
        ...(p.thoughtSignature ? { signature: p.thoughtSignature } : {}),
      });
    }
  });
  if (!content.length && cand.finishReason && cand.finishReason !== 'STOP' && cand.finishReason !== 'MAX_TOKENS') {
    fail('EPROVIDER', 'Google Gemini stopped without an answer (' + cand.finishReason + ').');
  }
  const hasCalls = content.some(x => x.type === 'tool_use');
  const stop = hasCalls ? 'tool_use' : cand.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn';
  const u = r.usageMetadata || {};
  return { content, stop_reason: stop, usage: { input_tokens: u.promptTokenCount || 0, output_tokens: u.candidatesTokenCount || 0 }, model: r.modelVersion || model };
}

/* ── Web search ──────────────────────────────────────────────────────── */

// How a provider's model searches the web, or null: Claude's web search
// tool, Gemini's Google Search, OpenAI's and xAI's Responses API, Groq's
// browser search (GPT-OSS only) and DeepSeek's. Kimi's server never ran a
// search for a recent event in NICE's tests, and NVIDIA has none.
function searchKind(provider, model) {
  if (provider === 'anthropic') return 'anthropic';
  if (provider === 'google') return 'gemini';
  if (provider === 'openai' || provider === 'xai') return 'responses';
  if (provider === 'groq') return /gpt-oss/.test(model) ? 'groq' : null;
  if (provider === 'deepseek') return 'deepseek';
  return null;
}

const SEARCH_USES = 3;     // Claude searches per reply
const CITATIONS_MAX = 12;

function _cite(list, url, title) {
  if (typeof url !== 'string' || list.length >= CITATIONS_MAX) return;
  let u;
  try { u = new URL(url); } catch { return; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' || list.some(c => c.url === u.href)) return;
  list.push({ url: u.href, title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : u.hostname });
}

// A model doesn't know today's date, and without it may decide a recent
// event hasn't happened and never search.
function _withDate(body) {
  const line = 'Today is ' + new Date().toISOString().slice(0, 10) + ' (UTC).';
  return { ...body, messages: [{ role: 'system', content: line }, ...body.messages] };
}

async function _searchClaude(fetchFn, p, auth, model, body) {
  const req = _anthropicBody(model, body);
  const blocks = [];
  let used = 0, inTok = 0, outTok = 0, r;
  for (let turn = 0; turn < 3; turn++) {
    // A paused turn carries on only while the reply has searches left.
    if (turn && used >= SEARCH_USES) break;
    req.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: SEARCH_USES - used }];
    const msgs = blocks.length ? [...req.messages, { role: 'assistant', content: blocks }] : req.messages;
    r = await _request(fetchFn, p.base + '/messages', { ...auth, body: { ...req, messages: msgs } });
    blocks.push(...(r.content || []));
    used += (r.usage && r.usage.server_tool_use && r.usage.server_tool_use.web_search_requests) || 0;
    inTok += (r.usage && r.usage.input_tokens) || 0;
    outTok += (r.usage && r.usage.output_tokens) || 0;
    if (r.stop_reason !== 'pause_turn') break;
  }
  // The answer is the text after the last search, not "I'll look that up".
  let last = -1;
  blocks.forEach((b, i) => { if (b && b.type !== 'text') last = i; });
  let answer = blocks.slice(last + 1).filter(b => b && b.type === 'text');
  if (!answer.length) answer = blocks.filter(b => b && b.type === 'text');
  const citations = [];
  answer.forEach(b => (b.citations || []).forEach(c => _cite(citations, c && c.url, c && c.title)));
  if (!citations.length) blocks.forEach(b => { if (b && b.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach(x => _cite(citations, x && x.url, x && x.title)); });
  const text = answer.map(b => b.text || '').join('').trim();
  if (!text) fail('EPROVIDER', p.label + ' sent no answer.');
  return { content: [{ type: 'text', text }], stop_reason: r.stop_reason === 'max_tokens' || r.stop_reason === 'pause_turn' ? 'max_tokens' : 'end_turn', usage: { input_tokens: inTok, output_tokens: outTok }, model: r.model, citations };
}

async function _searchGemini(fetchFn, p, auth, model, body) {
  const req = { ..._geminiBody(body, model), tools: [{ google_search: {} }] };
  const r = await _request(fetchFn, p.base + '/models/' + encodeURIComponent(model) + ':generateContent', { ...auth, body: req });
  const out = _geminiReply(r, model);
  if (!out.content.some(x => x.type === 'text' && x.text.trim())) fail('EPROVIDER', p.label + ' sent no answer.');
  const g = ((r.candidates || [])[0] || {}).groundingMetadata || {};
  const citations = [];
  (g.groundingChunks || []).forEach(ch => _cite(citations, ch && ch.web && ch.web.uri, ch && ch.web && ch.web.title));
  const sug = g.searchEntryPoint && g.searchEntryPoint.renderedContent;
  return { ...out, citations, ...(typeof sug === 'string' && sug && sug.length <= 20000 ? { search_suggestions: sug } : {}) };
}

async function _searchResponses(fetchFn, p, auth, model, body) {
  const { system, messages } = _splitSystem(body.messages);
  const input = [];
  if (system) input.push({ role: 'system', content: system });
  for (const m of messages) {
    const parts = _parts(m.content);
    if (m.role === 'assistant') {
      const t = parts.filter(x => x.type === 'text').map(x => x.text).join('\n').trim();
      if (t) input.push({ role: 'assistant', content: t });
      continue;
    }
    const c = parts.map(x => {
      if (x.type === 'text') return x.text ? { type: 'input_text', text: x.text } : null;
      if (x.type === 'tool_result') return { type: 'input_text', text: _resultText(x.content) };
      if (x.type === 'image_url' && x.image_url && x.image_url.url) return { type: 'input_image', image_url: x.image_url.url };
      return { type: 'input_text', text: _leftOut(x).text };
    }).filter(Boolean);
    if (c.length) input.push({ role: 'user', content: c });
  }
  const r = await _request(fetchFn, p.base + '/responses', { ...auth, body: { model, input, tools: [{ type: 'web_search' }], max_output_tokens: _maxOut(p, model, body) } });
  let text = '';
  const citations = [];
  for (const item of Array.isArray(r.output) ? r.output : []) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const c of item.content) {
      if (!c || c.type !== 'output_text' || typeof c.text !== 'string') continue;
      text += (text ? '\n\n' : '') + c.text;
      (c.annotations || []).forEach(a => { if (a && a.type === 'url_citation') _cite(citations, a.url, a.title); });
    }
  }
  if (!citations.length && Array.isArray(r.citations)) r.citations.forEach(c => _cite(citations, typeof c === 'string' ? c : c && c.url, c && c.title));
  if (!text.trim()) fail('EPROVIDER', p.label + ' sent no answer.');
  const u = r.usage || {};
  return { content: [{ type: 'text', text: text.trim() }], stop_reason: r.status === 'incomplete' ? 'max_tokens' : 'end_turn', usage: { input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0 }, model: r.model || model, citations };
}

async function _searchCompat(fetchFn, p, auth, model, body, kind) {
  const req = _openaiBody(p, model, body);
  req.tools = [{ type: kind === 'groq' ? 'browser_search' : 'deepseek_web_search' }];
  // Groq's advice for browser search: low effort keeps it to a few searches.
  if (kind === 'groq') req.reasoning_effort = 'low';
  const r = await _request(fetchFn, p.base + '/chat/completions', { ...auth, body: req });
  const msg = (((r.choices || [])[0]) || {}).message || {};
  const citations = [];
  (msg.annotations || []).forEach(a => _cite(citations, a && ((a.url_citation && a.url_citation.url) || a.url), a && ((a.url_citation && a.url_citation.title) || a.title)));
  (msg.executed_tools || []).forEach(t => ((t && t.search_results && t.search_results.results) || []).forEach(x => _cite(citations, x && x.url, x && x.title)));
  let text = typeof msg.content === 'string' ? msg.content : '';
  // GPT-OSS marks its sources inline (【4†L1-L5】); the sources show apart.
  if (kind === 'groq') text = text.replace(/【[^】]*】/g, '');
  if (!text.trim()) fail('EPROVIDER', p.label + ' sent no answer.');
  const out = _openaiReply({ ...r, choices: [{ ...(r.choices || [])[0], message: { content: text } }] });
  return { ...out, citations };
}

/** 'byo:<provider>:<model>' → { provider, model }. The model id may hold ':'. */
function parseModel(id) {
  const m = /^byo:([a-z]+):(.+)$/.exec(String(id || ''));
  if (!m || !Object.prototype.hasOwnProperty.call(PROVIDERS, m[1])) fail('EINVAL', 'Not a model on your own key: ' + String(id));
  return { provider: m[1], model: m[2] };
}

/** The request with each image part replaced by a line saying the model can't see it. */
function _withoutImages(body, model) {
  const note = { type: 'text', text: '[An image was left out: ' + model + ' cannot see images.]' };
  return {
    ...body,
    messages: body.messages.map(m => (m && Array.isArray(m.content) && m.content.some(p => p && p.type === 'image_url'))
      ? { ...m, content: m.content.map(p => (p && p.type === 'image_url' ? note : p)) }
      : m),
  };
}

async function chat(fetchFn, store, body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages)) fail('EINVAL', 'A chat request needs messages.');
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) fail('ETOOBIG', 'This conversation is too large to send.');
  const { provider, model } = parseModel(body.model);
  const p = PROVIDERS[provider];
  const key = store.get(provider);
  if (!key) fail('ENOKEY', 'There is no ' + p.label + ' key. Add one in API keys.');
  if (p.sees && !p.sees(model)) body = _withoutImages(body, model);
  const auth = { method: 'POST', headers: _authHeaders(p, key), key, label: p.label };
  if (body.web_search === true) {
    // A reply with tools of its own doesn't search (as on nice-ai).
    if (Array.isArray(body.tools) && body.tools.length) return _plainChat(fetchFn, p, auth, model, body);
    body = _withDate(body);
    const kind = searchKind(provider, model);
    if (!kind) return { ...(await _plainChat(fetchFn, p, auth, model, body)), web_search: { note: 'unsupported' } };
    try {
      if (kind === 'anthropic') return await _searchClaude(fetchFn, p, auth, model, body);
      if (kind === 'gemini') return await _searchGemini(fetchFn, p, auth, model, body);
      if (kind === 'responses') return await _searchResponses(fetchFn, p, auth, model, body);
      return await _searchCompat(fetchFn, p, auth, model, body, kind);
    } catch (e) {
      // A provider that refuses the request with its search tool on (a 400
      // or 422), or a search reply with no answer (no status), still answers
      // without search. Anything else (a refused key, a rate limit, a
      // timeout, an outage, a request too large) would fail the same way
      // again, so it goes back as it is.
      if (!(e instanceof LlmHostError) || e.code !== 'EPROVIDER' || (e.status && e.status !== 400 && e.status !== 422)) throw e;
      return { ...(await _plainChat(fetchFn, p, auth, model, body)), web_search: { note: 'failed' } };
    }
  }
  return _plainChat(fetchFn, p, auth, model, body);
}

async function _plainChat(fetchFn, p, auth, model, body) {
  if (p.kind === 'anthropic') {
    return _anthropicReply(await _request(fetchFn, p.base + '/messages', { ...auth, body: _anthropicBody(model, body) }));
  }
  if (p.kind === 'gemini') {
    const url = p.base + '/models/' + encodeURIComponent(model) + ':generateContent';
    return _geminiReply(await _request(fetchFn, url, { ...auth, body: _geminiBody(body, model) }), model);
  }
  return _openaiReply(await _request(fetchFn, p.base + '/chat/completions', { ...auth, body: _openaiBody(p, model, body) }));
}

/* ── The host the IPC handlers call ────────────────────────────────── */

function createLlmHost({ file, safeStorage, fetch: fetchFn = globalThis.fetch }) {
  const store = new KeyStore(file, safeStorage);
  return {
    /** [{ id, label, hasKey }]; never a key. */
    providers: () => Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, hasKey: store.has(id) })),
    /** Checks the key by listing the provider's models, then saves it. Resolves to the models. */
    async setKey(providerId, key) {
      _provider(providerId);
      const k = typeof key === 'string' ? key.trim() : '';
      if (k.length < 8 || k.length > 1024 || /\s/.test(k)) fail('EINVAL', 'That does not look like an API key.');
      if (!secureStoreAvailable(safeStorage)) fail('ENOSTORE', 'This computer has no secure key store available, so La Forge will not save the key.');
      const models = await listModels(fetchFn, providerId, k);
      await _checkKey(fetchFn, providerId, k, models);
      store.set(providerId, k);
      return models;
    },
    clearKey: (providerId) => { _provider(providerId); return store.clear(providerId); },
    async models(providerId) {
      _provider(providerId);
      const key = store.get(providerId);
      if (!key) fail('ENOKEY', 'There is no ' + PROVIDERS[providerId].label + ' key.');
      return listModels(fetchFn, providerId, key);
    },
    chat: (body) => chat(fetchFn, store, body),
  };
}

module.exports = { createLlmHost, searchKind, KeyStore, secureStoreAvailable, LlmHostError, PROVIDERS, parseModel, _redact, _anthropicBody, _openaiBody, _geminiBody, _anthropicReply, _openaiReply, _geminiReply };
